// Isolate AI profiles from mailbox sessions. Only the desktop launcher supplies a protected root.
import { DatabaseSync } from "node:sqlite";
import { createHash, hkdfSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { aiRequest, automationAi } from "./api.ts";
import { defaults } from "../src/ai-contract.ts";

export function localAi(path, root) {
  if ((path || root) && (!path || !Buffer.isBuffer(root) || root.length !== 32))
    throw Error("Incomplete AI vault configuration");
  const material = root
    ? Buffer.from(hkdfSync("sha256", root, "", "iclare-mail/ai-profile/v1", 32))
    : randomBytes(32);
  let db;
  try {
    db = new DatabaseSync(path ?? ":memory:");
    db.exec(readFileSync(new URL("./0001_ai.sql", import.meta.url), "utf8"));
    return {
      close: () => db.close(),
      env: {
        localRuntime: true,
        protectedAi: !!path,
        ICLARE_VAULT_KEY: material.toString("base64"),
        DB: {
          prepare: (sql) => ({
            bind: (...args) => ({
              first: () => db.prepare(sql).get(...args),
              run: () => ({ meta: db.prepare(sql).run(...args) }),
            }),
          }),
        },
      },
    };
  } catch (error) {
    db?.close();
    if (!path) throw error;
    // Preserve an unreadable file. Mail remains usable and the UI reports session-only AI.
    return localAi();
  } finally {
    material.fill(0);
  }
}

// Desktop only. The gateway validates the selected incoming account. A separate
// encrypted row opts it out of the shared device profile, even with no keys.

export function desktopAi(env, device = "local-single-user", send = fetch) {
  const volatile = localAi();
  const principal = (id) => device + ":mailbox:" + id;
  const viewer = (uid) =>
    createHash("sha256")
      .update("iclare:" + uid)
      .digest("base64");
  const row = (store, uid) =>
    store.DB.prepare("SELECT revision FROM ai_profiles WHERE viewer=?")
      .bind(viewer(uid))
      .first();
  const remove = (store, uid, rev) =>
    store.DB.prepare("DELETE FROM ai_profiles WHERE viewer=? AND revision=?")
      .bind(viewer(uid), rev)
      .run().meta.changes === 1;
  function blank(store, uid) {
    // Never copy keys, settings or usage from the device.
    const init = new Request(new URL("/api/ai/save", "http://127.0.0.1"), {
      method: "POST",
      headers: {
        "x-iclare": "1",
        "x-iclare-viewer": viewer(uid),
        "x-iclare-revision": "new",
        "content-type": "application/json",
      },
      body: JSON.stringify({ prefs: defaults }),
    });
    return aiRequest(init, store, uid, send);
  }
  function resolve(id, remember) {
    const uid = principal(id);
    const temp = { ...volatile.env, dictate: env.dictate };
    const store = !remember || row(temp, uid) ? temp : env;
    const own = row(store, uid);
    return {
      uid,
      store,
      own,
      selected: own ? uid : device,
      runtime: own ? store : env,
    };
  }
  const stale = () =>
    Response.json(
      { error: "stale" },
      { status: 409, headers: { "cache-control": "no-store" } },
    );
  return {
    /** Every request that leaves asks this first, whoever started it. */
    guard(allowed) {
      env.allowed = allowed;
      volatile.env.allowed = allowed;
    },
    async request(req, id, remember) {
      const path = new URL(req.url).pathname;
      if (!id) return aiRequest(req, env, device, send);
      const { uid, store, own, selected, runtime } = resolve(id, remember);
      if (path === "/api/ai/scope") {
        const h = req.headers;
        if (
          req.method !== "POST" ||
          h.get("x-iclare") !== "1" ||
          h.get("x-iclare-approve") !== "once" ||
          (h.has("sec-fetch-site") &&
            h.get("sec-fetch-site") !== "same-origin") ||
          h.get("content-type") !== "application/json" ||
          h.get("x-iclare-viewer") !== viewer(selected) ||
          h.get("x-iclare-revision") !==
            (row(runtime, selected)?.revision ?? "new")
        )
          return stale();
        if (!req.body || Number(h.get("content-length")) > 128) return stale();
        const reader = req.body.getReader();
        let raw = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (raw.length + value.length > 128) {
            await reader.cancel();
            return stale();
          }
          raw += Buffer.from(value).toString("ascii");
        }
        let mode;
        try {
          mode = JSON.parse(raw)?.mode;
        } catch {
          return stale();
        }
        if (
          (row(runtime, selected)?.revision ?? "new") !==
          h.get("x-iclare-revision")
        )
          return stale();
        if (mode === "device" && own) {
          if (!remove(store, uid, own.revision)) return stale();
        } else if (mode === "independent" && !own) {
          const saved = await blank(store, uid);
          if (!saved.ok) return saved;
        } else return stale();
        return Response.json(
          { ok: true },
          { headers: { "cache-control": "no-store" } },
        );
      }
      const response = await aiRequest(req, runtime, selected, send);
      if (response.ok && ["/api/ai/profile", "/api/ai/save"].includes(path))
        return Response.json(
          { ...(await response.json()), independent: !!own },
          { headers: response.headers },
        );
      return response;
    },
    forAccount(id, remember) {
      const { runtime, selected, own } = resolve(id, remember);
      const client = automationAi(runtime, selected, send);
      return { ...client, independent: !!own };
    },
    async keep(id) {
      // Saving mail must never persist previously session-only AI credentials.
      const uid = principal(id);
      const current = row(volatile.env, uid);
      if (!current) return;
      if (row(env, uid) || !(await blank(env, uid)).ok) throw Error("config");
      remove(volatile.env, uid, current.revision);
    },
    drop(id) {
      const uid = principal(id);
      for (const store of [env, volatile.env]) {
        const current = row(store, uid);
        if (current) remove(store, uid, current.revision);
      }
    },
    close: () => volatile.close(),
  };
}
