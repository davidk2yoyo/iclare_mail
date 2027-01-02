// SPDX-License-Identifier: Apache-2.0
// Mounts CalendarBoard, DayPanel, EventCard and EventForm with fictional data
// and captures light, dark, English/Spanish and 390 px screenshots in screens/calendar.
// node scripts/calendar-shots.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createServer } from "vite";
import { chromium, webkit } from "playwright";

const outDir = path.resolve("screens/calendar");
mkdirSync(outDir, { recursive: true });

const HARNESS_URL = "/__calendar-harness.tsx";
const RESOLVED_ID = path.resolve("src/__calendar-harness.tsx").replaceAll("\\", "/");

const harnessSource = `
import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import "./calendar.css";
import { CalendarBoard, DayPanel, EventCard } from "./CalendarBoard.tsx";
import { EventForm } from "./EventForm.tsx";
import type { Calendar, Draft, Entry, Time, View } from "./calendar.ts";

function localMs(ymd: string, hm: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const [hh, mm] = hm.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const NOW = localMs("2027-02-03", "10:25");

const INITIAL_CALENDARS: Calendar[] = [
  {
    id: "cal-home",
    name: "Personal",
    color: "blue",
    from: "here",
    shown: true,
    readOnly: false,
  },
  {
    id: "cal-work",
    name: "Estudio Norte",
    color: "teal",
    from: "google",
    account: "alex@estudio-norte.test",
    shown: true,
    readOnly: false,
  },
  {
    id: "cal-team",
    name: "Equipo producto",
    color: "purple",
    from: "microsoft",
    account: "alex@empresa-demo.test",
    shown: true,
    readOnly: false,
  },
  {
    id: "cal-holidays",
    name: "Festivos y ferias",
    color: "orange",
    from: "link",
    shown: true,
    readOnly: true,
  },
];

const INITIAL_ENTRIES: Entry[] = [
  {
    id: "e-fair",
    key: "e-fair",
    title: "Feria de diseño local",
    kind: "event",
    time: { allDay: true, from: "2027-02-03", to: "2027-02-04" },
    place: "Recinto ferial pabellón 2",
    alerts: [],
    calendar: "cal-holidays",
    state: "sure",
    readOnly: true,
  },
  {
    id: "e-due",
    key: "e-due",
    title: "Vence factura dominio #2041 (148,50 EUR)",
    kind: "due",
    time: { allDay: true, from: "2027-02-03", to: "2027-02-03" },
    alerts: [1440],
    calendar: "cal-work",
    state: "sure",
    done: false,
    note: "Comprobar domiciliación antes de mediodía.",
    source: {
      account: "alex@estudio-norte.test",
      folder: "INBOX",
      epoch: "1",
      message: "msg-2041",
      subject: "Factura 2041 disponible",
      sender: "Facturación <pagos@oficinaclara.test>",
    },
  },
  {
    id: "e-done-rem",
    key: "e-done-rem",
    title: "Enviar contrato firmado a Lucía",
    kind: "reminder",
    time: {
      allDay: false,
      start: localMs("2027-02-03", "08:30"),
      end: localMs("2027-02-03", "09:15"),
      zone: ZONE,
    },
    alerts: [10],
    calendar: "cal-home",
    state: "sure",
    done: true,
  },
  {
    id: "e-review",
    key: "e-review",
    title: "Revisión de producto semanal",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-03", "10:00"),
      end: localMs("2027-02-03", "11:15"),
      zone: ZONE,
    },
    place: "Sala Brisa",
    link: "https://meet.example.test/producto-semanal",
    repeat: { every: "week", step: 1, days: [3] },
    alerts: [15],
    calendar: "cal-team",
    state: "sure",
    clash: true,
    organizer: { address: "marta@empresa-demo.test", name: "Marta Soler" },
    people: [
      { address: "alex@empresa-demo.test", name: "Álex", answer: "yes" },
      { address: "diego@empresa-demo.test", name: "Diego Paz", answer: "yes" },
      { address: "nuria@empresa-demo.test", name: "Nuria Sanz", answer: "maybe" },
    ],
    note: "Revisar avances del calendario y tiempos de carga en Windows.",
  },
  {
    id: "e-overlap",
    key: "e-overlap",
    title: "Llamada con imprenta",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-03", "10:30"),
      end: localMs("2027-02-03", "11:30"),
      zone: ZONE,
    },
    place: "Teléfono",
    alerts: [10],
    calendar: "cal-work",
    state: "sure",
    clash: true,
  },
  {
    id: "e-waiting",
    key: "e-waiting",
    title: "Demo con cliente Editorial Sur",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-03", "12:00"),
      end: localMs("2027-02-03", "13:00"),
      zone: ZONE,
    },
    link: "https://video.example.test/editorial-sur",
    alerts: [15, 60],
    calendar: "cal-work",
    state: "waiting",
    answer: "waiting",
    organizer: { address: "lucia@editorial-sur.test", name: "Lucía Prado" },
    people: [
      { address: "alex@estudio-norte.test", name: "Álex", answer: "waiting" },
      { address: "tomas@editorial-sur.test", name: "Tomás Gil", answer: "yes" },
    ],
    note: "Mostrar bandeja unificada y respuesta rápida con Clara.",
    source: {
      account: "alex@estudio-norte.test",
      folder: "INBOX",
      epoch: "1",
      message: "msg-991",
      subject: "¿Confirmamos la demo del miércoles?",
      sender: "Lucía Prado <lucia@editorial-sur.test>",
    },
  },
  {
    id: "e-cancel",
    key: "e-cancel",
    title: "Café con proveedor de papel",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-03", "15:00"),
      end: localMs("2027-02-03", "15:45"),
      zone: ZONE,
    },
    place: "Cafetería Central",
    alerts: [],
    calendar: "cal-home",
    state: "cancelled",
  },
  {
    id: "e-mon",
    key: "e-mon",
    title: "Planificación sprint febrero",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-01", "09:30"),
      end: localMs("2027-02-01", "11:00"),
      zone: ZONE,
    },
    alerts: [15],
    calendar: "cal-team",
    state: "sure",
  },
  {
    id: "e-tue",
    key: "e-tue",
    title: "Dentista",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-02", "13:00"),
      end: localMs("2027-02-02", "14:00"),
      zone: ZONE,
    },
    place: "Clínica Alameda",
    alerts: [30],
    calendar: "cal-home",
    state: "sure",
  },
  {
    id: "e-thu",
    key: "e-thu",
    title: "Entrega propuesta de marca",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-04", "11:00"),
      end: localMs("2027-02-04", "12:30"),
      zone: ZONE,
    },
    link: "https://video.example.test/marca",
    alerts: [15],
    calendar: "cal-work",
    state: "sure",
  },
  {
    id: "e-thu-rem",
    key: "e-thu-rem",
    title: "Revisar copias de seguridad",
    kind: "reminder",
    time: {
      allDay: false,
      start: localMs("2027-02-04", "16:00"),
      end: localMs("2027-02-04", "16:30"),
      zone: ZONE,
    },
    alerts: [10],
    calendar: "cal-home",
    state: "sure",
    done: false,
  },
  {
    id: "e-fri",
    key: "e-fri",
    title: "Comida de equipo",
    kind: "event",
    time: {
      allDay: false,
      start: localMs("2027-02-05", "14:00"),
      end: localMs("2027-02-05", "15:30"),
      zone: ZONE,
    },
    place: "Bistró Puerto",
    alerts: [30],
    calendar: "cal-team",
    state: "waiting",
    answer: "waiting",
  },
  {
    id: "e-next",
    key: "e-next",
    title: "Cierre trimestral de cuentas",
    kind: "due",
    time: { allDay: true, from: "2027-02-10", to: "2027-02-10" },
    alerts: [1440],
    calendar: "cal-work",
    state: "sure",
  },
];

function Harness() {
  const [mode, setMode] = useState<"board" | "side">("board");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [lang, setLang] = useState<"es" | "en">("es");
  const [view, setView] = useState<View>("week");
  const [day, setDay] = useState("2027-02-03");
  const [calendars, setCalendars] = useState<Calendar[]>(INITIAL_CALENDARS);
  const [entries, setEntries] = useState<Entry[]>(INITIAL_ENTRIES);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [formDraft, setFormDraft] = useState<{ draft: Draft; editing: boolean; id?: string } | null>(null);
  const [lastAction, setLastAction] = useState("");

  const tr = useMemo(
    () => (en: string, es: string) => (lang === "en" ? en : es),
    [lang],
  );

  // Expose deterministic control hooks for Playwright shots
  (window as any).__cal = {
    setMode,
    setTheme,
    setLang,
    setView,
    setDay,
    openEntry: (key: string | null) => setOpenKey(key),
    openForm: (editing = false) => {
      if (editing) {
        const e = entries.find((x) => x.id === "e-review")!;
        setFormDraft({ draft: e, editing: true, id: e.id });
      } else {
        setFormDraft({
          editing: false,
          draft: {
            title: "",
            kind: "event",
            time: {
              allDay: false,
              start: localMs("2027-02-03", "16:00"),
              end: localMs("2027-02-03", "17:00"),
              zone: ZONE,
            },
            alerts: [15],
            calendar: "cal-work",
          },
        });
      }
    },
    closeForm: () => setFormDraft(null),
    getLastAction: () => lastAction,
    getVisibleCount: () =>
      entries.filter((e) => calendars.find((c) => c.id === e.calendar)?.shown ?? true).length,
  };

  const openEntry = entries.find((e) => e.key === openKey) ?? null;
  const openCal = openEntry
    ? calendars.find((c) => c.id === openEntry.calendar)
    : undefined;
  const readOnlyEntry = entries.find((e) => e.id === "e-fair")!;
  const waitingEntry = entries.find((e) => e.id === "e-waiting")!;

  const handleCreate = (time: Time) => {
    setFormDraft({
      editing: false,
      draft: {
        title: "",
        kind: "event",
        time,
        alerts: [15],
        calendar: calendars.find((c) => !c.readOnly)?.id ?? "cal-home",
      },
    });
  };

  const handleMove = (entry: Entry, time: Time) => {
    setEntries((cur) => cur.map((x) => (x.key === entry.key ? { ...x, time } : x)));
    setLastAction("moved:" + entry.id);
  };

  const handleSave = (draft: Draft) => {
    if (formDraft?.editing && formDraft.id) {
      setEntries((cur) =>
        cur.map((x) => (x.id === formDraft.id ? { ...x, ...draft } : x)),
      );
      setLastAction("edited:" + draft.title);
    } else {
      const id = "e-new-" + Date.now();
      setEntries((cur) => [...cur, { ...draft, id, key: id, state: "sure" }]);
      setLastAction("created:" + draft.title);
    }
    setFormDraft(null);
  };

  return (
    <div
      className={"app" + (theme === "dark" ? " dark" : "")}
      style={{
        width: "100vw",
        height: "100dvh",
        overflow: "hidden",
        display: "flex",
        position: "relative",
      }}
    >
      {mode === "board" ? (
        <CalendarBoard
          view={view}
          day={day}
          now={NOW}
          entries={entries}
          calendars={calendars}
          onView={setView}
          onDay={setDay}
          onOpen={(entry) => setOpenKey(entry.key)}
          onCreate={handleCreate}
          onMove={handleMove}
          onShow={(id, shown) =>
            setCalendars((cur) =>
              cur.map((c) => (c.id === id ? { ...c, shown } : c)),
            )
          }
          onSettings={() => setLastAction("settings")}
          tr={tr}
        />
      ) : (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 20,
            padding: 16,
            width: "100%",
            height: "100%",
            overflow: "auto",
            alignItems: "flex-start",
            justifyContent: "center",
            background: "var(--bg)",
          }}
        >
          <div
            style={{
              width: "min(100%, 312px)",
              height: "min(760px, calc(100dvh - 32px))",
              borderRadius: 14,
              overflow: "hidden",
              border: "1px solid var(--line)",
              boxShadow: "var(--shadow)",
            }}
          >
            <DayPanel
              day={day}
              now={NOW}
              entries={entries}
              calendars={calendars}
              onDay={setDay}
              onOpen={(entry) => setOpenKey(entry.key)}
              onCreate={handleCreate}
              onFull={() => {
                setMode("board");
                setLastAction("full");
              }}
              tr={tr}
            />
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 16,
              width: "min(100%, 400px)",
            }}
          >
            <EventCard
              entry={waitingEntry}
              calendar={calendars.find((c) => c.id === waitingEntry.calendar)}
              onClose={() => setLastAction("close-card")}
              onEdit={(e) => setFormDraft({ draft: e, editing: true, id: e.id })}
              onRemove={(e) => setLastAction("remove:" + e.id)}
              onAnswer={(ans) => {
                setEntries((cur) =>
                  cur.map((x) =>
                    x.id === waitingEntry.id
                      ? { ...x, answer: ans, state: ans === "no" ? "cancelled" : "sure" }
                      : x,
                  ),
                );
                setLastAction("answer:" + ans);
              }}
              onSource={(src) => setLastAction("source:" + src.message)}
              onJoin={(url) => setLastAction("join:" + url)}
              tr={tr}
            />

            <EventCard
              entry={readOnlyEntry}
              calendar={calendars.find((c) => c.id === readOnlyEntry.calendar)}
              onClose={() => setLastAction("close-ro")}
              onEdit={() => setLastAction("should-not-edit")}
              onRemove={() => setLastAction("should-not-remove")}
              tr={tr}
            />
          </div>
        </div>
      )}

      {openEntry && mode === "board" && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "#0a142848",
            display: "grid",
            placeItems: "center",
            padding: 12,
            zIndex: 30,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenKey(null);
          }}
        >
          <EventCard
            entry={openEntry}
            calendar={openCal}
            onClose={() => setOpenKey(null)}
            onEdit={(e) => {
              setOpenKey(null);
              setFormDraft({ draft: e, editing: true, id: e.id });
            }}
            onRemove={(e) => {
              setEntries((cur) => cur.filter((x) => x.key !== e.key));
              setOpenKey(null);
              setLastAction("removed:" + e.id);
            }}
            onDone={(done) => {
              setEntries((cur) =>
                cur.map((x) => (x.key === openEntry.key ? { ...x, done } : x)),
              );
              setLastAction("done:" + done);
            }}
            onAnswer={(ans) => {
              setEntries((cur) =>
                cur.map((x) =>
                  x.key === openEntry.key
                    ? { ...x, answer: ans, state: ans === "no" ? "cancelled" : "sure" }
                    : x,
                ),
              );
              setLastAction("answer:" + ans);
            }}
            onSource={(src) => setLastAction("source:" + src.message)}
            onJoin={(url) => setLastAction("join:" + url)}
            tr={tr}
          />
        </div>
      )}

      {formDraft && (
        <EventForm
          draft={formDraft.draft}
          calendars={calendars}
          editing={formDraft.editing}
          onSave={handleSave}
          onClose={() => setFormDraft(null)}
          tr={tr}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
`;

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, strictPort: false },
  plugins: [
    {
      name: "calendar-shots-harness",
      resolveId(id) {
        if (id === HARNESS_URL || id === RESOLVED_ID) return RESOLVED_ID;
      },
      load(id) {
        if (id === RESOLVED_ID) return harnessSource;
      },
      configureServer(srv) {
        srv.middlewares.use((req, res, next) => {
          if (req.url === "/" || req.url === "/index.html") {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="icon" href="data:," />
  <title>iClare Calendar Harness</title>
</head>
<body style="margin:0">
  <div id="root"></div>
  <script type="module" src="${HARNESS_URL}"></script>
</body>
</html>`);
            return;
          }
          next();
        });
      },
    },
  ],
});

await server.listen();
const addr = server.httpServer.address();
const url = `http://127.0.0.1:${addr.port}/`;

const browser =
  process.env.BROWSER === "webkit"
    ? await webkit.launch()
    : await chromium.launch({
        executablePath:
          process.env.CHROME ||
          (process.platform === "win32"
            ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
            : undefined),
      });

const failures = [];
const shots = [];

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => failures.push("pageerror: " + e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") failures.push("console.error: " + msg.text());
  });

  await page.goto(url, { waitUntil: "networkidle" });
  await page.locator(".calRoot").waitFor();

  const shot = async (name) => {
    await page.waitForTimeout(180);
    const file = path.join(outDir, name + ".png");
    await page.screenshot({ path: file, animations: "disabled" });
    const metrics = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (metrics.scrollW > metrics.innerW + 1) {
      failures.push(`${name}: horizontal overflow ${metrics.scrollW} > ${metrics.innerW}`);
    }
    shots.push({ name, ...metrics });
  };

  // 1. Week view - light - ES (overlaps, now line, all-day, waiting dashed, cancelled strikethrough)
  await shot("01-week-light-es");

  // Verify calendar visibility toggle works
  const beforeCount = await page.evaluate(() => window.__cal.getVisibleCount());
  await page.getByLabel("Mostrar Personal").click();
  const afterCount = await page.evaluate(() => window.__cal.getVisibleCount());
  assert.ok(afterCount < beforeCount, "Hiding Personal calendar should filter entries");
  await page.getByLabel("Mostrar Personal").click();

  // 2. Day view - light - ES
  await page.getByRole("button", { name: "Día", exact: true }).click();
  await shot("02-day-light-es");

  // 3. Month view - light - ES
  await page.getByRole("button", { name: "Mes", exact: true }).click();
  await shot("03-month-light-es");

  // 4. List view - light - ES
  await page.getByRole("button", { name: "Lista", exact: true }).click();
  await shot("04-list-light-es");

  // 5. Week view - dark - EN
  await page.evaluate(() => {
    window.__cal.setTheme("dark");
    window.__cal.setLang("en");
    window.__cal.setView("week");
  });
  await page.getByRole("button", { name: "Today", exact: true }).waitFor();
  await shot("05-week-dark-en");

  // 6. Month view - dark - ES
  await page.evaluate(() => {
    window.__cal.setLang("es");
    window.__cal.setView("month");
  });
  await shot("06-month-dark-es");

  // 7. DayPanel + EventCard (normal/waiting with source mail + readOnly without edit/delete) - light
  await page.evaluate(() => {
    window.__cal.setTheme("light");
    window.__cal.setMode("side");
  });
  await page.locator(".dayPanel").waitFor();
  // Verify readOnly EventCard has NO Edit/Delete buttons and shows Solo lectura
  const roCard = page.locator(".eventCard").nth(1);
  assert.equal(await roCard.getByRole("button", { name: "Editar" }).count(), 0);
  assert.equal(await roCard.getByRole("button", { name: "Eliminar" }).count(), 0);
  await roCard.getByText("Solo lectura").waitFor();
  // Verify origin mail button triggers onSource
  await page.locator(".ecSourceBtn").click();
  assert.equal(
    await page.evaluate(() => window.__cal.getLastAction()),
    "source:msg-991",
  );
  await shot("07-daypanel-card-light");

  // 8. EventForm modal - dark - ES (editing repeating event + creating new event validation)
  await page.evaluate(() => {
    window.__cal.setTheme("dark");
    window.__cal.setMode("board");
    window.__cal.setView("week");
    window.__cal.openForm(true);
  });
  await page.locator("dialog.eventDialog[open]").waitFor();
  await shot("08-eventform-dark");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  assert.equal(
    await page.evaluate(() => window.__cal.getLastAction()),
    "edited:Revisión de producto semanal",
  );

  // 9. 390px mobile: Week view MUST switch to List view automatically
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__cal.setTheme("light");
    window.__cal.setView("week");
  });
  await page.locator(".listShell").waitFor();
  await shot("09-390-week-to-list-light");

  // 10. 390px mobile: Day view - dark
  await page.evaluate(() => {
    window.__cal.setTheme("dark");
    window.__cal.setView("day");
  });
  await page.locator(".timeShell").waitFor();
  await shot("10-390-day-dark");

  // 11. 390px mobile: Month view - light (compact dots + selected day agenda)
  await page.evaluate(() => {
    window.__cal.setTheme("light");
    window.__cal.setView("month");
  });
  await page.locator(".monthMobileAgenda").waitFor();
  await shot("11-390-month-light");

  // 12. 390px mobile: DayPanel + EventCard - dark
  await page.evaluate(() => {
    window.__cal.setTheme("dark");
    window.__cal.setMode("side");
  });
  await page.locator(".dayPanel").waitFor();
  await shot("12-390-daypanel-dark");

  console.log(JSON.stringify({ shots, failures }, null, 2));
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  await browser.close();
  await server.close();
}
