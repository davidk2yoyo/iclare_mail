// OAuth code flow for a trusted desktop installation. No persistent tokens.
import { randomBytes, createHash } from "node:crypto";
import { json } from "./readers.mjs";
const random = () => randomBytes(32).toString("base64url");
export const redirect = "http://127.0.0.1:4198/api/mail/callback";
export function oauth(config, send = fetch) {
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
        until: Date.now() + Math.min(3600, Number(r.expires_in)) * 1000,
      };
    },
  };
}
