// OAuth code flow for a trusted desktop installation. Only the desktop vault enables refresh.
import { randomBytes, createHash } from "node:crypto";
import { json } from "./readers.mjs";
const random = () => randomBytes(32).toString("base64url");
export const redirect = "http://127.0.0.1:4198/api/mail/callback";
export function oauth(config, send = fetch, offline = false) {
  const pending = new Map();
  const microsoft = "https://login.microsoftonline.com/common/oauth2/v2.0/";
  const specs = {
    gmail: {
      id: config.ICLARE_GOOGLE_ID,
      secret: config.ICLARE_GOOGLE_SECRET,
      auth: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      scope: "https://www.googleapis.com/auth/gmail.metadata",
      me: "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    },
    microsoft: {
      id: config.ICLARE_MICROSOFT_ID,
      auth: microsoft + "authorize",
      token: microsoft + "token",
      scope:
        "https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadBasic",
      me: "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName",
    },
  };
  const enabled = Object.keys(specs).filter(
    (k) => specs[k].id && (k !== "gmail" || specs[k].secret),
  );
  return {
    enabled,
    async renew(a) {
      const s = specs[a.kind];
      if (!offline || !enabled.includes(a.kind) || !a.refresh)
        throw Error("expired");
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: s.id,
        refresh_token: a.refresh,
        ...(s.secret ? { client_secret: s.secret } : {}),
      });
      const r = await json(s.token, send, { method: "POST", body });
      if (
        typeof r.access_token !== "string" ||
        !r.access_token ||
        !(Number(r.expires_in) > 0)
      )
        throw Error("expired");
      return {
        token: r.access_token,
        refresh:
          typeof r.refresh_token === "string" && r.refresh_token
            ? r.refresh_token
            : a.refresh,
        renewAt: Date.now() + Math.min(3600, Number(r.expires_in)) * 1000,
      };
    },
    async revoke(a) {
      if (a?.kind !== "gmail" || !a.refresh) return false;
      const res = await send("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        body: new URLSearchParams({ token: a.refresh }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      return res.ok;
    },
    start(kind, full = false) {
      if (!enabled.includes(kind)) throw Error("config");
      const s = specs[kind];
      const verifier = random(),
        state = random();
      const params = new URLSearchParams({
        client_id: s.id,
        response_type: "code",
        redirect_uri: redirect,
        scope: full
          ? s.scope
              .replace("gmail.metadata", "gmail.readonly")
              .replace("Mail.ReadBasic", "Mail.Read")
          : s.scope,
        prompt: "select_account",
        state,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
      if (offline) {
        if (kind === "gmail") {
          params.set("access_type", "offline");
          params.set("prompt", "select_account consent");
        } else params.set("scope", params.get("scope") + " offline_access");
      }
      pending.clear();
      pending.set(state, { kind, verifier, full, until: Date.now() + 300000 });
      return s.auth + "?" + params;
    },
    async finish(params) {
      const state = params.get("state");
      const flow = pending.get(state);
      pending.delete(state);
      const code = params.get("code");
      if (!flow || flow.until < Date.now() || !code || params.has("error"))
        throw Error("expired");
      const { kind, verifier } = flow,
        s = specs[kind];
      const body = new URLSearchParams({
        client_id: s.id,
        ...(s.secret ? { client_secret: s.secret } : {}),
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: redirect,
      });
      const r = await json(s.token, send, { method: "POST", body });
      if (
        typeof r.access_token !== "string" ||
        !r.access_token ||
        !(Number(r.expires_in) > 0)
      )
        throw Error("expired");
      const token = r.access_token;
      const me = await json(s.me, send, {
        headers: { Authorization: "Bearer " + token },
      });
      const address =
        kind === "gmail" ? me.emailAddress : me.mail || me.userPrincipalName;
      if (typeof address !== "string" || !address.includes("@"))
        throw Error("identity");
      return {
        kind,
        address,
        token,
        full: flow.full,
        ...(offline && typeof r.refresh_token === "string" && r.refresh_token
          ? {
              refresh: r.refresh_token,
              renewAt: Date.now() + Math.min(3600, Number(r.expires_in)) * 1000,
              remember: true,
            }
          : {
              until: Date.now() + Math.min(3600, Number(r.expires_in)) * 1000,
            }),
      };
    },
  };
}
