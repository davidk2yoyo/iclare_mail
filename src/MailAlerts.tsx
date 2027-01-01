import { useState, useEffect, useRef } from "react";
import { request, type Header, type Account } from "./MailConnections";
import { quiet } from "./mail-tools";
import type { Tr } from "./AiSession";
type ReminderItem = { message: string; epoch: string; at: number };
function notify(tr: Tr) {
  if (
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
  try {
    new Notification("iClare Mail", {
      body: tr("You have a reminder", "Tienes un recordatorio"),
    });
  } catch {
    /* The reminder remains available inside the app. */
  }
}
export function useMailAlerts(
  auto: string[],
  rows: (Header & { a: Account; epoch: string })[],
  tr: Tr,
  note: (s: string) => void,
  sync: (id: string) => Promise<void>,
) {
  const [items, set] = useState<Record<string, ReminderItem[]>>({});
  const labels = useRef({ tr, note });
  labels.current = { tr, note };
  const enabled = localStorage.alerts === "yes";
  const latest = useRef(sync);
  latest.current = sync;
  const [time, tick] = useState(Date.now);
  const accounts = [...new Set(rows.map((r) => r.a.id))].join(",");
  const imap = [
    ...new Set(rows.filter((r) => r.a.kind === "imap").map((r) => r.a.id)),
  ].join(",");
  useEffect(() => {
    if (
      localStorage.alerts !== "yes" ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    const t = setInterval(async () => {
      const { tr, note } = labels.current;
      for (const id of imap.split(",").filter(Boolean)) {
        try {
          const s = await request<{
            paused: boolean;
            events: { key: string; at?: number; notified?: boolean }[];
          }>("workflows", { id, op: "list" });
          if (
            s.paused ||
            quiet(
              new Date().getHours(),
              Number(localStorage.quietFrom ?? 22),
              Number(localStorage.quietTo ?? 7),
            )
          )
            continue;
          const e = s.events.find(
            (x) => x.at && x.at <= Date.now() && !x.notified,
          );
          if (e) {
            await request("workflows", { id, op: "notified", key: e.key });
            notify(tr);
            note(tr("A reminder is due", "Tienes un recordatorio pendiente"));
          }
        } catch {}
      }
    }, 30000);
    return () => clearInterval(t);
  }, [imap, enabled]);
  useEffect(() => {
    for (const id of accounts.split(",").filter(Boolean)) {
      void request<ReminderItem[]>("defer", { id })
        .then((r) => set((old) => ({ ...old, [id]: r })))
        .catch(() => {});
    }
  }, [accounts]);
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      if (
        Object.values(items)
          .flat()
          .some((x) => x.at > time && x.at <= now)
      ) {
        notify(tr);
        note(tr("A reminder is due", "Tienes un recordatorio pendiente"));
      }
      tick(now);
    }, 15000);
    return () => clearInterval(t);
  }, [items, time]);
  useEffect(() => {
    if (!auto.length) return;
    // The window has six connections in all. This is the only one that stays
    // open, for every account, and it is released when the screen closes.
    const stop = new AbortController();
    let timer: number | undefined;
    async function watch() {
      let delay = 15000;
      try {
        const res = await request<{ changed?: string; available: boolean }>(
          "watch",
          { ids: auto },
          stop.signal,
        );
        if (stop.signal.aborted || !res.available) return;
        if (res.changed) await latest.current(res.changed);
        delay = 1500;
      } catch {}
      if (!stop.signal.aborted)
        timer = window.setTimeout(() => void watch(), delay);
    }
    void watch();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [auto.join(",")]);
  return {
    hidden: (id: string, epoch: string, message: string) =>
      items[id]?.some(
        (x) => x.message === message && x.epoch === epoch && x.at > time,
      ),
    async defer(id: string, epoch: string, message: string, at: number) {
      try {
        const list = await request<ReminderItem[]>("defer", {
          id,
          message,
          epoch,
          at,
        });
        set((old) => ({ ...old, [id]: list }));
        note(tr("Reminder set", "Recordatorio guardado"));
      } catch {
        note(
          tr("Could not set reminder", "No se pudo guardar el recordatorio"),
        );
      }
    },
  };
}
export function Reminder({
  tr,
  onClose,
  onSave,
}: {
  tr: Tr;
  onClose: () => void;
  onSave: (n: number) => void;
}) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => d.current?.showModal(), []);
  return (
    <dialog ref={d} className="commandList" onCancel={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const t = +new Date(
            String(new FormData(e.currentTarget).get("time")),
          );
          if (t > Date.now()) onSave(t);
        }}
      >
        <label>
          {tr("Remind me", "Recordarme")}
          <input name="time" type="datetime-local" required />
        </label>
        <button className="primary">{tr("Save", "Guardar")}</button>
        <button type="button" onClick={onClose}>
          {tr("Cancel", "Cancelar")}
        </button>
      </form>
    </dialog>
  );
}
export function AlertSettings({ tr }: { tr: Tr }) {
  const [error, warn] = useState(false);
  const [tested, status] = useState(false);
  async function testNotice() {
    status(false);
    try {
      if (
        typeof Notification === "undefined" ||
        (await Notification.requestPermission()) !== "granted"
      ) {
        warn(true);
        return;
      }
      new Notification("iClare Mail", {
        body: tr("Your notifications are ready.", "Tus avisos están listos."),
      });
      warn(false);
      status(true);
    } catch {
      warn(true);
    }
  }
  return (
    <>
      {(
        [
          [
            "autoRead",
            "Mark messages read on open",
            "Marcar como leído al abrir",
          ],
          ["alerts", "Notify me about new mail", "Avisar al recibir correo"],
          [
            "previewAlerts",
            "Include subject in notifications",
            "Mostrar asunto en avisos",
          ],
        ] as const
      ).map(([id, en, es]) => (
        <label key={id} className="settingRow">
          <span>
            <b>{tr(en, es)}</b>
          </span>
          <input
            type="checkbox"
            role="switch"
            defaultChecked={
              id === "autoRead"
                ? localStorage[id] !== "off"
                : localStorage[id] === "yes"
            }
            onChange={async (e) => {
              const input = e.currentTarget;
              if (
                id === "alerts" &&
                input.checked &&
                (!window.Notification ||
                  (await Notification.requestPermission()) !== "granted")
              ) {
                warn(true);
                input.checked = false;
              }
              localStorage[id] = input.checked ? "yes" : "off";
            }}
          />
        </label>
      ))}
      <button
        type="button"
        className="outline"
        onClick={() => void testNotice()}
      >
        {tr("Test notification", "Probar notificación")}
      </button>
      {tested && (
        <p role="status">
          {tr(
            "Test notification requested.",
            "Se solicitó un aviso de prueba.",
          )}
        </p>
      )}
      {error && (
        <p role="alert">
          {tr(
            "Allow notifications in your system settings.",
            "Permite las notificaciones en los ajustes del sistema.",
          )}
        </p>
      )}
      <label className="settingRow">
        <span>
          <b>{tr("Quiet hours", "Horario de silencio")}</b>
          <small>
            {tr(
              "No notices between these hours.",
              "Sin avisos entre estas horas.",
            )}
          </small>
        </span>
        {["quietFrom", "quietTo"].map((id, i) => (
          <input
            key={id}
            aria-label={i ? tr("End", "Fin") : tr("Start", "Inicio")}
            type="number"
            min="0"
            max="23"
            defaultValue={localStorage[id] ?? (i ? 7 : 22)}
            onChange={(e) => {
              if (e.target.validity.valid) localStorage[id] = e.target.value;
            }}
          />
        ))}
      </label>
    </>
  );
}
