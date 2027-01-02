// OAuth code flow for a trusted desktop installation. Only the desktop vault enables refresh.
import { randomBytes, createHash } from "node:crypto";
import { json } from "./readers.mjs";
const mailScope =
  "https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send";
const graphUser = "https://graph.microsoft.com/User.Read";
const graphCalendar = "https://graph.microsoft.com/Calendars.ReadWrite";
const googleCalendar =
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events";
const providerOf = (a) =>
  a.provider === "google" ? "gmail" : (a.provider ?? a.kind);
function checkScope(result, requested) {
  if (!result.scope) return;
  const got = result.scope.split(" ");
  if (
    requested
      .split(" ")
      .some(
        (v) =>
          !got.includes(v) &&
          !(
            v.startsWith("https://graph.microsoft.com/") &&
            got.includes(v.split("/").pop())
          ) &&
          !(
            v.startsWith("https://outlook.office.com/") &&
            got.some(
              (k) =>
                k === v.split("/").pop() ||
                k === v.replace("office.com", "office365.com"),
            )
          ),
      )
  )
    throw Error("scope");
}
async function exchange(url, send, body) {
  const res = await send(url, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!res.ok) {
    const reason = await res.json().catch(() => ({}));
    if (
      res.status === 401 ||
      ["invalid_grant", "interaction_required", "consent_required"].includes(
        reason?.error,
      )
    )
      throw Error("expired");
    throw Error(res.status === 429 ? "limited" : "provider");
  }
  const data = await res.json();
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    !(Number(data.expires_in) > 0)
  )
    throw Error("expired");
  return data;
}
export function mailPair(account) {
  const { kind, token, ...grant } = account;
  const google = kind === "gmail";
  if (
    !["gmail", "microsoft"].includes(kind) ||
    !grant.refresh ||
    !grant.desktop
  )
    throw Error("expired");
  const address = grant.address.toLowerCase();
  const shared = {
    ...grant,
    provider: google ? "google" : "microsoft",
    accessToken: token,
    address,
    login: address,
    manual: true,
  };
  const consumer = /@(outlook\.com|hotmail\.com|live\.com|outlook\.es)$/i.test(
    address,
  );
  return [
    {
      ...shared,
      kind: "imap",
      host: google ? "imap.gmail.com" : "outlook.office365.com",
      port: 993,
    },
    {
      ...shared,
      kind: "smtp",
      host: google
        ? "smtp.gmail.com"
        : consumer
          ? "smtp-mail.outlook.com"
          : "smtp.office365.com",
      port: google ? 465 : 587,
    },
  ];
}
const random = () => randomBytes(32).toString("base64url");
export const redirect = "http://127.0.0.1:4198/api/mail/callback";
export function oauth(
  config,
  send = fetch,
  offline = false,
  store,
  callback = redirect,
) {
  const desktop =
    offline &&
    config.ICLARE_DESKTOP === "1" &&
    !config.ICLARE_MAIL_HOSTS?.trim();
  const pending = new Map();
  const microsoft = "https://login.microsoftonline.com/common/oauth2/v2.0/";
  const factory = {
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
  const specs = { ...factory };
  const kinds = Object.keys(factory);
  const enabled = () =>
    kinds.filter((k) => specs[k].id && (k !== "gmail" || specs[k].secret));
  const feature = "oauth-app";
  if (desktop && store)
    for (const kind of kinds) {
      const own = store.feature(feature, kind);
      if (own)
        specs[kind] = { ...factory[kind], id: own.id, secret: own.secret };
    }
  return {
    get enabled() {
      return enabled();
    },
    get own() {
      return kinds.filter((k) => specs[k] !== factory[k]);
    },
    register({ kind, clientId, clientSecret, clear }) {
      if (!desktop || !store) throw Error("scope");
      if (!kinds.includes(kind)) throw Error("invalid");
      if (clear === true) {
        store.dropFeature(feature, kind);
        specs[kind] = factory[kind];
      } else {
        const google = kind === "gmail";
        const format = google
          ? /^[a-z0-9_-]+\.apps\.googleusercontent\.com$/i
          : /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
        if (
          typeof clientId !== "string" ||
          clientId.length > 200 ||
          !format.test(clientId) ||
          (google &&
            (typeof clientSecret !== "string" ||
              !/^[!-~]{1,200}$/.test(clientSecret)))
        )
          throw Error("invalid");
        const own = { id: clientId, ...(google && { secret: clientSecret }) };
        store.writeFeature(feature, kind, own);
        specs[kind] = { ...factory[kind], ...own };
      }
      for (const [key, flow] of pending)
        if (flow.kind === kind) pending.delete(key);
    },
    async renew(a, calendar = false) {
      const kind = providerOf(a),
        s = specs[kind];
      if (calendar && !a.calendar) throw Error("scope");
      const scope =
        a.desktop && kind === "microsoft"
          ? calendar
            ? graphCalendar
            : mailScope
          : "";
      if (!offline || !enabled().includes(kind) || !a.refresh)
        throw Error("expired");
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: s.id,
        refresh_token: a.refresh,
        ...(scope && { scope }),
        ...(s.secret ? { client_secret: s.secret } : {}),
      });
      const r = await exchange(s.token, send, body);
      if (s !== specs[kind]) throw Error("expired");
      if (scope) checkScope(r, scope);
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
      if (!a || providerOf(a) !== "gmail" || !a.refresh) return false;
      const res = await send("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        body: new URLSearchParams({ token: a.refresh }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      return res.ok;
    },
    start(kind, full = false, calendar = false, expected) {
      if (!enabled().includes(kind)) throw Error("config");
      const s = specs[kind];
      const verifier = random(),
        state = random();
      if (calendar && !desktop) throw Error("scope");
      const graph = graphUser + (calendar ? " " + graphCalendar : "");
      const scope =
        kind === "gmail"
          ? "https://mail.google.com/" + (calendar ? " " + googleCalendar : "")
          : graph + " " + mailScope;
      const params = new URLSearchParams({
        client_id: s.id,
        response_type: "code",
        redirect_uri: callback,
        scope: desktop
          ? scope
          : full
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
      pending.set(state, {
        kind,
        verifier,
        full,
        scope,
        graph,
        calendar,
        expected,
        until: Date.now() + 300000,
      });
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
        ...(desktop &&
          kind === "microsoft" && { scope: flow.graph + " offline_access" }),
        grant_type: "authorization_code",
        redirect_uri: callback,
      });
      const r = await exchange(s.token, send, body);
      if (desktop) checkScope(r, kind === "gmail" ? flow.scope : flow.graph);
      const token = r.access_token;
      const me = await json(s.me, send, {
        headers: { Authorization: "Bearer " + token },
      });
      const address =
        kind === "gmail" ? me.emailAddress : me.mail || me.userPrincipalName;
      if (typeof address !== "string" || !address.includes("@"))
        throw Error("identity");
      if (
        flow.expected &&
        address.toLowerCase() !== flow.expected.toLowerCase()
      )
        throw Error("identity");
      if (desktop && (!r.refresh_token || typeof r.refresh_token !== "string"))
        throw Error("expired");
      const grant = {
        ...(desktop && { desktop, calendar: flow.calendar }),
        kind,
        address,
        token,
        full: desktop || flow.full,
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
      // The code returns a Graph token for identity. Exchange the same
      // rotating grant for Exchange Online before IMAP or SMTP sees it.
      if (desktop && kind === "microsoft")
        Object.assign(grant, await this.renew(grant));
      if (s !== specs[kind]) throw Error("expired");
      return grant;
    },
  };
}

// One rotating grant for the two mail transports and the calendar. Access
// tokens for different audiences are never interchangeable.
export function cloudAccess(auth, accounts, sessions, identity) {
  const pending = new Map();
  function current(a) {
    if (!a?.provider || accounts.get(identity(a)) !== a) throw Error("expired");
    if (a.reauth) throw Error("reauth");
  }
  function siblings(a) {
    return [...accounts].filter(
      ([, b]) =>
        b.provider === a.provider &&
        b.address.toLowerCase() === a.address.toLowerCase() &&
        b.refresh === a.refresh,
    );
  }
  function update(a, fields) {
    const pair = siblings(a);
    sessions.together(() => {
      for (const [id, b] of pair) sessions.remember(id, { ...b, ...fields });
    });
    for (const [, b] of pair) Object.assign(b, fields);
  }
  async function ensure(a, calendar = false, force = false) {
    current(a);
    if (calendar && (!a.calendar || a.kind !== "imap")) throw Error("scope");
    const graph = calendar && a.provider === "microsoft";
    const key = graph ? "graphToken" : "accessToken",
      expiry = graph ? "graphUntil" : "renewAt";
    const old = a[key];
    const family = a.provider + ":" + a.address;
    while (pending.has(family)) {
      await pending.get(family).catch(() => {});
      current(a);
    }
    if ((!force || a[key] !== old) && a[key] && a[expiry] > Date.now() + 60000)
      return a[key];
    const work = (async () => {
      let next;
      try {
        next = await auth.renew(a, calendar);
      } catch (e) {
        if (
          accounts.get(identity(a)) === a &&
          ["expired", "scope"].includes(e.message)
        ) {
          update(a, { reauth: true });
          throw Error("reauth");
        }
        throw e;
      }
      current(a);
      update(a, {
        refresh: next.refresh,
        [key]: next.token,
        [expiry]: next.renewAt,
      });
      return next.token;
    })();
    pending.set(family, work);
    try {
      return await work;
    } finally {
      pending.delete(family);
    }
  }
  return {
    ensure,
    siblings,
    reject(a) {
      current(a);
      update(a, { reauth: true });
    },
  };
}
