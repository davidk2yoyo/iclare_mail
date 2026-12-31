// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { BookUser, Download, Plus, Search, Star } from "lucide-react";
import { request, type Account, type Status } from "./MailConnections";
import { last } from "./memory";
import type { Tr } from "./AiSession";
import {
  blankContact,
  readContacts,
  writeContacts,
  type Contact,
} from "./contacts";

/** Every mailbox once, and the senders that have no mailbox here. */
function owners(status?: Status) {
  const accounts = status?.accounts ?? [];
  const readers = accounts.filter((a) => a.kind !== "smtp"),
    smtp = accounts.filter((a) => a.kind === "smtp");
  const senders = smtp.filter(
    (a) =>
      !readers.some((r) => r.address.toLowerCase() === a.address.toLowerCase()),
  );
  return { list: [...readers, ...senders], smtp };
}
const chosen = (list: Account[]) =>
  (list.find((a) => a.id === localStorage.getItem("mail.active")) ?? list[0])
    ?.id ?? "";
export function Contacts({ tr }: { tr: Tr }) {
  const [known] = useState(() => owners(last<Status>("status")));
  const [accounts, set] = useState(known.list);
  const [id, pick] = useState(() => chosen(known.list));
  const [smtp, save] = useState(known.smtp);
  useEffect(() => {
    let live = true;
    void request<Status>("status")
      .then((status) => {
        if (!live) return;
        const { list, smtp } = owners(status);
        set(list);
        save(smtp);
        pick((id) => (list.some((a) => a.id === id) ? id : chosen(list)));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const account = accounts.find((a) => a.id === id);
  const paired =
    account &&
    smtp.filter(
      (a) => a.address.toLowerCase() === account.address.toLowerCase(),
    );
  return (
    <section className="contactsPage">
      <div className="replyTitle">
        <h2>
          <BookUser size={21} /> {tr("Contacts", "Contactos")}
        </h2>
        {accounts.length > 0 && (
          <select
            aria-label={tr("Account", "Cuenta")}
            value={id}
            onChange={(e) => pick(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.address}
              </option>
            ))}
          </select>
        )}
      </div>
      {account ? (
        <Book
          key={id}
          account={account}
          sender={
            account.kind === "smtp"
              ? id
              : paired?.length === 1
                ? paired[0].id
                : undefined
          }
          tr={tr}
        />
      ) : (
        <p>
          {tr(
            "Add an account to manage contacts.",
            "Añade una cuenta para gestionar sus contactos.",
          )}
        </p>
      )}
    </section>
  );
}

function Book({
  account,
  sender,
  tr: t,
}: {
  account: Account;
  sender?: string;
  tr: Tr;
}) {
  const [all, set] = useState<Contact[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [query, search] = useState("");
  const [draft, edit] = useState<Contact>();
  const [previous, original] = useState("");
  const [problem, warn] = useState("");
  const [busy, wait] = useState(true);
  const [incoming, offer] = useState<Contact[]>();
  const [remove, confirmRemove] = useState(false);
  const api = (op: string, fields = {}) =>
    request<Contact[]>("contacts", { id: account.id, op, ...fields });
  const failure = () =>
    warn(
      t(
        "Check the email address and try again.",
        "Comprueba la dirección de correo e inténtalo de nuevo.",
      ),
    );
  useEffect(() => {
    let live = true;
    void api("list")
      .then((next) => {
        if (live) set(next);
      })
      .catch(() => {
        if (live) failure();
      })
      .finally(() => {
        if (live) wait(false);
      });
    if (sender)
      void request<{ contacts: string[] }>("outgoing", {
        id: sender,
        op: "list",
      })
        .then((v) => {
          if (live) setRecent(v.contacts);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  function select(card?: Contact, existing = false) {
    edit(card);
    original(existing ? card!.address : "");
    confirmRemove(false);
    warn("");
  }
  async function change(op: string, fields: object) {
    wait(true);
    warn("");
    try {
      set(await api(op, fields));
      select();
      offer(undefined);
    } catch {
      failure();
    } finally {
      wait(false);
    }
  }
  const shown = all
    .filter((card) =>
      [card.address, card.name, card.company, card.group]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        (a.name || a.address).localeCompare(b.name || b.address),
    );
  const fields = {
    name: t("Name", "Nombre"),
    address: t("Email", "Correo"),
    company: t("Company", "Empresa"),
    phone: t("Phone", "Teléfono"),
    group: t("Group", "Grupo"),
  } as const;
  function exportCards() {
    const url = URL.createObjectURL(
      new Blob([writeContacts(all)], { type: "text/vcard;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "iClare-contactos.vcf";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return (
    <>
      {!account.remember && (
        <p>
          {t(
            "This account and its contacts are available for this session.",
            "La cuenta y sus contactos están disponibles durante esta sesión.",
          )}
        </p>
      )}
      <div className="contactTools">
        <label>
          <Search size={15} />
          <input
            type="search"
            placeholder={t("Find a contact", "Buscar contacto")}
            aria-label={t("Find a contact", "Buscar contacto")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button
          className="primary"
          disabled={busy}
          onClick={() => select(blankContact())}
        >
          <Plus size={16} /> {t("New contact", "Nuevo contacto")}
        </button>
        <button disabled={!all.length || busy} onClick={exportCards}>
          <Download size={16} /> {t("Export vCard", "Exportar vCard")}
        </button>
        <label>
          {t("Import vCard", "Importar vCard")}
          <input
            type="file"
            accept=".vcf,.vcard"
            disabled={busy}
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!file) return;
              warn("");
              offer(undefined);
              try {
                if (file.size > 160000) throw Error();
                const cards = readContacts(await file.text());
                if (!cards.length || cards.length > 500) throw Error();
                offer(cards);
              } catch {
                warn(
                  t(
                    "Choose a vCard file with up to 500 contacts.",
                    "Elige un archivo vCard con hasta 500 contactos.",
                  ),
                );
              }
            }}
          />
        </label>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {incoming && (
        <div className="contactImport">
          <strong>
            {incoming.length} {t("contacts found", "contactos encontrados")}
          </strong>
          <p>
            {t(
              "Existing addresses will keep their current details.",
              "Los contactos existentes conservan sus datos.",
            )}
          </p>
          <button
            disabled={busy}
            className="primary"
            onClick={() => void change("import", { contacts: incoming })}
          >
            {t("Import", "Importar")}
          </button>
          <button disabled={busy} onClick={() => offer(undefined)}>
            {t("Cancel", "Cancelar")}
          </button>
        </div>
      )}
      <div className="contactGrid">
        <div className="contactList">
          {!shown.length && (
            <p>
              {query
                ? t("No matches", "Sin coincidencias")
                : t("Your address book is empty.", "Tu libreta está vacía.")}
            </p>
          )}
          {shown.map((card) => (
            <button
              key={card.address}
              aria-pressed={previous === card.address}
              onClick={() => select(card, true)}
            >
              <span>
                <b>{card.name || card.address}</b>
                <small>
                  {card.address}
                  {card.group ? " · " + card.group : ""}
                </small>
              </span>
              {card.favorite && <Star size={15} fill="currentColor" />}
            </button>
          ))}
          {!query &&
            recent.some(
              (address) =>
                !all.some(
                  (contact) => contact.address === address.toLowerCase(),
                ),
            ) && (
              <details>
                <summary>
                  {t("Recent recipients", "Destinatarios recientes")}
                </summary>
                {recent
                  .filter(
                    (address) =>
                      !all.some(
                        (contact) => contact.address === address.toLowerCase(),
                      ),
                  )
                  .slice(0, 20)
                  .map((address) => (
                    <button
                      key={address}
                      onClick={() => select(blankContact(address))}
                    >
                      <Plus size={15} /> {address}
                    </button>
                  ))}
              </details>
            )}
        </div>
        {draft && (
          <form
            className="contactForm"
            onSubmit={(e) => {
              e.preventDefault();
              void change("save", { contact: draft, previous });
            }}
          >
            {Object.entries(fields).map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  type={
                    field === "address"
                      ? "email"
                      : field === "phone"
                        ? "tel"
                        : "text"
                  }
                  required={field === "address"}
                  maxLength={field === "address" ? 254 : 120}
                  value={draft[field as keyof typeof fields]}
                  disabled={busy}
                  onChange={(e) => edit({ ...draft, [field]: e.target.value })}
                />
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={draft.favorite}
                onChange={(e) => edit({ ...draft, favorite: e.target.checked })}
              />{" "}
              {t("Favorite", "Favorito")}
            </label>
            <div className="contactTools">
              <button className="primary" disabled={busy}>
                {t("Save contact", "Guardar contacto")}
              </button>
              <button type="button" disabled={busy} onClick={() => select()}>
                {t("Cancel", "Cancelar")}
              </button>
              {previous && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmRemove(true)}
                >
                  {t("Remove", "Eliminar")}
                </button>
              )}
            </div>
            {remove && (
              <div
                role="group"
                aria-label={t("Remove contact", "Eliminar contacto")}
              >
                <p>{previous}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void change("remove", { address: previous })}
                >
                  {t("Confirm removal", "Confirmar eliminación")}
                </button>
                <button type="button" onClick={() => confirmRemove(false)}>
                  {t("Cancel", "Cancelar")}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </>
  );
}
