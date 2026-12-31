// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { X, Minus, Sparkles, Settings } from "lucide-react";
import type { Account, Header } from "./MailConnections";
import type { Tr } from "./AiSession";
import { MailChat } from "./MailChat";
import { Studio } from "./Flows";
import type { AiPart } from "./AiCenter";
import "./desk.css";
type Props = {
  seed?: string;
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
  /** Opens the AI settings, the only place where they are changed. */
  settings: (part?: AiPart) => void;
};
export function AgentDesk(
  props: Props & { minimize: () => void; minimized: boolean },
) {
  const { tr: t, close, accounts } = props;
  const [id, pick] = useState(props.initial || accounts[0].id);
  const [mode, view] = useState<"chat" | "agents">("chat");
  // Text handed from one side to the other. The key starts it only once.
  const [handed, hand] = useState<{ text: string; n: number } | undefined>(
    props.seed ? { text: props.seed, n: 1 } : undefined,
  );
  const pass = (to: "chat" | "agents", text: string) => {
    hand((h) => ({ text, n: (h?.n ?? 0) + 1 }));
    view(to);
  };
  return (
    <aside
      id="claraDock"
      className="mailAgent desk"
      aria-label="Clara"
      hidden={props.minimized}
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
      <div>
        <div className="agentHeading">
          <Sparkles />
          <h2>Clara</h2>
          <button
            aria-label={t("AI settings", "Ajustes de IA")}
            title={t("AI settings", "Ajustes de IA")}
            onClick={() => props.settings()}
          >
            <Settings />
          </button>
          <button
            aria-label={t("Minimize Clara", "Minimizar Clara")}
            title={t("Minimize Clara", "Minimizar Clara")}
            onClick={props.minimize}
          >
            <Minus />
          </button>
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
            key={handed?.n ?? 0}
            tr={t}
            rows={props.rows.filter((r) => r.a.id === id)}
            open={props.open}
            mailbox={accounts.find((a) => a.id === id)!}
            changed={props.changed}
            filters={props.filters}
            initial={handed?.text}
            automate={(text) => pass("agents", text)}
            settings={props.settings}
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
                key={id + (handed?.n ?? "")}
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
