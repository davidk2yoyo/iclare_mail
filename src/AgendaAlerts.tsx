// SPDX-License-Identifier: Apache-2.0
// Events that are about to start and things to do, while the app is open.
import { useEffect, useRef, useState } from "react";
import { Bell, CalendarClock, Check, Clock, X } from "lucide-react";
import type { Tr } from "./AiSession";
import type { Entry } from "./calendar";
import { startOf } from "./moments";
import { whenText } from "./agenda-words";
import { quiet } from "./mail-tools";
import { agenda, agendaChanged, openAgenda, useAgendaNews } from "./agenda";
type Alert = {
  id: string;
  also: string[];
  at: number;
  late: boolean;
  entry: Entry;
};
export function AgendaAlerts({
  tr: t,
  privateList,
}: {
  tr: Tr;
  privateList: boolean;
}) {
  const [list, set] = useState<Alert[]>([]);
  const [more, all] = useState(false);
  const rung = useRef(new Set<string>());
  const words = useRef({ t, privateList });
  words.current = { t, privateList };
  const look = () =>
    void agenda<{ alerts: Alert[] }>("alerts")
      .then(({ alerts }) => {
        set(alerts);
        const fresh = alerts.filter((a) => !rung.current.has(a.id));
        for (const a of fresh) rung.current.add(a.id);
        if (
          !fresh.length ||
          typeof Notification === "undefined" ||
          Notification.permission !== "granted" ||
          localStorage.alerts !== "yes" ||
          quiet(
            new Date().getHours(),
            Number(localStorage.quietFrom ?? 22),
            Number(localStorage.quietTo ?? 7),
          )
        )
          return;
        const { t, privateList } = words.current;
        try {
          new Notification(
            privateList || fresh.length > 1
              ? t("You have reminders", "Tienes recordatorios")
              : fresh[0].entry.title,
            {
              body:
                privateList || fresh.length > 1
                  ? "iClare Mail"
                  : whenText(fresh[0].entry.time, t),
            },
          );
        } catch {
          /* The notice stays inside the app. */
        }
      })
      .catch(() => {});
  useEffect(() => {
    look();
    const timer = setInterval(look, 20000);
    return () => clearInterval(timer);
  }, []);
  useAgendaNews(look);
  if (!list.length) return null;
  const shut = (a: Alert, extra: object = {}) => {
    set((l) => l.filter((x) => x !== a));
    void agenda("told", { ids: [a.id, ...a.also], ...extra })
      .catch(() => {})
      .then(agendaChanged);
  };
  const shown = more ? list : list.slice(0, 2);
  return (
    <aside
      className="agendaAlerts"
      aria-label={t("Reminders", "Recordatorios")}
      aria-live="polite"
    >
      {shown.map((a) => {
        const e = a.entry,
          todo = e.kind !== "event";
        const left = Math.round((startOf(e.time) - Date.now()) / 60000);
        return (
          <section key={a.id}>
            {todo ? <Bell size={18} /> : <CalendarClock size={18} />}
            <div>
              <b dir="auto">
                {privateList ? t("Reminder", "Recordatorio") : e.title}
              </b>
              <small>
                {whenText(e.time, t)}
                {!e.time.allDay &&
                  left > 0 &&
                  left < 120 &&
                  " · " + t("in ", "en ") + left + " min"}
                {a.late && todo && " · " + t("pending", "pendiente")}
              </small>
              <p>
                {todo && (
                  <button
                    className="primary"
                    onClick={() => {
                      set((l) => l.filter((x) => x !== a));
                      void agenda("done", { key: e.key, done: true })
                        .catch(() => {})
                        .then(agendaChanged);
                    }}
                  >
                    <Check />
                    {t("Done", "Hecho")}
                  </button>
                )}
                {e.link && !privateList && (
                  <a
                    className="primary"
                    href={e.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => shut(a)}
                  >
                    {t("Join", "Entrar")}
                  </a>
                )}
                <button
                  onClick={() => openAgenda({ at: startOf(e.time) })}
                >
                  {t("Open", "Abrir")}
                </button>
                <button
                  onClick={() =>
                    shut(a, {
                      key: e.key,
                      again: Date.now() + (todo ? 60 : 5) * 60000,
                    })
                  }
                >
                  <Clock />
                  {todo ? t("In 1 hour", "En 1 hora") : "5 min"}
                </button>
              </p>
            </div>
            <button
              className="iconButton"
              aria-label={t("Dismiss", "Cerrar")}
              onClick={() => shut(a)}
            >
              <X size={16} />
            </button>
          </section>
        );
      })}
      {list.length > 2 && (
        <button className="link" onClick={() => all(!more)}>
          {more
            ? t("Show fewer", "Ver menos")
            : t("See ", "Ver ") + (list.length - 2) + t(" more", " más")}
        </button>
      )}
    </aside>
  );
}
