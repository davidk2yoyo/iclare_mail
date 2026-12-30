// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { request } from "./MailConnections";
import type { Tr } from "./AiSession";
import { scopedTool } from "./MailChat";
type ActionRow = {
  key: string;
  by: string;
  at: number;
  subject: string;
  status: string;
  undo: boolean;
  filter: boolean;
};
/** What Clara and the filters did, with a way back. */
export function ActionHistory({
  id,
  t,
  changed,
}: {
  id: string;
  t: Tr;
  changed: () => void;
}) {
  const [items, set] = useState<ActionRow[]>([]);
  const [error, show] = useState(false),
    [busy, wait] = useState(false),
    [revision, reload] = useState(0);
  useEffect(() => {
    let live = true;
    const labels: Record<string, string> = {
      star: t("Star", "Destacar"),
      unstar: t("Unstar", "Quitar estrella"),
      move: t("Move", "Mover"),
      read: t("Read", "Leído"),
      unread: t("Unread", "Sin leer"),
      filter: t("Filter", "Filtro"),
    };
    Promise.all([
      scopedTool(id)<{
        actions: {
          action: string;
          by: string;
          at: string;
          did: string;
          subjects?: string[];
          folder?: string;
          count: number;
          status: string;
          can_undo: boolean;
        }[];
      }>("recent_actions", {}),
      request<{
        events: {
          at: number;
          status: string;
          key: string;
          subject?: string;
          message: string;
          folder?: string;
        }[];
      }>("filters", { op: "history", id }),
    ])
      .then(([tools, filters]) => {
        if (live)
          set(
            [
              ...tools.actions.map((a) => ({
                key: a.action,
                by: a.by + " · " + (labels[a.did] ?? a.did) + " × " + a.count,
                at: Date.parse(a.at),
                subject: [a.subjects?.join(", "), a.folder]
                  .filter(Boolean)
                  .join(" → "),
                status: a.status,
                undo: a.can_undo,
                filter: false,
              })),
              ...filters.events.map((e) => ({
                key: e.key,
                by: labels.filter,
                at: e.at,
                subject: [e.subject || e.message, e.folder]
                  .filter(Boolean)
                  .join(" → "),
                status: e.status,
                undo: e.status === "done",
                filter: true,
              })),
            ].sort((a, b) => b.at - a.at),
          );
      })
      .catch(() => {
        if (live) show(true);
      });
    return () => {
      live = false;
    };
  }, [id, revision]);
  async function undo(row: ActionRow) {
    wait(true);
    show(false);
    try {
      if (row.filter)
        await request("filters", { id, op: "undo", key: row.key });
      else await scopedTool(id)("undo_action", { action: row.key });
      changed();
      reload((r) => r + 1);
    } catch {
      show(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="deskCard">
      <div className="deskLine">
        <b>
          {t("Clara and filters", "Clara y filtros")} · {items.length}
        </b>
        <button
          disabled={busy}
          onClick={() => {
            show(false);
            reload((r) => r + 1);
          }}
        >
          {t("Refresh", "Actualizar")}
        </button>
      </div>
      {error && (
        <small role="alert">
          {t(
            "Check the mailbox and refresh.",
            "Comprueba la cuenta y actualiza.",
          )}
        </small>
      )}
      {items.map((r) => (
        <div className="historyChange" key={r.key}>
          <span>
            <b>{r.by}</b> · {new Date(r.at).toLocaleString(t("en", "es"))}
            <br />
            {r.subject}
          </span>
          {r.undo ? (
            <button disabled={busy} onClick={() => void undo(r)}>
              {t("Undo", "Deshacer")}
            </button>
          ) : (
            <small>
              {r.status === "undone"
                ? t("Undone", "Deshecho")
                : r.status === "done"
                  ? t("Done", "Hecho")
                  : t("Check server", "Verifica en el servidor")}
            </small>
          )}
        </div>
      ))}
    </div>
  );
}
