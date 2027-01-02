import { contactBook } from "./contacts.mjs";
import { mailArrivals } from "./arrivals.mjs";
import { updater } from "./updates.mjs";
import { mailFilters } from "./filters.mjs";
import { savedSearches } from "./searches.mjs";
import { workflows } from "./workflows.mjs";
import { letters } from "./letters.mjs";
import { calendarService } from "./calendar.mjs";
import { outbound } from "./outbound.mjs";
import { documentText } from "./pdf.mjs";
import { chatArchive } from "./chats.mjs";
import { mayUse, permission } from "./permissions.mjs";
import { replySettings } from "./replies.mjs";
import { outgoing } from "./outgoing.mjs";
import { imageAccess, load as loadPicture } from "./media.mjs";
import { folderService } from "./folders.mjs";
import { mailCopy } from "./copy.mjs";
import { watchAny } from "./watch.mjs";
import { mailTools, ToolError } from "./tools.mjs";
import { mcpService } from "./mcp.mjs";
import { toolLinks } from "./links.mjs";
import { automations } from "./automations.mjs";
import { inboxAgent } from "../../src/inbox-agent.ts";
import { saveSignature } from "./signature.mjs";
import { maxPictures, signatureMarkup } from "../../src/signature.ts";
import { delivery, mailbox } from "./delivery.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { checkpoints, identity } from "./cache.mjs";
import { cloudAgenda } from "./cloud-agenda.mjs";
import { cloudCalendars } from "./cloud-calendar.mjs";
import { oauth, mailPair, cloudAccess } from "./oauth.mjs";
import { closeConnections, readSocket, readWeb } from "./readers.mjs";
const headers = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const result = (value, status = 200) =>
  Response.json(value, { status, headers });
// Keep the offline inbox independent of HTML, MIME and transport startup.
async function previewMessage(file) {
  return (await import("./eml.mjs")).previewMessage(file);
}
async function webContent(account, operation, send) {
  return (await import("./content.mjs")).webContent(account, operation, send);
}
const ports = { imap: 993, pop: 995, smtp: 465 };
/** Sign-in pages open in the person's own browser. */
async function browse(url) {
  const [file, ...args] =
    process.platform === "win32"
      ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
      : [process.platform === "darwin" ? "open" : "xdg-open", url];
  await promisify(execFile)(file, args, { timeout: 10000 });
}
/** Links of a message: only web pages, and never this same computer. */
export function openLink(value, launch = browse) {
  const url = typeof value === "string" && value.length <= 8192 && value;
  const u = new URL(url || "invalid:");
  if (
    !/^https?:$/.test(u.protocol) ||
    u.username ||
    u.password ||
    /^(?:localhost|127\.|0\.|\[::|.*\.localhost$)/i.test(u.hostname)
  )
    throw Error("invalid");
  return launch(u.href);
}
// OAuth and previously authorized timed sessions keep their original deadline.
const expired = (a) =>
  a.until !== undefined && (!Number.isFinite(a.until) || a.until <= Date.now());
export function mailGateway(
  config,
  send = fetch,
  link = readSocket,
  desktopVault,
  ai,
  openSignIn = browse,
  port = 4198,
) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("invalid");
  const origin = "http://127.0.0.1:" + port;
  // Reading or moving mail waits for a running sync instead of failing.
  async function turn(id) {
    const until = Date.now() + 30000;
    while (locks.has(id)) {
      if (Date.now() > until) throw Error("busy");
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    const a = accounts.get(id);
    if (!a || expired(a)) throw Error("expired");
    locks.add(id);
    return a;
  }
  const cache = checkpoints(config.ICLARE_CACHE_PATH, config.ICLARE_CACHE_KEY);
  const auth = oauth(
    config,
    send,
    !!desktopVault && config.ICLARE_DESKTOP === "1",
    desktopVault,
    origin + "/api/mail/callback",
  );
  const accounts = new Map(),
    locks = new Set();
  const hosts = (config.ICLARE_MAIL_HOSTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (hosts.some((h) => !/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(h)))
    throw Error("Invalid ICLARE_MAIL_HOSTS");
  // An operator-supplied host list always takes priority, including on desktop.
  const manual = config.ICLARE_DESKTOP === "1" && !hosts.length;
  const updates = updater({ send, dir: config.ICLARE_DOWNLOAD_DIR });
  const sessions = desktopVault ?? cache;
  const access = cloudAccess(auth, accounts, sessions, identity);
  const copy = mailCopy({
    settings: sessions,
    accounts,
    socket: (...args) => socket(...args),
    enabled: manual,
    automatic: link === readSocket || config.ICLARE_MAIL_COPY === "1",
  });
  // One door to the servers, so the copy here follows every change.
  const socket = async (a, previous, op, size) => {
    if (a?.provider) await access.ensure(a);
    let value;
    try {
      value = await link(a, previous, op, size);
    } catch (e) {
      // Authentication precedes every command. Do not replay a command
      // or message after an ambiguous connection failure.
      if (!a?.provider || !(e.authenticationFailed || e.code === "EAUTH"))
        throw e;
      await access.ensure(a, false, true);
      try {
        value = await link(a, previous, op, size);
      } catch (error) {
        if (error.authenticationFailed || error.code === "EAUTH") {
          access.reject(a);
          throw Error("reauth");
        }
        throw error;
      }
    }
    copy.note(a, op, value);
    return value;
  };
  const replies = replySettings(sessions, accounts, socket);
  const rememberManual = manual && !!desktopVault;
  const agents = new Map();
  const images = imageAccess(sessions);
  const history = new Map();
  const filters = mailFilters(sessions, accounts, cache, socket);
  const folders = folderService(
    socket,
    cache,
    history,
    copy,
    sessions,
    accounts,
  );
  const writeAction = async (a, op) => {
    const id = identity(a);
    if (accounts.get(id) !== a || expired(a)) throw Error("expired");
    await socket(a, null, op);
    const snap = cache.load(id);
    if (!snap || snap.epoch !== op.epoch) return;
    if (op.change === "move")
      snap.rows = snap.rows.filter((m) => m.id !== op.message);
    else {
      const row = snap.rows.find((m) => m.id === op.message);
      if (row)
        Object.assign(
          row,
          op.change === "star" ? { flagged: true } : { unread: false },
        );
    }
    cache.commit(id, snap, snap);
  };
  const rules = automations(
    sessions,
    writeAction,
    manual
      ? async (a, target) => {
          const all = await socket(a, null, {
            kind: "folders",
            folderOp: true,
          });
          if (
            !all.some(
              (f) =>
                !f.closed &&
                f.path === target &&
                !["trash", "junk", "inbox"].includes(f.role),
            )
          )
            throw Error("scope");
        }
      : undefined,
  );
  if (manual) ai?.guard?.(mayUse(sessions));
  const flows = workflows(
    sessions,
    accounts,
    cache,
    socket,
    replies,
    rules,
    writeAction,
    ai,
    {
      get calendar() {
        return calendar;
      },
      page: (a, epoch, after, through) =>
        socket(a, null, { arrivals: true, epoch, after, through }),
      restored: (id, epoch, uid) => filters.isRestored(id, epoch, uid),
      out: manual
        ? outbound({ accounts, socket, queue: () => queue, send })
        : undefined,
      call: (name, args, id) =>
        tools.call(name, args, {
          by: "Agente",
          levels: ["read", "organize"],
          accounts: [id],
        }),
    },
  );
  const tools = mailTools({
    store: sessions,
    accounts,
    cache,
    socket,
    turn,
    release: (id) => locks.delete(id),
    folders,
    filters,
    outgoing: {
      run: (b, by) => queue.run(b, by),
      peek: (id) => queue.peek(id),
    },
    saved: copy,
    content: messageOf,
  });
  async function messageOf(id, a, { folder, epoch, uid, part }) {
    const near = !part && copy.body(id, folder, epoch, uid);
    if (near) return near;
    if (a.kind === "imap")
      return socket(a, null, {
        folderOp: true,
        kind: "body",
        folder,
        epoch,
        message: uid,
        part,
      });
    const op = { epoch, message: uid, ...(part ? { part } : {}) };
    await ensureToken(id, a);
    return a.token ? webContent(a, op, send) : socket(a, null, op);
  }
  /** The person has written to them, or keeps them as a contact. */
  async function knownPerson(id, address) {
    const who = String(address ?? "").toLowerCase();
    const a = accounts.get(id);
    if (!who || !a) return false;
    const all = [...accounts];
    if (all.some(([, x]) => x.address.toLowerCase() === who)) return true;
    if (
      all.some(
        ([key, x]) =>
          x.kind === "smtp" &&
          queue.peek(key).contacts.some((c) => c.toLowerCase() === who),
      ) ||
      (sessions.feature("contacts", id) ?? []).some((c) => c.address === who)
    )
      return true;
    const key = id + "|" + who,
      kept = writtenTo.get(key);
    if (kept && (kept.yes || kept.at > Date.now() - 3600000)) return kept.yes;
    const wrote = (found) =>
      !!found?.rows?.some((m) =>
        m.rcpt?.some((x) => x.address?.toLowerCase() === who),
      );
    const filters = { person: who };
    const ask = (op) => socket(a, null, { ...op, folderOp: true });
    let yes = false;
    try {
      const all = copy.folders(id)?.folders ?? (await ask({ kind: "folders" }));
      const sent = all.find((f) => f.role === "sent" && !f.closed);
      if (sent)
        yes =
          wrote(await copy.find(id, sent.path, { filters })) ||
          // The copy may not have everything yet.
          wrote(await ask({ kind: "view", folder: sent.path, filters }));
    } catch {
      return false;
    }
    if (writtenTo.size > 2000) writtenTo.clear();
    writtenTo.set(key, { yes, at: Date.now() });
    return yes;
  }
  const writtenTo = new Map();
  const cloud = cloudCalendars({
    send,
    token: async (account, force) => {
      const live = accounts.get(account.id);
      if (
        !live?.calendar ||
        (account.active && !account.active()) ||
        live.provider !== account.provider ||
        live.kind !== "imap"
      )
        throw Error("scope");
      return access.ensure(live, true, force);
    },
  });
  const agenda = manual
    ? cloudAgenda({ store: sessions, accounts, cloud })
    : undefined;
  const calendar = manual
    ? calendarService({
        cloud: agenda,
        store: sessions,
        accounts,
        queue: () => queue,
        send,
        known: knownPerson,
        async read(id, a, b) {
          const place = { folder: b.folder, epoch: b.epoch, uid: b.message };
          if (
            [b.folder, b.epoch, b.message].some(
              (x) => typeof x !== "string" || !x || x.length > 700,
            )
          )
            throw Error("invalid");
          const body = await messageOf(id, a, place);
          if (b.text) return { text: body.runs.map((r) => r.text).join("") };
          const file = body.files.find((f) =>
            b.part ? f.id === b.part && f.calendar : f.calendar,
          );
          // Copies saved by an earlier version do not say which file it is.
          const part =
            file?.id ??
            body.files.find((f) => /\.ics$/i.test(f.name))?.id ??
            b.part;
          if (!part) throw Error("empty");
          const { data, name } = await messageOf(id, a, { ...place, part });
          return {
            file: Buffer.from(data, "base64").toString("utf8"),
            name,
            from: body.fromAddress,
          };
        },
      })
    : undefined;
  const mcp = mcpService(sessions, tools, accounts);
  const links = toolLinks({
    store: sessions,
    send,
    open: browse,
    redirect: origin + "/api/mail/connected",
  });
  async function ensureToken(id, a) {
    if (a.provider || !a.refresh || a.renewAt > Date.now() + 60000) return;
    const value = await auth.renew(a);
    if (accounts.get(id) !== a) throw Error("expired");
    Object.assign(a, value);
    sessions.remember(id, a);
  }
  function rememberHeaders(id, snap) {
    const rows = snap.rows.map(({ snippet, ...header }) => header);
    sessions.writeFeature("recent", id, { ...snap, rows }, 86400000);
  }
  // A list restored from the copy only fills the screen. It is not a baseline
  // for automations, which must not act on everything missed while closed.
  const baseline = (id) => {
    const snap = cache.load(id);
    return snap?.restored ? undefined : snap;
  };
  const arrivals = mailArrivals();
  const temporaryContacts = new Map();
  const syncPreference = (id) =>
    sessions.feature("sync-preference", id)?.enabled !== false;
  const syncErrors = new Map();
  async function refreshRules(id, a) {
    await ensureToken(id, a);
    const previous = baseline(id);
    const data = a.token
      ? await readWeb(a, previous, send, 100)
      : await socket(a, previous, undefined, 100);
    if (accounts.get(id) !== a || expired(a)) throw Error("expired");
    const snap = cache.commit(id, previous, data);
    if (manual) arrivals.capture(id, a, previous, snap, syncPreference(id));
    if (manual && a.kind === "imap")
      await calendar.receive(id, a, previous, snap).catch(() => {});
    syncErrors.delete(id);
    a.at = snap.at;
    a.delta = snap.delta;
    let reservation;
    if (
      manual &&
      a.kind === "imap" &&
      !flows.paused(id) &&
      filters.active(id)
    ) {
      if (filters.moves(id))
        reservation = await flows.reserve(id, a, previous, snap);
      if (!flows.paused(id)) await filters.sync(id, reservation);
    }
    if (!manual || !flows.paused(id))
      await rules.sync(id, a, cache.load(id) ?? snap);
    // Filters may already have moved new arrivals out of INBOX.
    const updated = cache.load(id) ?? snap;
    if (manual && a.kind === "imap" && a.remember) rememberHeaders(id, updated);
    if (manual)
      void flows
        .receive(id, a, previous, updated, reservation ? "drain" : "all")
        .catch(() => {});
    if (!manual || !flows.paused(id))
      void replies.receive(id, a, previous, updated).catch(() => {});
    agents.get(id)?.onSync(updated);
    return updated;
  }
  async function poll() {
    purge();
    const due = [...accounts].filter(([id, a]) => {
      if (locks.has(id) || a.kind === "smtp") return false;
      const auto = !manual || !flows.paused(id);
      const rulesDue =
        auto &&
        (rules.active(id, a) ||
          filters.active(id) ||
          replies.get(id).current.away.active ||
          (manual && flows.active(id)));
      const mailDue =
        manual && a.kind === "imap" && a.remember && syncPreference(id);
      return rulesDue || mailDue;
    });
    // Slow mail servers in one group cannot block every other inbox.
    for (let i = 0; i < due.length; i += 3) {
      await Promise.allSettled(
        due.slice(i, i + 3).map(async ([id, a]) => {
          if (locks.has(id) || accounts.get(id) !== a) return;
          locks.add(id);
          try {
            await refreshRules(id, a);
          } catch {
            if (accounts.get(id) === a) {
              syncErrors.set(id, Date.now());
              rules.failure(id, a);
            }
          } finally {
            locks.delete(id);
          }
        }),
      );
    }
  }
  const scheduler = setInterval(() => {
    void poll().catch(() => console.warn("Automation storage unavailable"));
  }, 120000);
  scheduler.unref();
  const outbox = delivery();
  const personal = letters(sessions, accounts, () => queue);
  const queue = outgoing(sessions, accounts, socket, async (source, sender) => {
    const a = await turn(source.id);
    try {
      if (a.kind !== "imap" || a.address !== sender.address)
        throw Error("scope");
      await folders.retireDraft(a, source);
    } finally {
      locks.delete(source.id);
    }
  });
  let nextCalendarCheck = 0;
  const deliveries = setInterval(() => {
    void queue.tick().catch(() => {});
    calendar?.tick();
    if (calendar && Date.now() >= nextCalendarCheck) {
      nextCalendarCheck = Date.now() + 30000;
      void flows
        .tick()
        .catch(() => console.warn("Calendar automation unavailable"));
    }
  }, 1000);
  deliveries.unref();
  const remembered = !!(
    config.ICLARE_CACHE_PATH && config.ICLARE_CACHE_PATH !== ":memory:"
  );
  for (const [id, a] of sessions.sessions()) {
    if (
      a?.remember &&
      identity(a) === id &&
      ((a.password && (a.manual ? rememberManual : hosts.includes(a.host))) ||
        (desktopVault &&
          a.refresh &&
          auth.enabled.includes(
            a.provider === "google" ? "gmail" : (a.provider ?? a.kind),
          ) &&
          (!a.provider || manual))) &&
      !expired(a)
    ) {
      accounts.set(id, a);
      if (!cache.load(id)) {
        const recent = sessions.feature("recent", id);
        if (recent) {
          copy.complete(id, recent);
          cache.commit(id, recent, recent, recent.at ?? 0);
        } else {
          const { epoch, hasMore, rows } = copy.page(id) ?? {};
          if (rows?.length) {
            const old = { epoch, hasMore, rows, restored: true };
            cache.commit(id, old, old, 0);
          }
        }
      }
      copy.soon(id, 4000);
    } else sessions.forget(id);
  }
  const purge = () => {
    outbox.expire(Date.now());
    for (const [id, a] of accounts)
      if (expired(a) && !locks.has(id)) {
        ai?.drop?.(id);
        folders.drop(id);
        history.delete(id);
        accounts.delete(id);
        agenda?.drop(id);
        arrivals.forget(id);
        temporaryContacts.delete(id);
        syncErrors.delete(id);
        agents.delete(id);
        rules.drop(id);
        sessions.forget(id);
        outbox.forget(id);
      }
  };
  const timer = setInterval(purge, 60000);
  timer.unref();
  const state = () => ({
    hosts,
    oauth: auth.enabled,
    oauthOwn: auth.own,
    persistent: remembered,
    canSave: manual ? rememberManual : !!desktopVault || remembered,
    rememberManual,
    desktop: config.ICLARE_DESKTOP === "1",
    accounts: [...accounts].map(
      ([
        id,
        {
          kind,
          address,
          host,
          port,
          login,
          at,
          delta,
          full,
          remember,
          until,
          signature,
          signatureStyle,
          provider,
          calendar,
          reauth,
        },
      ]) => ({
        id,
        kind,
        address,
        host,
        port,
        login,
        signature,
        signatureStyle,
        provider,
        calendar,
        reauth,
        full,
        remember,
        until,
        at,
        delta,
        ...(manual && kind === "imap"
          ? {
              backgroundSync: syncPreference(id),
              syncErrorAt: syncErrors.get(id),
            }
          : {}),
      }),
    ),
  });
  async function handle(req) {
    const u = new URL(req.url);
    purge();
    if (u.origin !== origin) return result({ error: "origin" }, 403);
    if (req.method === "GET" && u.pathname === "/api/mail/callback") {
      // A single-use, expiring PKCE challenge is the only cross-site entry point.
      try {
        const a = await auth.finish(u.searchParams);
        if (a.desktop) {
          mailbox(a.address);
          const pair = mailPair(a).map((next) => {
            const prior = [...accounts.values()].find(
              (b) =>
                b.kind === next.kind &&
                b.address.toLowerCase() === next.address &&
                b.manual &&
                b.login?.toLowerCase() === next.address &&
                b.host === next.host &&
                (b.port === next.port ||
                  (next.host === "smtp.gmail.com" && b.port === 587)),
            );
            if (prior)
              Object.assign(next, {
                address: prior.address,
                login: prior.login,
                port: prior.port,
                signature: prior.signature,
                signatureStyle: prior.signatureStyle,
              });
            return [identity(next), next];
          });
          const old = [...accounts].find(
            ([, b]) =>
              b.kind === a.kind &&
              b.address.toLowerCase() === a.address.toLowerCase(),
          );
          if (pair.some(([id]) => locks.has(id)) || (old && locks.has(old[0])))
            throw Error("busy");
          sessions.together(() => {
            for (const [id, account] of pair) sessions.remember(id, account);
            if (old) sessions.forget(old[0]);
          });
          if (old) accounts.delete(old[0]);
          for (const [id, account] of pair) {
            outbox.forget(id);
            agents.delete(id);
            accounts.set(id, account);
            if (!account.calendar) agenda?.drop(id);
            syncErrors.delete(id);
          }
          agenda?.tick();
        } else {
          if (locks.has(identity(a))) throw Error("busy");
          rules.drop(identity(a));
          agents.delete(identity(a));
          if (a.refresh) sessions.remember(identity(a), a);
          else sessions.forget(identity(a));
          accounts.set(identity(a), a);
        }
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
    // The same single-use challenge, for a service connected to Clara.
    if (
      manual &&
      req.method === "GET" &&
      u.pathname === "/api/mail/connected"
    ) {
      const type = { "content-type": "text/plain;charset=utf-8" };
      try {
        const name = await links.finish(u.searchParams);
        return new Response(
          name +
            ": listo. Vuelve a iClare Mail. / Connected. Return to iClare Mail.",
          { headers: { ...headers, ...type } },
        );
      } catch {
        return new Response(
          "No se pudo conectar. Vuelve a intentarlo desde iClare Mail. / Could not connect. Try again from iClare Mail.",
          { status: 400, headers: { ...headers, ...type } },
        );
      }
    }
    if (
      req.headers.get("x-iclare") !== "1" ||
      (req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !== "same-origin")
    )
      return result({ error: "origin" }, 403);
    if (req.method === "GET" && u.pathname === "/api/mail/status")
      return result(state());
    if (manual && req.method === "GET" && u.pathname === "/api/mail/arrivals")
      return result(arrivals.list(accounts));
    if (req.method === "GET" && u.pathname === "/api/mail/inbox") {
      const windows = {};
      for (const [id, a] of accounts) {
        if (a.kind === "smtp") continue;
        const snap = cache.load(id);
        if (snap) {
          windows[id] = rules.badges(id, a, snap);
          if (manual && a.kind === "imap")
            filters.decorate(id, "INBOX", windows[id]);
          if (manual && a.kind === "imap") {
            const events = flows.list(id).events;
            for (const row of windows[id].rows) {
              const labels = events
                .filter(
                  (e) =>
                    e.message === row.id &&
                    e.epoch === snap.epoch &&
                    e.labels &&
                    ["pending", "done"].includes(e.status),
                )
                .flatMap((e) => e.labels);
              if (labels.length)
                row.automationLabels = [
                  ...new Set([...(row.automationLabels ?? []), ...labels]),
                ];
            }
          }
        }
      }
      return result({ ...state(), windows });
    }
    if (
      req.method !== "POST" ||
      req.headers.get("origin") !== origin ||
      req.headers.get("content-type") !== "application/json" ||
      req.headers.get("x-iclare-approve") !== "once" ||
      !(
        Number(req.headers.get("content-length")) > 0 &&
        Number(req.headers.get("content-length")) <=
          (["/api/mail/outgoing", "/api/mail/letters"].includes(u.pathname)
            ? 18000000
            : u.pathname === "/api/mail/replies"
              ? 200000
              : u.pathname === "/api/mail/chats"
                ? 400000
                : u.pathname === "/api/mail/signature"
                  ? 260000
                  : [
                        "/api/mail/prepare",
                        "/api/mail/signature-pictures",
                        "/api/mail/tools",
                        "/api/mail/contacts",
                        "/api/mail/links",
                        "/api/mail/calendar",
                      ].includes(u.pathname)
                    ? 160000
                    : 8192)
      )
    )
      return result({ error: "invalid" }, 400);
    const b = await req.json();
    if (u.pathname === "/api/mail/updates" && config.ICLARE_DESKTOP === "1") {
      if (b.action === "diagnose") {
        const active = [...accounts.values()].filter((a) => !expired(a));
        const readers = active.filter((a) => a.kind !== "smtp");
        return result({
          system: process.platform + "-" + process.arch,
          readers: readers.length,
          smtp: active.length - readers.length,
          synced: readers.filter((a) => a.at && Date.now() - a.at < 3600000)
            .length,
          busy: locks.size,
          vault: !!desktopVault || remembered,
        });
      }
      try {
        return result(await updates(b, req.signal));
      } catch {
        return result({ error: "updates" }, 400);
      }
    }
    if (u.pathname === "/api/mail/chats" && manual) {
      const account = accounts.get(b.id);
      if (!sessions.persistent || !account?.remember || account.kind === "smtp")
        return result({ error: "scope" }, 403);
      return result(chatArchive(sessions, b));
    }
    if (u.pathname === "/api/mail/tools" && manual) {
      if (!accounts.has(b.scope) || accounts.get(b.scope).kind === "smtp")
        return result({ error: "scope" }, 400);
      return result(
        await tools.call(b.tool, b.args, {
          by: "Clara",
          accounts: [b.scope],
          review: true,
          levels: ["read", "organize", "draft"],
        }),
      );
    }
    if (u.pathname === "/api/mail/letters" && manual)
      return result(personal.run(b));
    if (u.pathname === "/api/mail/calendar" && manual)
      try {
        return result(await calendar.run(b));
      } catch (e) {
        // A mail server that fails keeps its own words.
        if (/^[a-z]{2,20}$/.test(e.message) && !e.code)
          throw Error("calendar:" + e.message);
        throw e;
      }
    if (u.pathname === "/api/mail/mcp" && manual) return result(mcp.admin(b));
    if (u.pathname === "/api/mail/links" && manual)
      return result(await links.admin(b));
    if (
      u.pathname === "/api/mail/searches" &&
      manual &&
      accounts.get(b.id)?.kind === "imap"
    )
      return result(savedSearches(sessions, b));
    if (u.pathname === "/api/mail/workflows" && manual) {
      // An approval can outlive the visible 100 rows. Recover only a recorded
      // source UID, and only under the same IMAP UIDVALIDITY.
      if (b.op === "locate") {
        const a = await turn(b.id);
        try {
          const uid = Number(b.message);
          if (
            a.kind !== "imap" ||
            cache.load(b.id)?.epoch !== b.epoch ||
            !Number.isSafeInteger(uid) ||
            uid <= 0 ||
            String(uid) !== b.message ||
            !flows
              .list(b.id)
              .events.some(
                (e) =>
                  e.epoch === b.epoch &&
                  (e.message === b.message ||
                    e.sources?.some((x) => x.id === b.message)),
              )
          )
            throw Error("changed");
          const page = await socket(a, null, {
            arrivals: true,
            epoch: b.epoch,
            after: uid - 1,
            through: uid,
          });
          if (
            accounts.get(b.id) !== a ||
            page.epoch !== b.epoch ||
            page.rows.length !== 1 ||
            page.rows[0].id !== b.message
          )
            throw Error("changed");
          history.set(b.id, page);
          return result(page);
        } finally {
          locks.delete(b.id);
        }
      }
      // The scoped tool acquires the mailbox lock for the approved write.
      return result(await flows.run(b));
    }
    if (u.pathname === "/api/mail/attention" && manual && accounts.has(b.id)) {
      if (typeof b.uid !== "string" || b.uid.length > 600)
        throw Error("invalid");
      let rows = sessions.feature("attention", b.id) ?? [];
      if (typeof b.value === "boolean") {
        rows = [
          { uid: b.uid, value: b.value },
          ...rows.filter((r) => r.uid !== b.uid),
        ].slice(0, 500);
        sessions.writeFeature("attention", b.id, rows);
      }
      return result({ value: rows.find((r) => r.uid === b.uid)?.value });
    }
    if (u.pathname === "/api/mail/permissions" && manual)
      return result(permission(sessions, b));
    if (u.pathname === "/api/mail/replies" && manual)
      return result(replies.run(b));
    if (u.pathname === "/api/mail/contacts" && manual)
      return result(contactBook(sessions, accounts, temporaryContacts, b));
    if (u.pathname === "/api/mail/outgoing" && manual)
      return result(queue.run(b));
    if (u.pathname === "/api/mail/oauth-app") {
      auth.register(b);
      return result({ ok: true });
    }
    if (u.pathname === "/api/mail/authorize") {
      const prior = accounts.get(b.id);
      if (
        b.calendar === true &&
        (!prior?.provider ||
          prior.kind !== "imap" ||
          prior.provider !== (b.kind === "gmail" ? "google" : b.kind))
      )
        throw Error("scope");
      const url = auth.start(
        b.kind,
        b.full === true,
        b.calendar === true,
        prior?.address,
      );
      if (config.ICLARE_DESKTOP === "1") {
        await openSignIn(url);
        return result({ opened: true });
      }
      return result({ url });
    }
    if (manual && u.pathname === "/api/mail/sync-preference") {
      if (accounts.get(b.id)?.kind !== "imap" || typeof b.enabled !== "boolean")
        throw Error("invalid");
      sessions.writeFeature("sync-preference", b.id, { enabled: b.enabled });
      return result(state());
    }
    if (u.pathname === "/api/mail/signature") {
      const account = accounts.get(b.id);
      if (
        account?.kind !== "smtp" ||
        locks.has(b.id) ||
        typeof b.signature !== "string" ||
        b.signature.length > 1500 ||
        /[\x00-\x09\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(b.signature)
      )
        throw Error("invalid");
      const signatureStyle = saveSignature(b.style);
      const signature = signatureStyle?.html
        ? signatureMarkup(signatureStyle.html).text
        : b.signature.trim();
      const updated = { ...account, signature, signatureStyle };
      if (updated.remember) sessions.remember(b.id, updated);
      outbox.forget(b.id);
      accounts.set(b.id, updated);
      return result(state());
    }
    // Pressing "Bring pictures" is what allows these downloads, once.
    if (u.pathname === "/api/mail/signature-pictures") {
      if (
        accounts.get(b.id)?.kind !== "smtp" ||
        !Array.isArray(b.urls) ||
        !b.urls.length ||
        b.urls.length > maxPictures ||
        b.urls.some((url) => typeof url !== "string" || url.length > 4000)
      )
        throw Error("invalid");
      const signal = AbortSignal.timeout(9000);
      return result({
        pictures: await Promise.all(
          b.urls.map((url) =>
            loadPicture(url.replace(/^http:/i, "https:"), signal).catch(
              () => "",
            ),
          ),
        ),
      });
    }
    if (u.pathname === "/api/mail/keep") {
      const account = accounts.get(b.id);
      if (
        !account?.password ||
        locks.has(b.id) ||
        b.keep !== true ||
        !(manual ? rememberManual : desktopVault || remembered)
      )
        throw Error("config");
      const saved = { ...account, remember: true };
      delete saved.until;
      if (!account.remember) {
        locks.add(b.id);
        try {
          await ai?.keep?.(b.id);
        } finally {
          locks.delete(b.id);
        }
        rules.drop(b.id);
      }
      sessions.remember(b.id, saved);
      folders.keep(b.id);
      outbox.forget(b.id);
      accounts.set(b.id, saved);
      return result(state());
    }
    if (u.pathname === "/api/mail/disconnect") {
      if (!accounts.has(b.id) || locks.has(b.id)) throw Error("expired");
      const prior = accounts.get(b.id);
      ai?.drop?.(b.id);
      images.drop(b.id);
      folders.drop(b.id);
      copy.drop(b.id);
      filters.drop(b.id);
      sessions.clearFeatures(b.id);
      rules.drop(b.id);
      agents.delete(b.id);
      tools.drop(b.id);
      queue.drop(b.id);
      personal.drop(b.id);
      calendar?.drop(b.id);
      cache.drop("agent:" + b.id);
      cache.drop(b.id);
      sessions.forget(b.id);
      outbox.forget(b.id);
      history.delete(b.id);
      accounts.delete(b.id);
      arrivals.forget(b.id);
      temporaryContacts.delete(b.id);
      syncErrors.delete(b.id);
      closeConnections();
      const revoked =
        prior.refresh &&
        (!prior.provider || access.siblings(prior).length === 0)
          ? await auth.revoke(prior).catch(() => false)
          : undefined;
      return result({ ...state(), revoked });
    }
    // The person saw the address and asked to open it in their own browser.
    if (u.pathname === "/api/mail/browse" && manual) {
      await openLink(b.url);
      return result({ opened: true });
    }
    if (u.pathname === "/api/mail/images" && manual && accounts.has(b.id))
      return result(await images.read(b));
    if (u.pathname === "/api/mail/watch") {
      const ids = (Array.isArray(b.ids) ? b.ids : [])
        .filter((id) => accounts.get(id)?.kind === "imap")
        .slice(0, 10);
      if (!ids.length || !manual || link !== readSocket)
        return result({ available: false });
      return result(
        await watchAny(
          ids,
          (id, signal) =>
            socket(accounts.get(id), null, { watch: true, signal }),
          req.signal,
        ),
      );
    }
    if (u.pathname === "/api/mail/defer") {
      const a = accounts.get(b.id);
      if (!a || a.kind === "smtp") throw Error("expired");
      let list = (sessions.feature("defer", b.id) ?? []).filter(
        (x) => x.at > Date.now(),
      );
      if (b.message) {
        if (
          !Number.isFinite(b.at) ||
          b.at <= Date.now() ||
          typeof b.epoch !== "string" ||
          typeof b.message !== "string"
        )
          throw Error("invalid");
        list = [
          ...list.filter((x) => x.message !== b.message || x.epoch !== b.epoch),
          { message: b.message, epoch: b.epoch, at: b.at },
        ].slice(-500);
        sessions.writeFeature(
          "defer",
          b.id,
          list,
          Math.max(...list.map((x) => x.at)) - Date.now() + 86400000,
        );
      }
      return result(list);
    }
    if (
      u.pathname === "/api/mail/filters" &&
      manual &&
      accounts.get(b.id)?.kind === "imap"
    ) {
      if (b.op === "registry") return result(filters.registry(b.id));
      await turn(b.id);
      try {
        const state = await filters.run(b);
        if (b.op === "undo") {
          const a = accounts.get(b.id);
          const before = cache.load(b.id);
          const next = await socket(a, before, undefined, 100);
          if (accounts.get(b.id) === a) cache.commit(b.id, before, next);
        }
        return result(state);
      } finally {
        locks.delete(b.id);
      }
    }
    if (u.pathname === "/api/mail/copy" && manual) {
      if (b.op === "configure") return result(copy.configure(b));
      if (b.op === "clear") return result(copy.clear());
      if (b.op === "now") {
        for (const id of accounts.keys()) copy.soon(id, 100);
        return result(copy.state());
      }
      if (b.op !== undefined) throw Error("invalid");
      return result({
        ...copy.state(),
        ...(b.id ? { stamp: copy.stamp(b.id, b.folder ?? "INBOX") } : {}),
      });
    }
    if (u.pathname === "/api/mail/folder") {
      if (!manual || !accounts.has(b.id)) throw Error("expired");
      // What is saved here never waits for a running sync.
      if (b.local === true) {
        const content = await folders.near(b);
        if (content.rows) filters.decorate(b.id, b.folder ?? "INBOX", content);
        return result(content);
      }
      const near =
        b.kind === "body" &&
        !b.part &&
        copy.body(b.id, b.folder ?? "INBOX", b.epoch, b.message);
      if (near && !near.tree) return result(images.bind(b.id, near));
      // Counting runs on its own connection and never delays a click.
      if (b.kind === "counts")
        return result(await folders.run(accounts.get(b.id), b));
      const a = await turn(b.id);
      try {
        const content = await folders.run(a, b).catch((e) => {
          // Saved without its design, but readable while there is no network.
          if (near) return { ...near, tree: undefined };
          throw e;
        });
        if (["rename", "remove", "rescue"].includes(b.kind))
          content.pausedFilters = filters.changed(b.id, b.folder);
        if (b.kind === "view")
          filters.decorate(b.id, b.folder ?? "INBOX", content);
        if (accounts.get(b.id) !== a) throw Error("expired");
        if (b.kind === "resume")
          return result({ ...content, draftSource: queue.bindDraft(b) });
        if (b.kind === "body" && b.part && b.preview === "eml")
          return result(await previewMessage(content));
        if (b.kind === "body" && b.part && b.extract === true)
          return result({ text: await documentText(content) });
        return result(images.bind(b.id, content));
      } finally {
        locks.delete(b.id);
      }
    }
    if (u.pathname === "/api/mail/automations") {
      const id = b.id,
        a = accounts.get(id);
      if (!a || a.kind === "smtp") throw Error("expired");
      if (locks.has(id)) throw Error("busy");
      locks.add(id);
      try {
        const resumeEpoch = rules.preflight(id, a, b);
        const snap =
          b.op === "activate" || b.op === "resume"
            ? await refreshRules(id, a)
            : cache.load(id);
        if (b.op === "resume" && snap.epoch !== resumeEpoch)
          throw Error("stale");
        const view = await rules.run(id, a, b, snap);
        return result(view);
      } finally {
        locks.delete(id);
      }
    }
    if (u.pathname === "/api/mail/agent") {
      const account = accounts.get(b.id);
      if (!account || account.kind === "smtp") throw Error("expired");
      if (!agents.has(b.id)) agents.set(b.id, inboxAgent(cache.journal(b.id)));
      return result(
        agents.get(b.id).run(b.action, cache.load(b.id), account.until),
      );
    }
    const route = u.pathname;
    const near =
      route === "/api/mail/open" &&
      manual &&
      copy.body(b.id, "INBOX", b.epoch, b.message);
    if (near && !near.tree) return result(images.bind(b.id, near));
    if (
      [
        "/api/mail/older",
        "/api/mail/open",
        "/api/mail/file",
        "/api/mail/prepare",
        "/api/mail/deliver",
      ].includes(route)
    ) {
      const a = await turn(b.id);
      try {
        if (a.kind === "smtp") {
          if (route === "/api/mail/prepare")
            return result(outbox.prepare(b.id, a, b));
          if (route === "/api/mail/deliver")
            return result(await outbox.deliver(b.id, a, b, socket));
          throw Error("invalid");
        }
        const snap = cache.load(b.id);
        const page = history.get(b.id);
        const older = page && page.epoch === snap?.epoch ? page : undefined;
        if (route === "/api/mail/older") {
          if (
            a.kind !== "imap" ||
            !snap ||
            b.epoch !== snap.epoch ||
            typeof b.before !== "string" ||
            ![snap, older].some(
              (p) => p?.hasMore && p.rows.at(-1)?.id === b.before,
            )
          )
            throw Error("changed");
          const saved = copy.page(b.id, "INBOX", {
            before: b.before,
            epoch: b.epoch,
          });
          const data = saved?.complete
            ? { epoch: saved.epoch, rows: saved.rows, hasMore: saved.hasMore }
            : await socket(a, null, { before: b.before, epoch: b.epoch });
          if (accounts.get(b.id) !== a || expired(a)) throw Error("expired");
          if (data.epoch !== b.epoch || data.rows.length > 100)
            throw Error("changed");
          history.set(b.id, data);
          return result(data);
        }
        if (route !== "/api/mail/open" && route !== "/api/mail/file")
          throw Error("invalid");
        if (
          !snap ||
          snap.epoch !== b.epoch ||
          (!snap.rows.some((r) => r.id === b.message) &&
            !older?.rows.some((r) => r.id === b.message)) ||
          (a.kind === "pop" && b.retrieve !== true)
        )
          throw Error("changed");
        const op = { epoch: snap.epoch, message: b.message };
        if (route === "/api/mail/file" && manual && b.kind === "forward") {
          if (b.part !== undefined) throw Error("invalid");
          op.kind = "forward";
        } else if (route === "/api/mail/file") {
          if (typeof b.part !== "string" || !b.part || b.part.length > 1500)
            throw Error("invalid");
          op.part = b.part;
        }
        await ensureToken(b.id, a);
        const data = a.token
          ? await webContent(a, op, send)
          : await socket(a, null, op).catch((e) => {
              // Saved without its design, but readable without a network.
              if (near) return { ...near, tree: undefined };
              throw e;
            });
        if (accounts.get(b.id) !== a || expired(a)) throw Error("expired");
        if (op.part && b.preview === "eml")
          return result(await previewMessage(data));
        if (manual && op.part && b.extract === true)
          return result({ text: await documentText(data) });
        return result(manual ? images.bind(b.id, data) : data);
      } finally {
        locks.delete(b.id);
      }
    }
    const probe = manual && u.pathname === "/api/mail/probe";
    if (u.pathname !== "/api/mail/sync" && !probe) throw Error("invalid");
    if (probe && (b.id || b.enable || b.remember)) throw Error("invalid");
    let account;
    if (b.id) {
      account = accounts.get(b.id);
      if (!account) throw Error("expired");
    } else {
      const { kind, host, address, password } = b;
      if (
        !Object.hasOwn(ports, kind) ||
        typeof kind !== "string" ||
        (!manual && !hosts.includes(host)) ||
        typeof address !== "string" ||
        !/^[^\s@]+@[^\s@]+$/.test(address) ||
        address.length > 254 ||
        typeof password !== "string" ||
        !password.length ||
        password.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(password + address)
      )
        throw Error("invalid");
      const remember = b.remember === true;
      if (remember && !(manual ? rememberManual : desktopVault || remembered))
        throw Error("config");
      const port = b.port ?? ports[kind];
      const login = b.login ?? address;
      if (manual) {
        if (
          typeof host !== "string" ||
          host.length > 253 ||
          !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
            host,
          ) ||
          /\.(?:localhost|local|internal|home|lan|onion)$/.test(host) ||
          b.approvedHost !== host + ":" + port ||
          !Number.isInteger(port) ||
          (port !== ports[kind] &&
            !(kind === "smtp" && port === 587) &&
            (port < 1024 || port > 65535)) ||
          typeof login !== "string" ||
          !login.trim() ||
          login.length > 254 ||
          /[\u0000-\u001f\u007f]/.test(login)
        )
          throw Error("endpoint");
      } else if (port !== ports[kind] || login !== address)
        throw Error("invalid");
      account = {
        ...(manual && { manual, port, login }),
        kind,
        host,
        address: mailbox(address),
        password,
        remember,
      };
    }
    const id = identity(account);
    if (locks.has(id)) throw Error("busy");
    locks.add(id);
    try {
      if (probe) {
        // Fresh transport only. Do not enter the pool, copy, cache or account registry.
        const check = await link(account, null, { probe: true });
        if (check.epoch !== "verify") throw Error("connection");
        return result({ verified: account.kind });
      }
      if (b.id) await ensureToken(id, account);
      if (b.id && (rules.active(id, account) || filters.active(id))) {
        const snap = await refreshRules(id, account);
        return result({
          ...state(),
          selected: id,
          rows: snap.rows,
          at: snap.at,
          delta: snap.delta,
        });
      }
      const previous = baseline(id);
      const data = account.token
        ? await readWeb(account, previous, send)
        : await socket(
            account,
            previous,
            undefined,
            account.kind === "imap" ? 100 : 20,
          );
      if (expired(account) || (b.id && accounts.get(id) !== account))
        throw Error("expired");
      const snap =
        account.kind === "smtp"
          ? { at: Date.now(), delta: 0, rows: [] }
          : cache.commit(id, previous, data);
      if (manual)
        arrivals.capture(
          id,
          account,
          previous,
          snap,
          !!b.id && syncPreference(id),
        );
      syncErrors.delete(id);
      account.at = snap.at;
      account.delta = snap.delta;
      if (account.kind !== "smtp" || b.enable === true || b.id) {
        if (!b.id) {
          if (account.kind === "smtp") {
            account.signature = accounts.get(id)?.signature;
            account.signatureStyle = accounts.get(id)?.signatureStyle;
          }
          if (!account.remember || !accounts.get(id)?.remember) {
            rules.drop(id);
            filters.drop(id);
            sessions.writeFeature("filters", id, { rules: [], events: [] });
          }
          history.delete(id);
          agents.delete(id);
          outbox.forget(id);
          if (
            accounts.has(id) &&
            !!account.remember !== !!accounts.get(id).remember
          ) {
            if (account.remember) await ai?.keep?.(id);
            else ai?.drop?.(id);
          }
          if (account.remember) sessions.remember(id, account);
          else sessions.forget(id);
        }
        accounts.set(id, account);
        copy.soon(id, b.id ? 15000 : 1000);
        if (b.id && manual)
          void flows.receive(id, account, previous, snap).catch(() => {});
        if (b.id && manual && account.kind === "imap")
          void calendar.receive(id, account, previous, snap).catch(() => {});
        if (b.id && (!manual || !flows.paused(id)))
          void replies.receive(id, account, previous, snap).catch(() => {});
        if (account.kind === "imap" && account.remember)
          rememberHeaders(id, snap);
        agents.get(id)?.onSync(snap);
      }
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
    poll,
    copy,
    cloud,
    async requestAi(req) {
      const id = req.headers.get("x-iclare-mailbox");
      if (id === null) return ai.request(req);
      purge();
      const account = accounts.get(id);
      if (!account || account.kind === "smtp")
        return result({ error: "scope" }, 403);
      const path = new URL(req.url).pathname;
      const mutating = path === "/api/ai/scope" || path === "/api/ai/save";
      try {
        if (mutating) {
          const locked = await turn(id);
          if (locked !== account) {
            locks.delete(id);
            return result({ error: "stale" }, 409);
          }
        }
      } catch {
        return result({ error: "busy" }, 409);
      }
      try {
        const response = await ai.request(req, id, account.remember);
        if (path === "/api/ai/scope" && response.ok) {
          flows.revokeAi(id);
        }
        return response;
      } catch {
        return result({ error: "unavailable" }, 503);
      } finally {
        if (mutating) locks.delete(id);
      }
    },
    mcp: (req) =>
      manual
        ? mcp.request(req)
        : Promise.resolve(new Response(null, { status: 404 })),
    close: () => {
      clearInterval(deliveries);
      clearInterval(scheduler);
      clearInterval(timer);
      history.clear();
      ai?.close?.();
      copy.close();
      links.close();
      accounts.clear();
      closeConnections();
      cache.close();
      desktopVault?.close();
    },
    async request(req) {
      try {
        return await handle(req);
      } catch (e) {
        if (e instanceof ToolError)
          return result({ error: "tool:" + e.message }, 400);
        const code =
          e.authenticationFailed || e.code === "EAUTH"
            ? "auth"
            : ["ENOTFOUND", "EAI_AGAIN"].includes(e.code)
              ? "dns"
              : ["ETIMEDOUT", "ETIMEOUT"].includes(e.code)
                ? "timeout"
                : [
                      "busy",
                      "command",
                      "quota",
                      "flags",
                      "duplicate",
                      "notEmpty",
                      "stale",
                      "size",
                      "changed",
                      "scope",
                      "uncertain",
                      "expired",
                      "reauth",
                      "eml",
                      "limited",
                      "invalid",
                      "endpoint",
                      "config",
                    ].includes(e.message) ||
                    /^(?:ai|link|calendar):[a-z]{2,20}$/.test(e.message)
                  ? e.message
                  : "connection";
        return result({ error: code }, code === "limited" ? 429 : 400);
      }
    },
  };
}
