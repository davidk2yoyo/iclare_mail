import test from "node:test";
import assert from "node:assert/strict";
import {
  dayText,
  daysOf,
  momentOf,
  readDay,
  repeated,
  ruleOf,
  timeOn,
  wallOf,
} from "../src/moments.ts";
import {
  happens,
  readCalendar,
  rule,
  writeAnswer,
  writeEvent,
} from "../server/mail/ics.mjs";

const days = (text, start, from = start, to = "2030-12-31") =>
  repeated(rule(text), readDay(start), readDay(from), readDay(to)).map(dayText);

test("a day that does not exist is refused", () => {
  assert.equal(readDay("2027-02-29"), undefined);
  assert.equal(dayText(readDay("2028-02-29")), "2028-02-29");
});
test("the hour on the wall survives the change of clocks", () => {
  const zone = "Europe/Madrid";
  const at = momentOf({ day: readDay("2027-03-27"), sec: 36000 }, zone);
  assert.equal(new Date(at).toISOString(), "2027-03-27T09:00:00.000Z");
  const next = timeOn(
    { allDay: false, start: at, end: at + 3600000, zone },
    readDay("2027-03-29"),
  );
  assert.equal(new Date(next.start).toISOString(), "2027-03-29T08:00:00.000Z");
  // 02:30 does not exist that night: it becomes 03:30.
  const lost = momentOf({ day: readDay("2027-03-28"), sec: 9000 }, zone);
  assert.equal(wallOf(lost, zone).sec, 12600);
  // 02:30 happens twice in October: the first one.
  const twice = momentOf({ day: readDay("2027-10-31"), sec: 9000 }, zone);
  assert.equal(new Date(twice).toISOString(), "2027-10-31T00:30:00.000Z");
});
test("rules of the standard", () => {
  // Examples of RFC 5545, section 3.8.5.3.
  assert.deepEqual(days("FREQ=DAILY;COUNT=3", "1997-09-02"), [
    "1997-09-02",
    "1997-09-03",
    "1997-09-04",
  ]);
  assert.deepEqual(
    days("FREQ=WEEKLY;INTERVAL=2;COUNT=4;WKST=MO;BYDAY=TU,SU", "1997-08-05"),
    ["1997-08-05", "1997-08-10", "1997-08-19", "1997-08-24"],
  );
  assert.deepEqual(
    days("FREQ=WEEKLY;INTERVAL=2;COUNT=4;WKST=SU;BYDAY=TU,SU", "1997-08-05"),
    ["1997-08-05", "1997-08-17", "1997-08-19", "1997-08-31"],
  );
  assert.deepEqual(days("FREQ=MONTHLY;COUNT=3;BYDAY=1FR", "1997-09-05"), [
    "1997-09-05",
    "1997-10-03",
    "1997-11-07",
  ]);
  assert.deepEqual(days("FREQ=MONTHLY;COUNT=3;BYMONTHDAY=-3", "1997-09-28"), [
    "1997-09-28",
    "1997-10-29",
    "1997-11-28",
  ]);
  assert.deepEqual(
    days("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3", "1997-09-30"),
    ["1997-09-30", "1997-10-31", "1997-11-28"],
  );
  assert.deepEqual(
    days("FREQ=MONTHLY;COUNT=3;BYDAY=FR;BYMONTHDAY=13", "1998-02-13"),
    ["1998-02-13", "1998-03-13", "1998-11-13"],
  );
  assert.deepEqual(days("FREQ=YEARLY;COUNT=3;BYDAY=20MO", "1997-05-19"), [
    "1997-05-19",
    "1998-05-18",
    "1999-05-17",
  ]);
  assert.deepEqual(
    days(
      "FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8;COUNT=3",
      "1996-11-05",
    ),
    ["1996-11-05", "2000-11-07", "2004-11-02"],
  );
  // The 31st only exists in some months, and a leap day every four years.
  assert.deepEqual(days("FREQ=MONTHLY;COUNT=3", "2027-01-31"), [
    "2027-01-31",
    "2027-03-31",
    "2027-05-31",
  ]);
  assert.deepEqual(
    days("FREQ=YEARLY;COUNT=2", "2028-02-29", "2028-02-29", "2040-01-01"),
    ["2028-02-29", "2032-02-29"],
  );
  assert.equal(rule("FREQ=MINUTELY"), undefined);
  assert.deepEqual(
    days("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31", "2027-02-01"),
    [],
  );
});
test("our own repetition", () => {
  const r = ruleOf({
    every: "week",
    step: 1,
    days: [1, 3],
    until: "2027-01-13",
  });
  assert.deepEqual(
    repeated(r, readDay("2027-01-04"), 0, readDay("2028-01-01")).map(dayText),
    ["2027-01-04", "2027-01-06", "2027-01-11", "2027-01-13"],
  );
});

const outlook = [
  "BEGIN:VCALENDAR",
  "METHOD:REQUEST",
  "BEGIN:VTIMEZONE",
  "TZID:SA Pacific Standard Time",
  "BEGIN:STANDARD",
  "DTSTART:16010101T000000",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0500",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  'ORGANIZER;CN="Ruiz, Ana":mailto:ana@example.test',
  "ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:Alex@example.test",
  "UID:abc-1",
  "SUMMARY;LANGUAGE=es:Revisión\\, parte 2",
  "DTSTART;TZID=SA Pacific Standard Time:20270105T150000",
  "DTEND;TZID=SA Pacific Standard Time:20270105T160000",
  "LOCATION:https://teams.microsoft.com/l/meetup-join/19%3ame",
  " eting_1",
  "SEQUENCE:2",
  "STATUS:CONFIRMED",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
test("an Outlook invitation", () => {
  const c = readCalendar(outlook, "Europe/Madrid");
  const [e] = c.events;
  assert.equal(c.method, "REQUEST");
  assert.equal(e.title, "Revisión, parte 2");
  assert.equal(e.start.zone, "America/Bogota");
  const [h] = happens(e, Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1));
  assert.equal(
    new Date(h.time.start).toISOString(),
    "2027-01-05T20:00:00.000Z",
  );
  assert.equal(h.time.end - h.time.start, 3600000);
  assert.deepEqual(e.organizer, {
    address: "ana@example.test",
    name: "Ruiz, Ana",
    answer: "waiting",
  });
  assert.equal(
    e.link,
    "https://teams.microsoft.com/l/meetup-join/19%3ameeting_1",
  );
  const back = writeAnswer(e, { address: "alex@example.test" }, "yes", 0);
  assert.match(back, /METHOD:REPLY/);
  assert.match(
    back.replace(/\r\n /g, ""),
    /DTSTART;TZID=SA Pacific Standard Time:20270105T150000/,
  );
  assert.match(
    back.replace(/\r\n /g, ""),
    /ATTENDEE;PARTSTAT=ACCEPTED:mailto:alex@example\.test/,
  );
  assert.ok(back.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
});
test("a repeated event with a change and a day off", () => {
  const cal = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:r",
    "SUMMARY:Equipo",
    "DTSTART;TZID=Europe/Madrid:20270322T100000",
    "DURATION:PT30M",
    "RRULE:FREQ=WEEKLY;COUNT=4",
    "EXDATE;TZID=Europe/Madrid:20270329T100000",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:r",
    "SUMMARY:Equipo, otra hora",
    "RECURRENCE-ID;TZID=Europe/Madrid:20270405T100000",
    "DTSTART;TZID=Europe/Madrid:20270405T120000",
    "DURATION:PT30M",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const { events } = readCalendar(cal);
  const main = events.find((e) => e.again === undefined),
    others = events.filter((e) => e.again !== undefined);
  const all = happens(main, Date.UTC(2027, 2, 1), Date.UTC(2027, 5, 1), others);
  assert.deepEqual(
    all.map((h) => new Date(h.time.start).toISOString()),
    ["2027-03-22T09:00:00.000Z", "2027-04-12T08:00:00.000Z"],
  );
  assert.equal(happens(others[0], 0, Date.UTC(2028, 0, 1)).length, 1);
});
test("all-day events end the day before", () => {
  const { events } = readCalendar(
    "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20270105\nDTEND;VALUE=DATE:20270107\nEND:VEVENT\nEND:VCALENDAR",
  );
  const [h] = happens(events[0], Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1));
  assert.deepEqual(daysOf(h.time), ["2027-01-05", "2027-01-06"]);
});
test("what we write is read back the same", () => {
  const zone = "America/New_York";
  const start = momentOf({ day: readDay("2027-03-10"), sec: 32400 }, zone);
  const text = writeEvent(
    {
      uid: "u1",
      seq: 1,
      title: "Café; con Ana, \n y 🎉 " + "muy ".repeat(40),
      time: { allDay: false, start, end: start + 1800000, zone },
      repeat: { every: "week", step: 1, days: [3], until: "2027-03-24" },
      skip: [],
      organizer: { address: "alex@example.test", name: 'A "x"' },
      people: [{ address: "ana@example.test" }],
    },
    { method: "REQUEST" },
  );
  assert.ok(text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  const c = readCalendar(text);
  const all = happens(c.events[0], start - 1, start + 40 * 86400000);
  assert.deepEqual(
    all.map((h) => new Date(h.time.start).toISOString()),
    [
      "2027-03-10T14:00:00.000Z",
      "2027-03-17T13:00:00.000Z",
      "2027-03-24T13:00:00.000Z",
    ],
  );
  assert.match(c.events[0].title, /^Café; con Ana, {2,}?y 🎉/);
  assert.equal(c.events[0].people[0].address, "ana@example.test");
});
test("hostile calendars stay within limits", () => {
  assert.throws(() => readCalendar("nothing"));
  assert.throws(() =>
    readCalendar("BEGIN:VCALENDAR\n" + "BEGIN:X\n".repeat(9)),
  );
  const { events, skipped } = readCalendar(
    "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20271399T000000Z\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:19700101T000000Z\nRRULE:FREQ=DAILY\nEND:VEVENT\nEND:VCALENDAR",
  );
  assert.equal(skipped, 1);
  const t = Date.now();
  assert.equal(
    happens(events[0], Date.UTC(2027, 0, 1), Date.UTC(2027, 0, 8)).length,
    7,
  );
  assert.ok(Date.now() - t < 1500);
});
