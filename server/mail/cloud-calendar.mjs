// SPDX-License-Identifier: Apache-2.0
// Provider calendars are read on demand. No mailbox or calendar copy here.
import { setTimeout as wait } from "node:timers/promises";
import { colors } from "../../src/calendar.ts";
const googleRoot = "https://www.googleapis.com/calendar/v3";
const graphRoot = "https://graph.microsoft.com/v1.0/me";
function check(ok, code = "invalid") {
  if (!ok) throw Error(code);
}
const iso = (n) => new Date(n).toISOString();
function day(value, delta = 0) {
  check(
    typeof value === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      iso(Date.parse(value)).slice(0, 10) === value,
  );
  return iso(Date.parse(value) + delta * 86400000).slice(0, 10);
}
function segment(s) {
  check(
    typeof s === "string" && s && s !== "." && s !== ".." && s.length <= 2048,
  );
  return encodeURIComponent(s);
}
function root(account, cal) {
  check(
    cal?.account === account.id &&
      cal.from === account.provider &&
      cal.id.startsWith(account.id + ":"),
    "scope",
  );
  const base = account.provider === "google" ? googleRoot : graphRoot;
  return base + "/calendars/" + segment(cal.id.slice(account.id.length + 1));
}
function urlFor(value) {
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && !u.username && !u.password) return u.href;
  } catch {}
}
const replies = {
  accepted: "yes",
  declined: "no",
  tentative: "maybe",
  tentativelyAccepted: "maybe",
  needsAction: "waiting",
  notResponded: "waiting",
  organizer: "yes",
};
function person(raw) {
  const address = raw?.email ?? raw?.emailAddress?.address;
  if (typeof address !== "string" || !address) return;
  return {
    address,
    name: raw.displayName ?? raw.emailAddress?.name,
    answer: replies[raw.responseStatus ?? raw.status?.response],
  };
}
function instant(v) {
  const raw = v?.dateTime;
  check(typeof raw === "string", "provider");
  const offset = /(Z|[+-]\d\d:\d\d)$/.test(raw);
  check(offset || v.timeZone === "UTC", "provider");
  const ms = Date.parse(raw + (offset ? "" : "Z"));
  check(Number.isFinite(ms), "provider");
  return ms;
}
function entry(account, cal, e) {
  const google = cal.from === "google";
  const series = e.recurringEventId ?? e.seriesMasterId;
  const cancelled = e.status === "cancelled" || e.isCancelled;
  const time =
    e.start.date || e.isAllDay
      ? {
          allDay: true,
          from: day(e.start.date ?? e.start.dateTime.slice(0, 10)),
          to: day(e.end.date ?? e.end.dateTime.slice(0, 10), -1),
        }
      : {
          allDay: false,
          start: instant(e.start),
          end: instant(e.end),
          zone: e.start.timeZone ?? "UTC",
        };
  const people = (e.attendees ?? []).map(person).filter(Boolean);
  const me = (e.attendees ?? []).find(
    (p) => p.self || p.email?.toLowerCase() === account.address?.toLowerCase(),
  );
  const answer = google
    ? person(me)?.answer
    : replies[e.responseStatus?.response];
  const alerts = google
    ? (e.reminders?.overrides ?? [])
        .filter((a) => a.method === "popup")
        .map((a) => a.minutes)
    : e.isReminderOn
      ? [e.reminderMinutesBeforeStart]
      : [];
  const note = google
    ? e.description
    : e.body?.contentType?.toLowerCase() === "text"
      ? e.body.content
      : e.bodyPreview;
  const link = urlFor(
    e.hangoutLink ??
      e.onlineMeeting?.joinUrl ??
      e.conferenceData?.entryPoints?.find((x) => x.entryPointType === "video")
        ?.uri,
  );
  return {
    calendar: cal.id,
    id: series ?? e.id,
    key: e.id,
    title: (google ? e.summary : e.subject) ?? "",
    kind: "event",
    time,
    people,
    organizer: person(e.organizer),
    answer,
    alerts,
    link,
    note,
    place: google ? e.location : e.location?.displayName,
    state: cancelled
      ? "cancelled"
      : answer === "waiting" || e.status === "tentative"
        ? "waiting"
        : "sure",
    fixed: !!(series || e.recurrence),
    readOnly: cal.readOnly || !!cancelled,
    etag: e.etag ?? e["@odata.etag"],
  };
}
export function cloudCalendars({ send = fetch, token }) {
  async function call(
    a,
    url,
    { method = "GET", body, etag, retry = method === "GET" } = {},
  ) {
    check(
      a?.id &&
        ["google", "microsoft"].includes(a.provider) &&
        a.calendar !== false,
      "scope",
    );
    const graph = a.provider === "microsoft";
    let refresh = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const grant = await token(a, refresh);
      check(grant, "expired");
      const options = {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: "Bearer " + grant,
          ...(graph && {
            Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"',
          }),
          ...(etag && { "If-Match": etag }),
          ...(body && { "Content-Type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      };
      let res;
      try {
        res = await send(String(url), options);
      } catch {
        if (!retry || attempt === 2)
          throw Error(method === "GET" ? "connection" : "uncertain");
        await wait(150 * (attempt + 1));
        continue;
      }
      if (res.ok)
        return res.status === 204 || res.status === 202
          ? { ok: true }
          : res.json();
      if (res.status === 401) {
        if (refresh || attempt === 2) throw Error("expired");
        refresh = true;
        continue;
      }
      if (res.status === 403) throw Error("scope");
      if ([404, 409, 412].includes(res.status)) throw Error("changed");
      if (res.status !== 429 && res.status < 500) throw Error("provider");
      const delay = Number(res.headers.get("Retry-After") ?? 0);
      if (!retry || attempt === 2 || !Number.isFinite(delay) || delay > 3)
        throw Error(
          res.status === 429
            ? "limited"
            : method === "GET"
              ? "provider"
              : "uncertain",
        );
      await wait(Math.max(150 * (attempt + 1), delay * 1000));
    }
  }
  async function pages(a, path, params) {
    const google = a.provider === "google";
    const first = new URL(path);
    let url = new URL(path);
    url.search = new URLSearchParams(params);
    const rows = [];
    for (let n = 0; n < 30; n++) {
      const r = await call(a, url);
      const data = google ? r.items : r.value;
      check(Array.isArray(data), "provider");
      rows.push(...data);
      if (google) {
        if (!r.nextPageToken) return rows;
        url.searchParams.set("pageToken", r.nextPageToken);
      } else {
        if (!r["@odata.nextLink"]) return rows;
        url = new URL(r["@odata.nextLink"]);
        check(
          url.origin === first.origin &&
            url.pathname === first.pathname &&
            !url.username &&
            !url.password,
          "provider",
        );
      }
    }
    throw Error("limited");
  }
  return {
    async list(a) {
      const google = a.provider === "google";
      const all = await pages(
        a,
        google
          ? googleRoot + "/users/me/calendarList"
          : graphRoot + "/calendars",
        google ? { minAccessRole: "reader", maxResults: 250 } : { $top: 100 },
      );
      return all
        .filter((c) => c.id && !c.deleted)
        .map((c, i) => ({
          id: a.id + ":" + c.id,
          account: a.id,
          from: a.provider,
          name: (google ? c.summaryOverride || c.summary : c.name) ?? c.id,
          color: colors[i % colors.length],
          shown: c.selected !== false,
          readOnly: google
            ? !["owner", "writer"].includes(c.accessRole)
            : c.canEdit !== true,
        }));
    },
    async events(a, cal, from, to) {
      check(
        Number.isSafeInteger(from) &&
          Number.isSafeInteger(to) &&
          from < to &&
          to - from <= 366 * 86400000,
      );
      const google = a.provider === "google";
      const all = await pages(
        a,
        root(a, cal) + (google ? "/events" : "/calendarView"),
        google
          ? {
              timeMin: iso(from),
              timeMax: iso(to),
              singleEvents: true,
              showDeleted: true,
              maxResults: 2500,
            }
          : { startDateTime: iso(from), endDateTime: iso(to), $top: 500 },
      );
      // A deleted Google instance may only have an identifier and no time.
      return all
        .filter((e) => e.id && e.start && e.end)
        .map((e) => entry(a, cal, e));
    },
  };
}
