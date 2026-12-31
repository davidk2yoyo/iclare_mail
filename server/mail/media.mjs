import { publicServer } from "./endpoint.mjs";
import { get } from "node:https";
import { randomUUID } from "node:crypto";
export const media = Symbol.for("iclare.media");
async function load(value) {
  const u = new URL(value);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !/^[a-z0-9.-]+$/i.test(u.hostname)
  )
    throw Error("endpoint");
  const address = await publicServer(u.hostname);
  return new Promise((resolve, reject) => {
    const req = get(
      u,
      {
        agent: false,
        lookup: (_h, _o, done) => done(null, address, 4),
        family: 4,
        signal: AbortSignal.timeout(6500),
      },
      (res) => {
        const mime = res.headers["content-type"]?.split(";")[0];
        if (
          res.statusCode !== 200 ||
          !/^image\/(png|jpeg|webp|gif)$/.test(mime)
        ) {
          res.destroy();
          reject(Error());
          return;
        }
        const parts = [];
        let size = 0;
        res.on("data", (x) => {
          size += x.length;
          if (size > 850000) res.destroy(Error("size"));
          else parts.push(x);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve(
            "data:" +
              mime +
              ";base64," +
              Buffer.concat(parts).toString("base64"),
          ),
        );
      },
    );
    req.on("error", reject);
  });
}
export function imageAccess(store) {
  const pending = new Map();
  return {
    drop(id) {
      for (const [key, p] of pending) if (p.id === id) pending.delete(key);
    },
    bind(id, data) {
      const urls = data?.[media];
      if (!urls?.length) return data;
      const key = randomUUID(),
        sender = data.fromAddress?.toLowerCase();
      // The window goes back to messages it already opened, so each one keeps
      // its own key for the day instead of only the last one.
      pending.set(key, { id, sender, urls, expires: Date.now() + 43200000 });
      if (pending.size > 500) pending.delete(pending.keys().next().value);
      return {
        ...data,
        imageKey: key,
        trusted: !!sender && !!store.feature("trusted", id)?.includes(sender),
      };
    },
    async read(b) {
      const p = pending.get(b.key);
      if (!p || p.expires < Date.now() || p.id !== b.id) throw Error("expired");
      if (p.sender && typeof b.trust === "boolean") {
        const list = (store.feature("trusted", b.id) ?? []).filter(
          (s) => s !== p.sender,
        );
        if (b.trust) list.push(p.sender);
        store.writeFeature("trusted", b.id, list.slice(-128));
        if (!b.trust) return [];
      }
      return Promise.all(p.urls.map((url) => load(url).catch(() => "")));
    },
  };
}
