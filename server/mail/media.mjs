import { publicServer } from "./endpoint.mjs";
import { get } from "node:https";
import { randomUUID } from "node:crypto";
export const media = Symbol.for("iclare.media");
const kinds = [
  ["png", (b) => b.subarray(0, 4).toString("hex") === "89504e47"],
  ["jpeg", (b) => b.subarray(0, 3).toString("hex") === "ffd8ff"],
  ["gif", (b) => b.toString("latin1", 0, 4) === "GIF8"],
  [
    "webp",
    (b) =>
      b.toString("latin1", 0, 4) === "RIFF" &&
      b.toString("latin1", 8, 12) === "WEBP",
  ],
];
/** Each address is checked again, also where a page sends it to another. */
export async function load(value, signal, jumps = 3) {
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
        signal,
      },
      (res) => {
        const next = res.headers.location;
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && next) {
          res.destroy();
          if (!jumps) reject(Error("redirect"));
          else
            try {
              resolve(load(new URL(next, u).href, signal, jumps - 1));
            } catch (e) {
              reject(e);
            }
          return;
        }
        if (res.statusCode !== 200) {
          res.destroy();
          reject(Error());
          return;
        }
        const parts = [];
        let size = 0;
        res.on("data", (x) => {
          size += x.length;
          if (size > 4e6) res.destroy(Error("size"));
          else parts.push(x);
        });
        res.on("error", reject);
        res.on("end", () => {
          const buf = Buffer.concat(parts);
          // Its first bytes say what it is. The server's label is often wrong.
          const kind = kinds.find(([, is]) => is(buf))?.[0];
          if (kind)
            resolve("data:image/" + kind + ";base64," + buf.toString("base64"));
          else reject(Error("type"));
        });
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
      // A few at a time, so the first ones appear without waiting for the rest.
      const from = Number.isSafeInteger(b.from) && b.from > 0 ? b.from : 0;
      const signal = AbortSignal.timeout(9000);
      return Promise.all(
        p.urls
          .slice(from, from + 12)
          .map((url) => load(url, signal).catch(() => "")),
      );
    },
  };
}
