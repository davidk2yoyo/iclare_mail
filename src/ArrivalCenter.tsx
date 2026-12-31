// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, Mail } from "lucide-react";
import { Panel } from "./FolderPicker";
import { request } from "./MailConnections";
import { quiet } from "./mail-tools";
import type { Tr } from "./AiSession";

export type Arrival = {
  key: string;
  id: string;
  message: string;
  epoch: string;
  at: number;
  account: string;
  subject: string;
};
export function ArrivalCenter({
  tr,
  privateList,
  open,
}: {
  tr: Tr;
  privateList: boolean;
  open: (item: Arrival) => void;
}) {
  const [slot, anchor] = useState<HTMLElement | null>(null);
  const [items, set] = useState<Arrival[]>([]);
  const [unseen, count] = useState(0);
  const [visible, show] = useState(false);
  const checked = useRef<Set<string> | undefined>(undefined);
  const current = useRef({ tr, privateList, open, visible });
  current.current = { tr, privateList, open, visible };
  useEffect(() => {
    const find = () =>
      anchor(
        document.getElementById("mailNotifications") ??
          document.getElementById("settingsNotifications"),
      );
    find();
    const changes = new MutationObserver(find);
    changes.observe(document.body, { childList: true, subtree: true });
    return () => changes.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    let busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      try {
        const next = await request<Arrival[]>("arrivals");
        if (!live || !Array.isArray(next)) return;
        const added = checked.current
          ? next.filter((event) => !checked.current!.has(event.key))
          : [];
        checked.current = new Set(next.map((event) => event.key));
        set(next);
        if (!added.length) return;
        if (!current.current.visible)
          count((previous) => previous + added.length);
        const hour = new Date().getHours();
        if (
          localStorage.alerts !== "yes" ||
          quiet(
            hour,
            Number(localStorage.quietFrom ?? 22),
            Number(localStorage.quietTo ?? 7),
          ) ||
          typeof Notification === "undefined" ||
          Notification.permission !== "granted"
        )
          return;
        const { tr: t, privateList: hide } = current.current;
        const latest = added[0];
        const notice = new Notification(
          t("New mail · iClare Mail", "Correo nuevo · iClare Mail"),
          {
            body:
              added.length > 1
                ? added.length + t(" new messages", " correos nuevos")
                : !hide &&
                    localStorage.previewAlerts === "yes" &&
                    latest.subject
                  ? latest.subject
                  : t("Check your inbox", "Revisa tu bandeja"),
            tag: "iclare-arrivals",
          },
        );
        notice.onclick = () => {
          if ((window as Window & { __iclareFrame?: boolean }).__iclareFrame)
            location.assign("/?frame=show");
          else window.focus();
          current.current.open(latest);
          notice.close();
        };
      } catch {
        // The notification center remains available while permissions or the service recover.
      } finally {
        busy = false;
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 10000);
    return () => {
      live = false;
      clearInterval(interval);
    };
  }, []);
  return slot
    ? createPortal(
        <>
          <button
            className="arrivalBell"
            aria-label={tr("Mail notifications", "Avisos de correo")}
            onClick={() => {
              count(0);
              show(true);
            }}
          >
            <Bell size={17} />
            {!!unseen && <sup>{Math.min(unseen, 99)}</sup>}
          </button>
          {visible && (
            <Panel
              title={tr("New mail", "Correo nuevo")}
              cls="arrivalCenter"
              close={() => show(false)}
            >
              <p>
                {tr(
                  "Arrivals detected during this session.",
                  "Correos detectados durante esta sesión.",
                )}
              </p>
              {!items.length && (
                <p>{tr("No new messages yet.", "Todavía no hay avisos.")}</p>
              )}
              {items.map((item) => (
                <button
                  className="arrivalItem"
                  key={item.key}
                  onClick={() => {
                    show(false);
                    open(item);
                  }}
                >
                  <Mail size={17} />
                  <span>
                    <b>
                      {privateList
                        ? tr("New message", "Correo nuevo")
                        : item.subject || tr("No subject", "Sin asunto")}
                    </b>
                    <small>
                      {item.account} ·{" "}
                      {new Date(item.at).toLocaleTimeString(tr("en", "es"), {
                        timeStyle: "short",
                      })}
                    </small>
                  </span>
                </button>
              ))}
            </Panel>
          )}
        </>,
        slot,
      )
    : null;
}
