import { useState } from "react";
import {
  ArrowDown,
  Plus,
  Workflow,
  Pause,
  Play,
  SquarePen,
  Trash2,
  Plug,
  CheckCircle2,
  Lock,
} from "lucide-react";
import type { Local } from "./provider";
import { parseRule, matches, type Rule } from "./rules";
import type { Mail } from "./core";
import { IconButton } from "./ui";

type Props = {
  data: Local;
  t: (s: string) => string;
  tr: (a: string, b: string) => string;
  store: (data: Local) => boolean;
  run: (r: Rule, rows: Mail[]) => void;
};
export function Studio({ data, t, tr, store, run }: Props) {
  const accounts = data.accounts.filter(
    (a) => a.id !== "all" && (data.active === "all" || a.id === data.active),
  );
  const rules = data.rules.filter((r) =>
    accounts.some((a) => a.id === r.account),
  );
  const blank = (): Rule => ({
    id: crypto.randomUUID(),
    label:
      accounts[0].id === "personal"
        ? "news"
        : accounts[0].id === "sales"
          ? "finance"
          : "work",
    account: accounts[0].id,
    sender: "",
    action: "archive",
    enabled: true,
  });
  const [draft, edit] = useState(blank),
    [remove, pending] = useState("");
  const [phrase, write] = useState(""),
    [invalid, flag] = useState(false);
  const rows = matches(draft, data.box.mail);
  const action = (id: string) => t(id === "read" ? id : id + "Action");
  function save(r: Rule) {
    return store({
      ...data,
      rules: [r, ...data.rules.filter((other) => r.id !== other.id)],
    });
  }
  return (
    <div className="history studio">
      <h1>{t("studio")}</h1>
      <p>
        {tr(
          "Local rules run on demand. Every change needs your approval.",
          "Reglas locales bajo demanda. Cada cambio requiere tu aprobación.",
        )}
      </p>
      <div className="studioGrid">
        <section className="glass card">
          <div className="line">
            <h2>
              <Workflow />
              {data.rules.some((r) => r.id === draft.id)
                ? tr("Edit rule", "Editar regla")
                : tr("New rule", "Nueva regla")}
            </h2>
            <IconButton
              label={tr("New rule", "Nueva regla")}
              onClick={() => edit(blank())}
            >
              <Plus />
            </IconButton>
          </div>
          <form
            className="rulePrompt"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseRule(phrase, draft.account);
              flag(!parsed);
              if (parsed) {
                edit(parsed);
                write("");
              }
            }}
          >
            <input
              aria-label={tr("Describe a rule", "Describe una regla")}
              value={phrase}
              onChange={(e) => {
                write(e.target.value);
                flag(false);
              }}
              placeholder={tr("Star follow-ups", "Destacar seguimientos")}
            />
            <button disabled={!phrase.trim()}>{tr("Build", "Crear")}</button>
          </form>
          {invalid && (
            <p role="alert">
              {tr(
                "Try “Archive newsletters” or “Star follow-ups”.",
                "Prueba “Archivar boletines” o “Destacar seguimientos”.",
              )}
            </p>
          )}
          <label>
            {t("inbox")}
            <select
              value={draft.account}
              onChange={(e) => edit({ ...draft, account: e.target.value })}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.address}
                </option>
              ))}
            </select>
          </label>
          <ArrowDown />
          <label>
            {tr("Label", "Etiqueta")}
            <select
              value={draft.label}
              onChange={(e) => edit({ ...draft, label: e.target.value })}
            >
              {["", "news", "work", "finance", "follow"].map((k) => (
                <option value={k} key={k}>
                  {t(k || "all")}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("Sender contains", "Remitente contiene")}
            <input
              maxLength={70}
              placeholder={tr("Optional", "Opcional")}
              value={draft.sender}
              onChange={(e) => edit({ ...draft, sender: e.target.value })}
            />
          </label>
          <ArrowDown />
          <label>
            {tr("Action", "Acción")}
            <select
              value={draft.action}
              onChange={(e) =>
                edit({ ...draft, action: e.target.value as Rule["action"] })
              }
            >
              {["archive", "star", "read"].map((k) => (
                <option key={k} value={k}>
                  {action(k)}
                </option>
              ))}
            </select>
          </label>
          <div className="actions">
            <button
              onClick={() => {
                if (save(draft)) edit(blank());
              }}
            >
              {tr("Save rule", "Guardar regla")}
            </button>
            <button
              className="primary"
              disabled={!rows.length || !draft.enabled}
              onClick={() => run(draft, rows)}
            >
              {t("preview")} ({rows.length})
            </button>
          </div>
        </section>
        <section className="glass card">
          <h2>{tr("Saved rules", "Reglas guardadas")}</h2>
          {!rules.length && (
            <p>
              {tr(
                "Save a rule to reuse these filters.",
                "Guarda una regla para volver a usar estos filtros.",
              )}
            </p>
          )}
          {rules.map((r) => (
            <div className="entry" key={r.id}>
              <b>
                {t(r.label || "all")} {r.sender} → {action(r.action)}
              </b>
              <p>{accounts.find((a) => a.id === r.account)?.address}</p>
              <div className="actions">
                <IconButton
                  label={tr("Edit", "Editar")}
                  onClick={() => edit(r)}
                >
                  <SquarePen />
                </IconButton>
                <IconButton
                  label={
                    r.enabled ? tr("Pause", "Pausar") : tr("Resume", "Reanudar")
                  }
                  onClick={() => {
                    save({ ...r, enabled: !r.enabled });
                    if (r.id === draft.id)
                      edit({ ...draft, enabled: !r.enabled });
                  }}
                >
                  {r.enabled ? <Pause /> : <Play />}
                </IconButton>
                <IconButton
                  label={tr("Remove", "Eliminar")}
                  onClick={() => pending(r.id)}
                >
                  <Trash2 />
                </IconButton>
                <button
                  className="link"
                  disabled={!r.enabled || !matches(r, data.box.mail).length}
                  onClick={() => run(r, matches(r, data.box.mail))}
                >
                  {r.enabled
                    ? t("preview") +
                      " (" +
                      matches(r, data.box.mail).length +
                      ")"
                    : tr("Paused", "Pausada")}
                </button>
              </div>
              {remove === r.id && (
                <div className="actions">
                  <button onClick={() => pending("")}>{t("cancel")}</button>
                  <button
                    onClick={() => {
                      store({
                        ...data,
                        rules: data.rules.filter((x) => x.id !== r.id),
                      });
                      pending("");
                      if (draft.id === r.id) edit(blank());
                    }}
                  >
                    {tr("Confirm removal", "Confirmar eliminación")}
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

export function Connections({
  tr,
  t,
  accounts,
}: {
  tr: Props["tr"];
  t: Props["t"];
  accounts: () => void;
}) {
  const [query, search] = useState("");
  const contacts = [
    ["Maya Chen", "Atlas Studio"],
    ["Oliver Reed", "Nova"],
    ["Clara Stone", "Studio North"],
  ];
  return (
    <div className="history studio">
      <h1>{t("connections")}</h1>
      <p>{t("localOnly")}</p>
      <div className="studioGrid">
        <section className="glass card">
          <h2>
            <Plug />
            iClare 360 · {t("demo")}
          </h2>
          <input
            aria-label={tr("Find a contact", "Buscar contacto")}
            placeholder={tr("Find a contact", "Buscar contacto")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {contacts
            .filter((row) =>
              row.join(" ").toLowerCase().includes(query.trim().toLowerCase()),
            )
            .map(([name, org]) => (
              <div key={name} className="row">
                <span className="grow">
                  <b>{name}</b>
                  <span>{org}</span>
                </span>
              </div>
            ))}
          {!contacts.some((row) =>
            row.join(" ").toLowerCase().includes(query.trim().toLowerCase()),
          ) && <p>{tr("No matching contacts", "Sin resultados")}</p>}
        </section>
        <section className="glass card">
          <h2>{t("accounts")}</h2>
          <button className="link" onClick={accounts}>
            <CheckCircle2 />
            {tr("Manage demo accounts", "Administrar cuentas de prueba")}
          </button>
          {["Gmail", "Microsoft 365", "IMAP / SMTP", "MCP"].map((s) => (
            <div key={s} className="row">
              <Lock />
              {s} <time>{tr("Disconnected", "Sin conexión")}</time>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
