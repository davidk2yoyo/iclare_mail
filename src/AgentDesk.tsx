// SPDX-License-Identifier: Apache-2.0
import type { LetterStart } from "./Letters";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronsLeft,
  ChevronsRight,
  Minus,
  PanelRight,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import type { Account, Header } from "./MailConnections";
import type { Tr } from "./AiSession";
import { MailChat, type Opened } from "./MailChat";
import { Studio } from "./Flows";
import type { AiPart } from "./AiCenter";
import { DockEdge, useDockWidth } from "./DockEdge";
import "./desk.css";
type Props = {
  tr: Tr;
  accounts: Account[];
  rows: (Header & { a: Account; epoch: string })[];
  initial: string;
  close: () => void;
  open: (
    id: string,
    msg: string,
    epoch: string,
    text?: string,
    place?: { folder: string; subject: string },
  ) => void;
  changed: () => void;
  filters?: (id: string, rule?: string) => void;
  /** The message on screen, and the rest of its conversation. */
  current?: Opened;
  letters?: (start: LetterStart) => void;
  /** Opens the AI settings, the only place where they are changed. */
  settings: (part?: AiPart) => void;
};
type Handed = { text: string; fresh?: boolean };
export function AgentDesk(
  props: Props & {
    minimize: () => void;
    minimized: boolean;
    /** Text from another part of the app. A new number is a new request. */
    launch?: { text: string; n: number; fresh?: boolean };
    /** In the Command Center it takes all the space instead of one side. */
    spread?: boolean;
    /** Moves the same conversation beside the mail. */
    aside?: () => void;
  },
) {
  const { tr: t, close, accounts, launch, spread } = props;
  const dock = useDockWidth();
  const [id, pick] = useState(props.initial || accounts[0].id);
  const [mode, view] = useState<"chat" | "agents">("chat");
  // Text handed from one side to the other. The key starts it only once.
  const [handed, hand] = useState<Handed | undefined>(
    launch?.text ? { ...launch } : undefined,
  );
  const served = useRef(launch?.n);
  useEffect(() => {
    if (!launch || launch.n === served.current) return;
    served.current = launch.n;
    if (!launch.text) return;
    hand({ ...launch });
    view("chat");
  }, [launch?.n]);
  const pass = (to: "chat" | "agents", text: string) => {
    hand({ text });
    view(to);
  };
  return (
    <aside
      id="claraDock"
      className={"mailAgent desk" + (spread ? " spread" : "")}
      aria-label="Clara"
      hidden={props.minimized}
      style={
        dock.width && !spread
          ? ({ "--dock": dock.width + "px" } as React.CSSProperties)
          : undefined
      }
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.defaultPrevented &&
          !document.querySelector("dialog:modal")
        ) {
          e.preventDefault();
          props.minimize();
        }
      }}
    >
      {!spread && <DockEdge t={t} width={dock.width} change={dock.change} />}
      <div>
        <div className="agentHeading">
          {spread && (
            <button
              className="backCentre"
              aria-label={t("Back to Command Center", "Volver al Centro")}
              title={t("Back to Command Center", "Volver al Centro")}
              onClick={props.minimize}
            >
              <ArrowLeft />
            </button>
          )}
          <Sparkles />
          <h2>Clara</h2>
          {spread && (
            <button
              aria-label={t("Place beside my mail", "Poner junto al correo")}
              title={t("Place beside my mail", "Poner junto al correo")}
              onClick={props.aside}
            >
              <PanelRight />
            </button>
          )}
          <button
            aria-label={t("AI settings", "Ajustes de IA")}
            title={t("AI settings", "Ajustes de IA")}
            onClick={() => props.settings()}
          >
            <Settings />
          </button>
          {!spread && (
            <button
              className="dockWide"
              aria-label={
                dock.wide
                  ? t("Narrower", "Más estrecha")
                  : t("Wider", "Más ancha")
              }
              title={
                dock.wide
                  ? t("Narrower", "Más estrecha")
                  : t("Wider", "Más ancha")
              }
              onClick={() => dock.change(dock.wide ? undefined : 620)}
            >
              {dock.wide ? <ChevronsRight /> : <ChevronsLeft />}
            </button>
          )}
          {!spread && (
            <button
              aria-label={t("Minimize Clara", "Minimizar Clara")}
              title={t("Minimize Clara", "Minimizar Clara")}
              onClick={props.minimize}
            >
              <Minus />
            </button>
          )}
          <button
            aria-label={t("Close", "Cerrar")}
            title={t("Close Clara", "Cerrar Clara")}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="agentTabs" role="group">
          {(["chat", "agents"] as const).map((v) => (
            <button
              key={v}
              aria-pressed={mode === v}
              onClick={() => {
                hand(undefined);
                view(v);
              }}
            >
              {v === "chat"
                ? t("Chat", "Conversar")
                : t("Automations", "Automatizaciones")}
            </button>
          ))}
        </div>
        {mode === "chat" ? (
          <MailChat
            tr={t}
            rows={props.rows.filter((r) => r.a.id === id)}
            open={props.open}
            mailbox={accounts.find((a) => a.id === id)!}
            changed={props.changed}
            filters={props.filters}
            current={props.current}
            handed={handed}
            automate={(text) => pass("agents", text)}
            settings={props.settings}
            letters={props.letters}
            visible={!props.minimized}
          />
        ) : (
          <>
            <label className="agentAccount">
              {t("Account", "Cuenta")}
              <select
                value={id}
                onChange={(e) => {
                  hand(undefined);
                  pick(e.target.value);
                }}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.address}
                  </option>
                ))}
              </select>
            </label>
            {accounts.find((a) => a.id === id)?.kind === "imap" && (
              <Studio
                key={id + (handed?.text ?? "")}
                {...props}
                id={id}
                wish={handed?.text}
                chat={(text) => pass("chat", text)}
              />
            )}
          </>
        )}
      </div>
    </aside>
  );
}
