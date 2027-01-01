// SPDX-License-Identifier: Apache-2.0
import { memory, readers } from "./desktop-memory";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CloudOff,
  HardDrive,
  HardDriveDownload,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { Tr } from "./AiSession";
import { request, type Status } from "./MailConnections";
import { MailboxMark } from "./MailboxLogo";
import { useMailboxColors } from "./MailboxColor";
import "./mail-copy.css";
export type CopyState = {
  available: boolean;
  on: boolean;
  /** In megabytes. */
  limit: number;
  months: number;
  used: number;
  full?: "limit" | "disk";
  stamp?: number;
  accounts: Record<
    string,
    {
      phase: "waiting" | "lists" | "texts" | "ready" | "off" | "session";
      failed?: "auth" | "connection";
      messages: number;
      texts: number;
      bytes: number;
      waiting: number;
    }
  >;
};
export const copySizes = [500, 1000, 2000, 5000, 10000, 20000];
export function size(bytes: number, tr: Tr) {
  const [n, unit] =
    bytes >= 1e9
      ? [bytes / 1e9, "GB"]
      : bytes >= 1e6
        ? [bytes / 1e6, "MB"]
        : [bytes / 1e3, "KB"];
  return (
    n.toLocaleString(tr("en", "es"), {
      maximumFractionDigits: n < 10 ? 1 : 0,
    }) +
    " " +
    unit
  );
}
export function useMailCopy(
  on: boolean,
  open?: { id: string; folder: string },
  changed?: () => void,
) {
  const [state, set] = useState<CopyState | undefined>(() =>
    on ? memory.copy() : undefined,
  );
  // A change shows at once, so the next screen also starts from it.
  useEffect(() => {
    if (on && state) memory.saveCopy(state, memory.generation);
  }, [on, state]);
  const seen = useRef<{ place: string; stamp?: number }>({ place: "" });
  const repaint = useRef(changed);
  repaint.current = changed;
  const place = open ? open.id + "\n" + open.folder : "";
  const load = useCallback(async () => {
    try {
      const next = await request<CopyState>("copy", open ?? { op: undefined });
      if (next.available !== true) return;
      set(next);
      const before = seen.current;
      seen.current = { place, stamp: next.stamp };
      if (open && before.place === place && before.stamp !== next.stamp)
        repaint.current?.();
    } catch {
      /* The mail works without this information. */
    }
  }, [place]);
  const busy = Object.values(state?.accounts ?? {}).some(
    (a) => a.phase === "lists" || a.phase === "texts" || a.phase === "waiting",
  );
  useEffect(() => {
    if (!on) return;
    void load();
    const timer = window.setInterval(
      () => {
        if (!document.hidden) void load();
      },
      busy ? 1500 : 20000,
    );
    return () => clearInterval(timer);
  }, [on, busy, load]);
  return { state, set, load };
}
const counted = (n: number, tr: Tr) => n.toLocaleString(tr("en", "es"));

/** A short line under the list. It says whether the mail is on this computer. */
export function CopyLine({
  state,
  ids,
  tr,
  open,
}: {
  state?: CopyState;
  ids: string[];
  tr: Tr;
  open: () => void;
}) {
  if (!state?.available) return null;
  const list = ids.flatMap((id) => state.accounts[id] ?? []);
  if (!list.length || list.every((a) => a.phase === "session")) return null;
  const left = list.reduce((n, a) => n + a.waiting, 0),
    saved = list.reduce((n, a) => n + a.texts, 0);
  const failed = !navigator.onLine || list.some((a) => a.failed);
  // The folders come first. Until then the number of texts is unknown.
  const listing = list.some(
    (a) => a.phase === "lists" || (a.phase === "waiting" && !a.texts),
  );
  const going = state.on && !state.full && !failed && (listing || left > 0);
  const [Icon, text] = !state.on
    ? [HardDrive, tr("Not saved on this computer", "Sin guardar en tu PC")]
    : failed
      ? [CloudOff, tr("Offline · saved mail", "Sin conexión · correo guardado")]
      : going
        ? [
            HardDriveDownload,
            left
              ? tr("Saving · ", "Guardando · ") +
                counted(left, tr) +
                tr(" left", " por bajar")
              : tr("Saving your mail…", "Guardando tu correo…"),
          ]
        : [HardDrive, tr("Saved on this computer", "Guardado en tu PC")];
  return (
    <button
      className={"copyLine" + (going ? " going" : "")}
      title={tr("Saved mail", "Correo guardado")}
      onClick={open}
    >
      <Icon size={15} />
      <span>{text}</span>
      {going && left > 0 && (
        <progress
          aria-label={tr("Mail saved", "Correo guardado")}
          max={left + saved}
          value={saved}
        />
      )}
    </button>
  );
}
/** Reaching the limit never deletes anything. The person decides. */
export function CopyFull({
  state,
  tr,
  open,
  saved,
}: {
  state?: CopyState;
  tr: Tr;
  open: () => void;
  saved: (s: CopyState) => void;
}) {
  const [closed, close] = useState(false);
  if (!state?.full || closed) return null;
  const next = copySizes.find((n) => n > state.limit);
  return (
    <div className="copyFull" role="status">
      <HardDrive size={17} />
      <p>
        {state.full === "disk"
          ? tr(
              "This computer is almost out of space. New mail still arrives, but its text is not being saved.",
              "Tu PC casi no tiene espacio. El correo nuevo sigue llegando, pero su texto no se está guardando.",
            )
          : tr("Saved mail reached ", "El correo guardado llegó a ") +
            size(state.limit * 1e6, tr) +
            tr(
              ". Nothing was deleted, but new text is not being saved.",
              ". No se borró nada, pero el texto nuevo no se está guardando.",
            )}
      </p>
      {state.full === "limit" && next && (
        <button
          className="primary"
          onClick={async () =>
            saved(
              await request<CopyState>("copy", {
                op: "configure",
                limit: next,
              }),
            )
          }
        >
          {tr("Allow ", "Permitir ") + size(next * 1e6, tr)}
        </button>
      )}
      <button onClick={open}>{tr("Options", "Opciones")}</button>
      <button onClick={() => close(true)}>{tr("Not now", "Ahora no")}</button>
    </div>
  );
}
export function CopySettings({ tr }: { tr: Tr }) {
  const { state, set, load } = useMailCopy(true);
  const { color } = useMailboxColors();
  const [accounts, know] = useState<Status["accounts"]>(() => readers() ?? []);
  const [note, tell] = useState("");
  useEffect(() => {
    void request<Status>("status")
      .then((s) => know(s.accounts.filter((a) => a.kind !== "smtp")))
      .catch(() => {});
  }, []);
  async function send(
    body: { op: string } & Partial<Pick<CopyState, "on" | "limit" | "months">>,
    done = "",
  ) {
    tell("");
    // The switch answers at once. A failure brings back the real value.
    const { op, ...values } = body;
    if (op === "configure") set((s) => s && { ...s, ...values });
    try {
      set(await request<CopyState>("copy", body));
      tell(done);
    } catch {
      void load();
      tell(tr("Could not save this.", "No se pudo guardar el cambio."));
    }
  }
  const share = state
    ? Math.min(100, (state.used / (state.limit * 1e6)) * 100)
    : 0;
  return (
    <section className="glass copySettings">
      <header>
        <h2>{tr("Mail saved on this computer", "Correo guardado en tu PC")}</h2>
        <p>
          {tr(
            "Your mail opens instantly, even without internet. Attachments download only when you ask for them.",
            "Tus correos se abren al instante, también sin internet. Los adjuntos se descargan solo cuando los pides.",
          )}
        </p>
      </header>
      {!state ? (
        <p role="status" className="lateWait">
          {tr("Loading…", "Cargando…")}
        </p>
      ) : (
        <>
          <label className="settingRow">
            <span>
              <b>{tr("Save mail here", "Guardar el correo aquí")}</b>
              <small>
                {tr(
                  "Encrypted. New mail keeps adding up and nothing is removed on its own.",
                  "Va cifrado. Lo nuevo se va sumando y nada se borra solo.",
                )}
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={state.on}
              onChange={(e) =>
                void send({ op: "configure", on: e.target.checked })
              }
            />
          </label>
          <div className="spaceUsed">
            <div>
              <b>{size(state.used, tr)}</b>
              <span>
                {tr("of ", "de ")}
                {size(state.limit * 1e6, tr)}
              </span>
            </div>
            <div
              className={"spaceBar" + (state.full ? " full" : "")}
              role="meter"
              aria-label={tr("Space used", "Espacio usado")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share)}
            >
              <i style={{ width: share + "%" }} />
            </div>
            {state.full && (
              <p role="alert">
                {state.full === "disk"
                  ? tr(
                      "This computer is almost out of space.",
                      "Tu PC casi no tiene espacio libre.",
                    )
                  : tr(
                      "The limit was reached. Nothing was deleted. Raise it to keep saving.",
                      "Se llegó al límite. No se borró nada. Súbelo para seguir guardando.",
                    )}
              </p>
            )}
          </div>
          <label className="settingRow">
            <span>
              <b>{tr("Maximum space", "Espacio máximo")}</b>
              <small>
                {tr(
                  "When it is reached the app warns you.",
                  "Al llegar, la aplicación te avisa.",
                )}
              </small>
            </span>
            <select
              value={state.limit}
              onChange={(e) =>
                void send({ op: "configure", limit: Number(e.target.value) })
              }
            >
              {copySizes.map((n) => (
                <option key={n} value={n}>
                  {size(n * 1e6, tr)}
                </option>
              ))}
            </select>
          </label>
          <label className="settingRow">
            <span>
              <b>{tr("Download from", "Descargar desde")}</b>
              <small>
                {tr(
                  "From the beginning, everything opens at once. If you choose less, older mail is saved when you open it.",
                  "Con «El principio» todo se abre al instante. Si eliges menos, lo más antiguo se guarda al abrirlo.",
                )}
              </small>
            </span>
            <select
              value={state.months}
              onChange={(e) =>
                void send({ op: "configure", months: Number(e.target.value) })
              }
            >
              <option value={1}>{tr("1 month ago", "Hace 1 mes")}</option>
              <option value={3}>{tr("3 months ago", "Hace 3 meses")}</option>
              <option value={6}>{tr("6 months ago", "Hace 6 meses")}</option>
              <option value={12}>{tr("1 year ago", "Hace 1 año")}</option>
              <option value={0}>{tr("The beginning", "El principio")}</option>
            </select>
          </label>
          <ul className="copyAccounts">
            {accounts.map((a, i) => {
              const s = state.accounts[a.id];
              return (
                <li key={a.id}>
                  <MailboxMark id={a.id} color={color(a.id, i)} />
                  <span>
                    <b>{a.address}</b>
                    <small>
                      {!s
                        ? tr(
                            "This type of account cannot be saved yet.",
                            "Este tipo de cuenta todavía no se puede guardar.",
                          )
                        : s.phase === "off"
                          ? tr("Paused", "En pausa")
                          : s.phase === "session"
                            ? tr(
                                "Connected for this session only. Its mail is not saved.",
                                "Conectada solo durante esta sesión. Su correo no se guarda.",
                              )
                            : s.failed
                              ? tr(
                                  "No connection. Retrying in a moment.",
                                  "Sin conexión. Se reintenta en un momento.",
                                )
                              : s.waiting && !state.full
                                ? tr("Saving · ", "Guardando · ") +
                                  counted(s.waiting, tr) +
                                  tr(" left", " por bajar")
                                : counted(s.messages, tr) +
                                  tr(
                                    " messages in lists · ",
                                    " correos en listas · ",
                                  ) +
                                  counted(s.texts, tr) +
                                  tr(" ready to read", " listos para leer")}
                    </small>
                  </span>
                  {s && <span className="copySize">{size(s.bytes, tr)}</span>}
                </li>
              );
            })}
          </ul>
          <div className="copyActions">
            <button
              className="outline"
              disabled={!state.on}
              onClick={() => void send({ op: "now" }).then(load)}
            >
              <RefreshCw size={16} />
              {tr("Check now", "Comprobar ahora")}
            </button>
            <button
              className="outline danger"
              disabled={!state.used}
              onClick={() => {
                if (
                  confirm(
                    tr(
                      "Delete the copy on this computer? Your mail stays on its server" +
                        (state.on ? " and downloads again." : "."),
                      "¿Borrar la copia de este PC? Tu correo sigue en su servidor" +
                        (state.on ? " y se volverá a descargar." : "."),
                    ),
                  )
                )
                  void send(
                    { op: "clear" },
                    tr("Copy deleted.", "Copia borrada."),
                  );
              }}
            >
              <Trash2 size={16} />
              {tr("Delete this copy", "Borrar esta copia")}
            </button>
            <span role="status">{note}</span>
          </div>
        </>
      )}
    </section>
  );
}
