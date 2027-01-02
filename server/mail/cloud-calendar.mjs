// SPDX-License-Identifier: Apache-2.0
// Provider calendars are read on demand. No mailbox or calendar copy here.
import { setTimeout as wait } from "node:timers/promises";
import { createHash } from "node:crypto";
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
// Only the kind and completion flag travel with a personal reminder.
// The source message, account and local IDs never go in this property.
const property =
  "String {d0b1a455-61e9-4d86-b865-99bbc8ab787e} Name iClareTask";
function taskFields(google, kind, done = false) {
  const value = kind + (done ? ":done" : "");
  return google
    ? { extendedProperties: { private: { iclareTask: value } } }
    : { singleValueExtendedProperties: [{ id: property, value }] };
}
function entry(account, cal, e) {
  const google = cal.from === "google";
  const task = google
    ? e.extendedProperties?.private?.iclareTask
    : e.singleValueExtendedProperties?.find((p) => p.id === property)?.value;
  const personal =
    !e.attendees?.length &&
    typeof task === "string" &&
    /^(due|reminder)(:done)?$/.test(task);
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
    uid: google ? e.iCalUID : e.iCalUId,
    kind: personal ? task.split(":")[0] : "event",
    ...(personal && { done: task.endsWith(":done") }),
    time,
    people,
    organizer: person(e.organizer),
    incomplete:
      !!e.attendeesOmitted || people.length !== (e.attendees?.length ?? 0),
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

const week = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
// Graph uses a local clock and zone. Google's timed UNTIL must be UTC,
// even when the series crosses a daylight-saving boundary.
function clock(ms, zone) {
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return local.format(ms).replace(" ", "T");
}
function lastSecond(date, zone) {
  const target = Date.parse(date + "T23:59:59Z");
  let ms = target;
  for (let i = 0; i < 3; i++) ms += target - Date.parse(clock(ms, zone) + "Z");
  return iso(ms).replace(".000", "").replace(/[-:]/g, "");
}
function recurrence(d, google) {
  const r = d.repeat;
  if (!r) return;
  const t = d.time,
    zone = t.allDay ? "UTC" : t.zone;
  const date = t.allDay ? t.from : clock(t.start, zone).slice(0, 10);
  const types = {
    day: ["DAILY", "daily"],
    week: ["WEEKLY", "weekly"],
    month: ["MONTHLY", "absoluteMonthly"],
    year: ["YEARLY", "absoluteYearly"],
  };
  check(
    Object.hasOwn(types, r.every) &&
      Number.isSafeInteger(r.step) &&
      r.step >= 1 &&
      r.step <= 999,
  );
  const [freq, type] = types[r.every];
  const days = r.days?.length ? r.days : [new Date(date).getUTCDay()];
  check(days.length <= 7 && days.every((x) => Number.isInteger(x) && week[x]));
  if (r.until) check(day(r.until) >= date);
  if (google) {
    let rule = "RRULE:FREQ=" + freq + ";INTERVAL=" + r.step;
    if (r.every === "week")
      rule +=
        ";BYDAY=" +
        days.map((x) => week[x].slice(0, 2).toUpperCase()).join(",");
    if (r.until)
      rule +=
        ";UNTIL=" +
        (t.allDay ? r.until.replaceAll("-", "") : lastSecond(r.until, zone));
    return [rule];
  }
  const pattern = { type, interval: r.step };
  if (r.every === "week")
    Object.assign(pattern, {
      daysOfWeek: days.map((x) => week[x]),
      firstDayOfWeek: "monday",
    });
  if (["month", "year"].includes(r.every))
    pattern.dayOfMonth = Number(date.slice(8));
  if (r.every === "year") pattern.month = Number(date.slice(5, 7));
  return {
    pattern,
    range: {
      startDate: date,
      ...(r.until ? { type: "endDate", endDate: r.until } : { type: "noEnd" }),
    },
  };
}
function timeFields(t, google) {
  if (t.allDay) {
    const first = day(t.from),
      end = day(t.to, 1);
    check(first < end);
    const at = (date) =>
      google ? { date } : { dateTime: date + "T00:00:00", timeZone: "UTC" };
    return {
      start: at(first),
      end: at(end),
      ...(!google && { isAllDay: true }),
    };
  }
  check(
    t.allDay === false &&
      Number.isSafeInteger(t.start) &&
      Number.isSafeInteger(t.end) &&
      t.start < t.end &&
      typeof t.zone === "string" &&
      t.zone,
  );
  const at = (ms) => ({
    dateTime: google ? iso(ms) : clock(ms, t.zone),
    timeZone: t.zone,
  });
  return {
    start: at(t.start),
    end: at(t.end),
    ...(!google && { isAllDay: false }),
  };
}
function payload(d, cal, notify, old, prior) {
  const google = cal.from === "google";
  check(
    d.calendar === cal.id &&
      ["event", "due", "reminder"].includes(d.kind) &&
      typeof d.title === "string" &&
      d.title.trim() &&
      d.time,
  );
  check(
    Array.isArray(d.alerts) &&
      d.alerts.length <= (google ? 5 : 1) &&
      d.alerts.every((x) => Number.isInteger(x) && x >= 0 && x <= 40320),
  );
  const out = timeFields(d.time, google);
  if (d.kind !== "event" || (prior?.kind && prior.kind !== "event")) {
    check(!notify && !d.people?.length && !old?.attendees?.length, "scope");
    Object.assign(
      out,
      taskFields(google, d.kind, prior?.kind === d.kind && prior.done),
    );
  }
  if (d.repeat) {
    check(!old, "fixed");
    out.recurrence = recurrence(d, google);
  }
  if (d.people !== undefined) {
    check(Array.isArray(d.people) && d.people.length <= 200);
    if (!google && d.people.length && !notify) throw Error("notify");
    const before = old?.attendees?.map(person).filter(Boolean) ?? [];
    const addresses = (people) =>
      people
        .map((p) => p.address.toLowerCase())
        .sort()
        .join(",");
    if (addresses(before) !== addresses(d.people)) {
      check(!old?.attendeesOmitted, "changed");
      out.attendees = d.people.map((p) => {
        check(
          typeof p.address === "string" &&
            /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(p.address),
        );
        return google
          ? { email: p.address, displayName: p.name }
          : {
              emailAddress: { address: p.address, name: p.name },
              type: "required",
            };
      });
    }
  }
  const link = d.link && urlFor(d.link);
  if (d.link) check(link);
  const previous = old && entry({}, cal, old);
  const note = [
    d.note,
    link && link !== previous?.link && !d.note?.includes(link) ? link : "",
  ]
    .filter(Boolean)
    .join("\n");
  const contentChanged =
    !old || (d.note ?? "") !== (previous.note ?? "") || link !== previous.link;
  if (google) {
    out.summary = d.title;
    out.location = d.place ?? "";
    if (contentChanged)
      out.description = note
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    if (!old || JSON.stringify(previous.alerts) !== JSON.stringify(d.alerts))
      out.reminders = {
        useDefault: false,
        overrides: d.alerts.map((minutes) => ({ method: "popup", minutes })),
      };
  } else {
    out.subject = d.title;
    if (!old || d.place !== previous.place)
      out.location = { displayName: d.place ?? "" };
    if (contentChanged) {
      check(!old?.isOnlineMeeting, "fixed");
      out.body = { contentType: "text", content: note };
    }
    out.isReminderOn = d.alerts.length > 0;
    if (d.alerts.length) out.reminderMinutesBeforeStart = d.alerts[0];
  }
  return out;
}
function permission(cal, opts) {
  check(typeof opts?.notify === "boolean");
  check(cal.readOnly === false, "scope");
  return opts.notify;
}
const updates = (cal, notify) =>
  cal.from === "google" ? "?sendUpdates=" + (notify ? "all" : "none") : "";
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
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
    let refresh = false,
      refreshed = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const grant = await token(a, refresh);
      refresh = false;
      check(grant, "reauth");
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
        if (refreshed || attempt === 2) throw Error("reauth");
        refreshed = true;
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
  async function target(a, cal, e, opts, answer = false) {
    const notify = permission(cal, opts);
    check(e?.calendar === cal.id && !e.readOnly, "scope");
    const url = root(a, cal) + "/events/" + segment(e.key);
    const old = await call(a, url);
    const etag = old.etag ?? old["@odata.etag"];
    check(
      old.id === e.key &&
        (old.recurringEventId ?? old.seriesMasterId ?? old.id) === e.id &&
        etag &&
        (!e.etag || e.etag === etag),
      "changed",
    );
    check(old.type !== "seriesMaster" && !old.recurrence, "fixed");
    if (notify && !answer) check(!old.attendeesOmitted, "changed");
    // Exchange sends meeting updates and cancellations on its own.
    if (
      !answer &&
      cal.from === "microsoft" &&
      !notify &&
      (old.attendees?.length || old.isOrganizer === false)
    )
      throw Error("notify");
    return { url, notify, old, etag };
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
          : {
              startDateTime: iso(from),
              endDateTime: iso(to),
              $top: 500,
              $expand:
                "singleValueExtendedProperties($filter=id eq '" +
                property +
                "')",
            },
      );
      // A deleted Google instance may only have an identifier and no time.
      return all
        .filter((e) => e.id && e.start && e.end)
        .map((e) => entry(a, cal, e));
    },

    async create(a, cal, draft, opts) {
      const notify = permission(cal, opts);
      check(
        typeof opts.requestId === "string" &&
          opts.requestId.trim() &&
          opts.requestId.length <= 256,
      );
      const google = cal.from === "google";
      const url = root(a, cal) + "/events";
      const body = payload(draft, cal, notify);
      const id = hash([a.id, cal.id, opts.requestId]);
      const tag = hash([body, notify]);
      if (google) {
        body.id = id;
        body.extendedProperties = {
          private: { ...body.extendedProperties?.private, iclareRequest: tag },
        };
      } else body.transactionId = id;
      let result;
      try {
        result = await call(a, url + updates(cal, notify), {
          method: "POST",
          body,
          retry: true,
        });
      } catch (error) {
        if (!google || error.message !== "changed") throw error;
        // A lost reply to insert may surface as a duplicate on retry.
        result = await call(a, url + "/" + id);
        check(
          result.id === id &&
            result.extendedProperties?.private?.iclareRequest === tag &&
            result.status !== "cancelled",
          "changed",
        );
      }
      return { ...entry(a, cal, result), kind: draft.kind };
    },
    async change(a, cal, e, draft, opts) {
      const { url, notify, old, etag } = await target(a, cal, e, opts);
      const body = payload(draft, cal, notify, old, e);
      const changed = entry(
        a,
        cal,
        await call(a, url + updates(cal, notify), {
          method: "PATCH",
          body,
          etag,
        }),
      );
      return {
        ...changed,
        kind: draft.kind,
        done: draft.kind === e.kind && e.done,
      };
    },
    async done(a, cal, e, done, opts) {
      check(
        typeof done === "boolean" &&
          ["due", "reminder"].includes(e.kind) &&
          opts?.notify === false,
        "scope",
      );
      const { url, old, etag } = await target(a, cal, e, opts);
      check(
        !old.attendees?.length &&
          !old.attendeesOmitted &&
          old.isOrganizer !== false,
        "scope",
      );
      const result = await call(a, url + updates(cal, false), {
        method: "PATCH",
        etag,
        body: taskFields(cal.from === "google", e.kind, done),
      });
      return { ...entry(a, cal, result), kind: e.kind, done };
    },
    async remove(a, cal, e, opts) {
      const { url, notify, etag } = await target(a, cal, e, opts);
      return call(a, url + updates(cal, notify), { method: "DELETE", etag });
    },
    async answer(a, cal, e, answer, opts) {
      const responses = {
        yes: ["accepted", "accept"],
        no: ["declined", "decline"],
        maybe: ["tentative", "tentativelyAccept"],
      };
      check(Object.hasOwn(responses, answer));
      const { url, notify, old, etag } = await target(a, cal, e, opts, true);
      const [responseStatus, action] = responses[answer];
      if (cal.from === "google") {
        const self = old.attendees?.find((p) => p.self);
        check(self?.email && !self.organizer, "scope");
        return call(a, url + updates(cal, notify), {
          method: "PATCH",
          etag,
          body: {
            attendeesOmitted: true,
            attendees: [{ email: self.email, responseStatus }],
          },
        });
      }
      check(!old.isOrganizer, "scope");
      return call(a, url + "/" + action, {
        method: "POST",
        etag,
        body: { sendResponse: notify },
      });
    },
  };
}
