import { checkpoints, identity } from "./cache.mjs";
import { oauth } from "./oauth.mjs";
import { readSocket, readWeb } from "./readers.mjs";
const headers = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const result = (value, status = 200) =>
  Response.json(value, { status, headers });
const ports = { imap: 993, pop: 995, smtp: 465 };
const origin = "http://127.0.0.1:4198";
export function mailGateway(config, send = fetch, socket = readSocket) {
  const cache = checkpoints(config.ICLARE_CACHE_PATH, config.ICLARE_CACHE_KEY);
  const auth = oauth(config, send);
  const accounts = new Map(),
    locks = new Set();
  const hosts = (config.ICLARE_MAIL_HOSTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (hosts.some((h) => !/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(h)))
    throw Error("Invalid ICLARE_MAIL_HOSTS");
  const purge = () => {
    for (const [id, a] of accounts)
      if (a.until <= Date.now()) accounts.delete(id);
  };
  const timer = setInterval(purge, 60000);
  timer.unref();
  const state = () => ({
    hosts,
    oauth: auth.enabled,
    persistent: !!config.ICLARE_CACHE_PATH,
    accounts: [...accounts].map(([id, { kind, address, host, at, delta }]) => ({
      id,
      kind,
      address,
      host,
      at,
      delta,
    })),
  });
  async function handle(req) {
    const u = new URL(req.url);
    purge();
    if (u.origin !== origin) return result({ error: "origin" }, 403);
    if (req.method === "GET" && u.pathname === "/api/mail/callback") {
      // A single-use, expiring PKCE challenge is the only cross-site entry point.
      try {
        const a = await auth.finish(u.searchParams);
        accounts.set(identity(a), a);
        return new Response(
          "Account authorized. Return to iClare Mail to review and sync. / Cuenta autorizada. Vuelve a iClare Mail para revisar y sincronizar.",
          {
            headers: { ...headers, "content-type": "text/plain;charset=utf-8" },
          },
        );
      } catch {
        return new Response(
          "Authorization failed. / No se pudo autorizar la cuenta.",
          { status: 400, headers },
        );
      }
    }
    if (
      req.headers.get("x-iclare") !== "1" ||
      req.headers.get("sec-fetch-site") !== "same-origin"
    )
      return result({ error: "origin" }, 403);
    if (req.method === "GET" && u.pathname === "/api/mail/status")
      return result(state());
    if (
      req.method !== "POST" ||
      req.headers.get("origin") !== origin ||
      req.headers.get("content-type") !== "application/json" ||
      req.headers.get("x-iclare-approve") !== "once" ||
      !(
        Number(req.headers.get("content-length")) > 0 &&
        Number(req.headers.get("content-length")) <= 8192
      )
    )
      return result({ error: "invalid" }, 400);
    const b = await req.json();
    if (u.pathname === "/api/mail/authorize")
      return result({ url: auth.start(b.kind) });
    if (u.pathname === "/api/mail/disconnect") {
      if (!accounts.has(b.id) || locks.has(b.id)) throw Error("expired");
      cache.drop(b.id);
      accounts.delete(b.id);
      return result(state());
    }
    if (u.pathname !== "/api/mail/sync") throw Error("invalid");
    let account;
    if (b.id) {
      account = accounts.get(b.id);
      if (!account) throw Error("expired");
    } else {
      const { kind, host, address, password } = b;
      if (
        !Object.hasOwn(ports, kind) ||
        typeof kind !== "string" ||
        !hosts.includes(host) ||
        typeof address !== "string" ||
        !/^[^\s@]+@[^\s@]+$/.test(address) ||
        address.length > 254 ||
        typeof password !== "string" ||
        !password.length ||
        password.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(password + address)
      )
        throw Error("invalid");
      account = { kind, host, address, password, until: Date.now() + 900000 };
    }
    const id = identity(account);
    if (locks.has(id)) throw Error("busy");
    locks.add(id);
    try {
      const previous = cache.load(id);
      const data = account.token
        ? await readWeb(account, previous, send)
        : await socket(account, previous);
      if (account.until <= Date.now() || (b.id && accounts.get(id) !== account))
        throw Error("expired");
      const snap =
        account.kind === "smtp"
          ? { at: Date.now(), delta: 0, rows: [] }
          : cache.commit(id, previous, data);
      account.at = snap.at;
      account.delta = snap.delta;
      if (account.kind !== "smtp") accounts.set(id, account);
      return result({
        ...state(),
        selected: id,
        rows: snap.rows,
        at: snap.at,
        delta: snap.delta,
      });
    } finally {
      locks.delete(id);
    }
  }
  return {
    close: () => {
      clearInterval(timer);
      accounts.clear();
      cache.close();
    },
    async request(req) {
      try {
        return await handle(req);
      } catch (e) {
        const code = [
          "busy",
          "expired",
          "limited",
          "invalid",
          "config",
        ].includes(e.message)
          ? e.message
          : "connection";
        return result({ error: code }, code === "limited" ? 429 : 400);
      }
    },
  };
}
