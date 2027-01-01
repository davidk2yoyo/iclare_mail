// SPDX-License-Identifier: Apache-2.0
// Mail an assistant left finished. It leaves only when the person presses Send,
// and what leaves is exactly the text on this card.
import { useEffect, useRef, useState } from "react";
import { PenLine, Send, X } from "lucide-react";
import type { Tr } from "./AiSession";
import { openDraft } from "./DraftWindow";
import { LiveComposer, type Draft } from "./LiveComposer";
import { risk } from "./LiveOutbox";
import { request, type Account, type Status } from "./MailConnections";
import "./ready-mail.css";
type Ready = {
  id: string;
  key: string;
  by: string;
  at: number;
  subject: string;
};
type Card = Ready & { form: Draft; known: string[]; sender?: Account };
type Flight = {
  id: string;
  key: string;
  at: number;
  state: string;
  cleanupFailed?: boolean;
};
const call = <T,>(op: string, data: object = {}) =>
  request<T>("outgoing", { op, ...data });
/** Clara has just left one: do not wait for the next look. */
export const lookNow = () => window.dispatchEvent(new Event("iclare-ready"));
const shell = (window as Window & { __iclareWindows?: boolean })
  .__iclareWindows;
const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
export function ReadyMail({ tr: t }: { tr: Tr }) {
  const [card, show] = useState<Card>();
  const [total, count] = useState(0);
  const [flight, fly] = useState<Flight>();
  const [now, tick] = useState(Date.now);
  const [steady, settle] = useState(false);
  const [busy, lock] = useState(false);
  const [problem, fail] = useState("");
  const [editing, edit] = useState<{ form: Draft; accounts: Account[] }>();
  const current = useRef<Card>(undefined);
  const flying = useRef<Flight>(undefined);
  current.current = card;
  flying.current = flight;
  const said = useRef("");
  async function senders() {
    const { accounts } = await request<Status>("status");
    return accounts
      .filter((a) => a.kind === "smtp")
      .map((a) => ({
        ...a,
        aiInbox: accounts.find(
          (x) => x.kind !== "smtp" && x.address === a.address,
        )?.id,
      }));
  }
  useEffect(() => {
    let live = true,
      looking = false;
    async function look() {
      if (looking || flying.current) return;
      looking = true;
      try {
        const { items } = await call<{ items: Ready[] }>("waiting");
        if (!live || flying.current) return;
        count(items.length);
        const next = items[0];
        const old = current.current;
        if (!next) {
          if (old) show(undefined);
          return;
        }
        if (old?.key === next.key && old.at === next.at) return;
        const [form, box, all] = await Promise.all([
          call<Draft>("get", { id: next.id, composeId: next.key }),
          call<{ contacts: string[] }>("list", { id: next.id }),
          senders(),
        ]);
        if (!live || flying.current) return;
        fail("");
        settle(false);
        show({
          ...next,
          form,
          known: box.contacts,
          sender: all.find((a) => a.id === next.id),
        });
        const mark = next.key + next.at;
        if (said.current !== mark && !document.hasFocus()) {
          if (shell !== undefined) location.assign("/?frame=attention");
          if (
            localStorage.alerts === "yes" &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted"
          )
            new Notification("iClare Mail", {
              body: t(
                "A message is ready for you to send",
                "Tienes un correo listo para enviar",
              ),
            });
        }
        said.current = mark;
      } catch {
        // The next look tries again.
      } finally {
        looking = false;
      }
    }
    void look();
    const timer = setInterval(() => void look(), 2000);
    const soon = () => void look();
    window.addEventListener("iclare-ready", soon);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("iclare-ready", soon);
    };
  }, []);
  // A card that has just changed cannot be sent by a click already on its way.
  useEffect(() => {
    if (!card || steady) return;
    const timer = setTimeout(() => settle(true), 900);
    return () => clearTimeout(timer);
  }, [card, steady]);
  useEffect(() => {
    if (!flight || flight.state !== "scheduled") return;
    const timer = setInterval(async () => {
      tick(Date.now());
      if (Date.now() < flight.at) return;
      try {
        const box = await call<{
          items: { key: string; state: string; draftCleanupFailed?: boolean }[];
        }>("list", { id: flight.id });
        const item = box.items.find((i) => i.key === flight.key);
        const state = item?.state;
        if (flying.current?.key === flight.key && state !== "scheduled")
          fly({
            ...flight,
            state: state ?? "verify",
            cleanupFailed: item?.draftCleanupFailed,
          });
      } catch {
        // The next second tries again.
      }
    }, 500);
    return () => clearInterval(timer);
  }, [flight]);
  useEffect(() => {
    if (flight?.state !== "sent") return;
    const timer = setTimeout(() => fly(undefined), 4000);
    return () => clearTimeout(timer);
  }, [flight]);
  async function run(job: () => Promise<void>) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await job();
    } catch {
      fail(
        t(
          "It could not be done. Open it with Edit and check the addresses.",
          "No se pudo hacer. Ábrelo con Editar y revisa las direcciones.",
        ),
      );
    } finally {
      lock(false);
    }
  }
  const signature = card?.sender?.signature;
  const send = (c: Card) =>
    run(async () => {
      const { at } = await call<{ at: number }>("send", {
        id: c.id,
        composeId: c.key,
        card: true,
        at: 0,
        delay: Math.min(
          120,
          Math.max(1, Number(localStorage.undoSeconds) || 10),
        ),
        form: {
          ...c.form,
          composeId: c.key,
          includeSignature: !!signature,
          expectedSignature: signature || undefined,
        },
      });
      tick(Date.now());
      fly({ id: c.id, key: c.key, at, state: "scheduled" });
      show(undefined);
    });
  const change = (c: Card) =>
    run(async () => {
      const accounts = await senders();
      await call("later", { id: c.id, composeId: c.key });
      show(undefined);
      const form = { ...c.form, stored: true };
      const here = () => edit({ form, accounts });
      if (!openDraft({ initial: form, accounts }, here, () => {})) here();
    });
  if (editing)
    return (
      <LiveComposer
        native
        local
        initial={editing.form}
        accounts={editing.accounts}
        tr={t}
        close={() => edit(undefined)}
      />
    );
  if (flight) {
    const left = Math.max(0, Math.ceil((flight.at - now) / 1000));
    const done = ["sent", "copyFailed"].includes(flight.state);
    return (
      <div className="readyMail small" role="status">
        <b>
          {done
            ? flight.cleanupFailed
              ? t("Sent. Check Drafts.", "Enviado, revisa Borradores.")
              : t("Sent", "Enviado")
            : flight.state === "draft"
              ? t(
                  "Could not connect to send. Saved in Drafts.",
                  "No se pudo conectar para enviar. Se guardó en Borradores.",
                )
              : flight.state === "verify"
                ? t(
                    "Check the Sent folder to confirm it left.",
                    "Revisa la carpeta Enviados para confirmar que salió.",
                  )
                : left
                  ? t("Sending in ", "Se enviará en ") + left + " s"
                  : t("Sending…", "Enviando…")}
        </b>
        {flight.state === "scheduled" ? (
          <button
            disabled={!left || busy}
            onClick={() =>
              void run(async () => {
                await call("undo", { id: flight.id, composeId: flight.key });
                flying.current = undefined;
                fly(undefined);
                lookNow();
              })
            }
          >
            {t("Undo", "Deshacer")}
          </button>
        ) : flight.state === "draft" ? (
          <>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const [kept, accounts] = await Promise.all([
                    call<Draft>("get", {
                      id: flight.id,
                      composeId: flight.key,
                    }),
                    senders(),
                  ]);
                  fly(undefined);
                  const form = { ...kept, stored: true };
                  const here = () => edit({ form, accounts });
                  if (!openDraft({ initial: form, accounts }, here, () => {}))
                    here();
                })
              }
            >
              {t("Edit", "Editar")}
            </button>
            <button onClick={() => fly(undefined)}>
              {t("Close", "Cerrar")}
            </button>
          </>
        ) : (
          <button onClick={() => fly(undefined)}>{t("Close", "Cerrar")}</button>
        )}
      </div>
    );
  }
  if (!card) return null;
  const { form } = card;
  const known = new Set(card.known.map((x) => x.toLowerCase()));
  const people = [
    [t("To", "Para"), list(form.to)],
    ["Cc", list(form.cc)],
  ] as const;
  const warning = risk(form, card.known, t);
  return (
    <section
      className="readyMail"
      aria-label={t("Message ready to send", "Correo listo para enviar")}
    >
      <header>
        <b>
          {card.by} {t("prepared this message", "preparó este correo")}
        </b>
        {total > 1 && (
          <small>
            {t("1 of ", "1 de ")}
            {total}
          </small>
        )}
        <button
          aria-label={t("Not now, keep in Drafts", "Ahora no, a Borradores")}
          title={t("Not now, keep in Drafts", "Ahora no, a Borradores")}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await call("later", { id: card.id, composeId: card.key });
              show(undefined);
              lookNow();
            })
          }
        >
          <X size={16} />
        </button>
      </header>
      <dl>
        <dt>{t("From", "De")}</dt>
        <dd>{card.sender?.address ?? form.account}</dd>
        {people.map(
          ([label, all]) =>
            !!all.length && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {all.map((x) => (
                    <span key={x}>
                      {x}
                      {!form.inReplyTo && !known.has(x.toLowerCase()) && (
                        <em>{t("first time", "primera vez")}</em>
                      )}
                    </span>
                  ))}
                </dd>
              </div>
            ),
        )}
        <dt>{t("Subject", "Asunto")}</dt>
        <dd>
          <strong>{form.subject}</strong>
        </dd>
      </dl>
      <div className="readyText" tabIndex={0} dir="auto">
        {form.text}
        {signature && <p>{signature}</p>}
      </div>
      {form.quote && (
        <small>
          {t(
            "The original message goes below, as a quote.",
            "Debajo va citado el mensaje original.",
          )}
        </small>
      )}
      {(problem || warning) && <p role="alert">{problem || warning}</p>}
      <footer>
        <button
          className="primary"
          disabled={busy || !steady}
          onClick={() => void send(card)}
        >
          <Send size={16} />
          {t("Send", "Enviar")}
        </button>
        <button disabled={busy} onClick={() => void change(card)}>
          <PenLine size={16} />
          {t("Edit", "Editar")}
        </button>
      </footer>
    </section>
  );
}
