import type { ReactNode } from "react";
import { useState, useEffect, useRef } from "react";
import { request, type Account } from "./MailConnections";
import type { Contact } from "./contacts";
import type { Draft } from "./LiveComposer";
import type { Tr } from "./AiSession";
import { Paperclip, Clock, FilePen } from "lucide-react";
type Item = {
  state: string;
  subject: string;
  at: number;
  key: string;
  draftCleanupFailed?: boolean;
};
type Box = { contacts: string[]; items: Item[] };
const call = <T,>(id: string, op: string, composeId?: string, data?: object) =>
  request<T>("outgoing", { id, op, composeId, ...data });
export function risk(form: Draft, known: string[], tr: Tr) {
  if (
    !form.attachments?.length &&
    /\b(attach(?:ed|ment)?|adjunt[oa]s?|anexo)\b/i.test(form.text)
  )
    return tr("Did you forget an attachment?", "¿Falta adjuntar un archivo?");
  const addresses = [form.to, form.cc, form.bcc]
    .join(",")
    .split(",")
    .filter(Boolean);
  if (form.mode === "all" && addresses.length >= 5)
    return tr(
      "Reply to all these people?",
      "¿Responder a todas estas personas?",
    );
  if (form.mismatch)
    return tr(
      "The reply address differs from the sender. Continue?",
      "La dirección de respuesta es distinta del remitente. ¿Continuar?",
    );
  for (const address of addresses) {
    const domain = address.split("@")[1]?.toLowerCase();
    if (!domain) continue;
    for (const contact of known) {
      const old = contact.split("@")[1]?.toLowerCase();
      if (!old || old === domain) continue;
      if (
        Math.abs(old.length - domain.length) <= 1 &&
        [...domain].some(
          (_, i) =>
            old.slice(0, i) === domain.slice(0, i) &&
            (old.slice(i + 1) === domain.slice(i + 1) ||
              old.slice(i) === domain.slice(i + 1) ||
              old.slice(i + 1) === domain.slice(i)),
        )
      )
        return (
          tr("Check this domain", "Comprueba el dominio") +
          " " +
          domain +
          " / " +
          old
        );
    }
  }
  return "";
}
export function useOutbox(
  enabled: boolean,
  form: Draft,
  edit: (v: Draft) => void,
  key: string,
  tr: Tr,
  fail: (s: string) => void,
  close: (s?: string) => void,
  include: boolean,
  signature?: string,
  expectedSignatureRevision?: string,
) {
  const [contacts, list] = useState<string[]>([]),
    [when, set] = useState(form.later ?? ""),
    [at, queue] = useState(0),
    [seconds, count] = useState(0),
    [saved, status] = useState(false);
  const [book, showBook] = useState<Contact[]>([]);
  const input = useRef<HTMLInputElement>(null),
    freeze = useRef(false),
    pending = useRef(Promise.resolve());
  const id = form.id;
  const value = {
    ...form,
    composeId: key,
    later: when || undefined,
    includeSignature: !!(signature || expectedSignatureRevision) && include,
    expectedSignatureRevision: include ? expectedSignatureRevision : undefined,
    expectedSignature: include ? signature : undefined,
  };
  useEffect(() => {
    let live = true;
    list([]);
    showBook([]);
    if (enabled && id) {
      void call<Box>(id, "list")
        .then((v) => {
          if (live) list(v.contacts);
        })
        .catch(() => {});
      void request<Contact[]>("contacts", { id, op: "list" })
        .then((v) => {
          if (live) showBook(v);
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [id, enabled]);
  useEffect(() => {
    if (!enabled || !id || at || freeze.current) return;
    status(false);
    const timer = setTimeout(() => {
      pending.current = pending.current.then(async () => {
        if (freeze.current) return;
        try {
          await call(id, "save", key, { form: value });
          status(true);
        } catch {
          fail(
            tr(
              "Draft not saved. Check storage.",
              "No se guardó el borrador. Revisa el almacenamiento.",
            ),
          );
        }
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [enabled, id, form, at, include, signature, expectedSignatureRevision]);
  useEffect(() => {
    if (!at) return;
    let live = true;
    const timer = setInterval(async () => {
      if (!live) return;
      count(Math.max(0, Math.ceil((at - Date.now()) / 1000)));
      if (Date.now() < at) return;
      try {
        const b = await call<Box>(id, "list");
        const item = b.items.find((x) => x.key === key);
        if (!live || !item || item.state === "scheduled") return;
        if (item.state === "sent" || item.state === "copyFailed") {
          live = false;
          close(
            item.state === "sent"
              ? item.draftCleanupFailed
                ? tr("Sent. Check Drafts.", "Enviado, revisa Borradores.")
                : tr("Sent", "Enviado")
              : item.draftCleanupFailed
                ? tr(
                    "Sent. Check Sent and Drafts.",
                    "Enviado. Revisa Enviados y Borradores.",
                  )
                : tr(
                    "Sent. Check the Sent folder.",
                    "Enviado. Revisa la copia en Enviados.",
                  ),
          );
        } else if (item.state === "draft") {
          live = false;
          freeze.current = false;
          queue(0);
          fail(
            tr(
              "Could not connect to send. Your draft is saved so you can try again.",
              "No se pudo conectar para enviar. Tu borrador sigue guardado para intentarlo de nuevo.",
            ),
          );
        } else if (item.state === "verify") {
          live = false;
          fail(
            tr(
              "Check delivery in Sent before taking further action.",
              "Verifica la entrega en Enviados antes de continuar.",
            ),
          );
        }
      } catch {
        fail(tr("Check the outbox.", "Comprueba la bandeja de salida."));
      }
    }, 600);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [at]);
  async function send() {
    if (freeze.current) return;
    if (
      (!form.text.trim() && !form.lines?.some((l) => l.some((r) => r.image))) ||
      /\{\{[^}]*\}\}|\[(PENDIENTE|PENDING|MISSING)/i.test(
        form.text + form.subject,
      )
    ) {
      fail(
        tr(
          "Complete the message and all fields.",
          "Completa el mensaje y las variables pendientes.",
        ),
      );
      return;
    }
    const warning = risk(form, contacts, tr);
    if (
      warning &&
      !confirm(
        warning +
          "\n" +
          [form.to, form.cc, form.bcc].filter(Boolean).join(", "),
      )
    )
      return;
    const delay = Math.min(
      120,
      Math.max(1, Number(localStorage.undoSeconds) || 10),
    );
    const scheduled = when ? +new Date(when) : 0;
    if (when && (!scheduled || scheduled <= Date.now())) {
      fail(tr("Choose a future time.", "Elige una hora futura."));
      return;
    }
    freeze.current = true;
    await pending.current;
    try {
      const r = await call<{ at: number }>(id, "send", key, {
        form: value,
        delay,
        at: scheduled,
      });
      count(delay);
      queue(r.at);
      if (when)
        close(
          tr(
            "Scheduled. Keep the app open.",
            "Programado. Mantén la aplicación abierta.",
          ),
        );
    } catch {
      freeze.current = false;
      fail(
        tr(
          "Check addresses and files, then check the outbox before retrying.",
          "Revisa direcciones, archivos y bandeja de salida antes de reintentar.",
        ),
      );
    }
  }
  async function attach(files: FileList) {
    try {
      const all = [...(form.attachments ?? [])];
      if (
        files.length + all.length > 15 ||
        [...files].some((f) => f.size > 8 * 1024 * 1024) ||
        [...files].reduce((n, f) => n + f.size, 0) +
          all.reduce((n, f) => n + f.data.length * 0.75, 0) >
          12582912
      )
        throw Error();
      for (const f of files) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(f);
        });
        all.push({ name: f.name, data });
      }
      edit({ ...form, attachments: all });
    } catch {
      fail(
        tr(
          "Attach up to 15 files (8 MB each, 12 MB total).",
          "Adjunta hasta 15 archivos (8 MB cada uno, 12 MB en total).",
        ),
      );
    }
  }
  async function saveNow() {
    if (!enabled || !id || at) return false;
    freeze.current = true;
    await pending.current;
    try {
      await call(id, "save", key, { form: value });
      status(true);
      return true;
    } catch {
      freeze.current = false;
      fail(
        tr(
          "Draft not saved. Check storage.",
          "No se guardó el borrador. Revisa el almacenamiento.",
        ),
      );
      return false;
    }
  }
  return {
    at,
    send,
    attach,
    saveNow,
    value,
    /** It is on its way, so the outbox has the only copy that counts. */
    leaving: () => freeze.current,
    discard: async () => {
      if (enabled && id && !at) {
        freeze.current = true;
        await pending.current;
        await call(id, "discard", key).catch(() => {});
      }
    },
    fields: (
      <>
        <datalist id={"people" + key}>
          {book.map((c) => (
            <option
              key={c.address}
              value={c.address}
              label={c.name || c.company || c.address}
            />
          ))}
          {contacts
            .filter(
              (address) =>
                !book.some((c) => c.address === address.toLowerCase()),
            )
            .map((c) => (
              <option key={c}>{c}</option>
            ))}
        </datalist>
        {form.quote && (
          <details className="quote">
            <summary>{tr("Quoted message", "Mensaje citado")}</summary>
            <blockquote>{form.quote}</blockquote>
            <button
              type="button"
              onClick={() => edit({ ...form, quote: undefined })}
            >
              {tr("Remove quote", "Quitar cita")}
            </button>
          </details>
        )}
      </>
    ),
    tools: (more?: ReactNode) => (
      <div className="outFiles composeTools">
        <input
          hidden
          type="file"
          multiple
          ref={input}
          onChange={(e) => {
            if (e.target.files) void attach(e.target.files);
            e.target.value = "";
          }}
        />
        <button type="button" onClick={() => input.current?.click()}>
          <Paperclip size={15} />
          {tr("Attach", "Adjuntar")}
        </button>
        {form.attachments?.map((f, i) => (
          <button
            type="button"
            key={i}
            className="filePill"
            title={tr("Remove attachment", "Quitar adjunto") + " · " + f.name}
            onClick={() =>
              edit({
                ...form,
                attachments: form.attachments?.filter((_, j) => i !== j),
              })
            }
          >
            {f.name} ×
          </button>
        ))}
        <details>
          <summary>
            <Clock size={14} /> {when || tr("Send later", "Enviar después")}
          </summary>
          <input
            aria-label={tr("Schedule", "Programar")}
            type="datetime-local"
            value={when}
            onChange={(e) => set(e.target.value)}
          />
          <small>
            {tr("Keep the app open.", "Mantén la aplicación abierta.")}
          </small>
        </details>
        {more}
        <small role="status">
          {saved && tr("Draft saved", "Borrador guardado")}
        </small>
      </div>
    ),
    label: when ? tr("Schedule", "Programar") : tr("Send", "Enviar"),
    undo: (
      <div className="outFiles" role="status">
        {seconds
          ? tr("Sending in ", "Se enviará en ") + seconds + " s"
          : tr("Checking delivery…", "Verificando entrega…")}
        <button
          disabled={!seconds}
          onClick={async () => {
            try {
              await call(id, "undo", key);
              freeze.current = false;
              queue(0);
              fail("");
            } catch {
              fail(tr("Check Sent.", "Revisa Enviados."));
            }
          }}
        >
          {tr("Undo", "Deshacer")}
        </button>
        <button onClick={() => close()}>{tr("Close", "Cerrar")}</button>
      </div>
    ),
  };
}
export function DraftList({
  senders,
  tr,
  open,
}: {
  senders: Account[];
  tr: Tr;
  open: (draft: Draft) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, set] = useState<(Item & { id: string })[]>([]),
    [error, fail] = useState(false);
  async function refresh() {
    try {
      set(
        (
          await Promise.all(
            senders.map(async (a) =>
              (await call<Box>(a.id, "list")).items.map((i) => ({
                ...i,
                id: a.id,
              })),
            ),
          )
        ).flat(),
      );
      fail(false);
    } catch {
      fail(true);
    }
  }
  return (
    <>
      <button
        title={tr("Drafts and outbox", "Borradores y salida")}
        aria-label={tr("Drafts and outbox", "Borradores y salida")}
        onClick={() => {
          ref.current?.showModal();
          void refresh();
        }}
      >
        <FilePen size={17} />
      </button>
      <dialog ref={ref} className="commandList">
        <button onClick={() => ref.current?.close()}>
          {tr("Close", "Cerrar")} ×
        </button>
        <h3>{tr("Drafts and outbox", "Borradores y salida")}</h3>
        {error && (
          <p>
            {tr(
              "Refresh and check delivery.",
              "Actualiza y verifica la entrega.",
            )}
          </p>
        )}
        {!items.length && tr("No pending drafts", "Sin borradores pendientes")}
        {items.map((i) => (
          <button
            key={i.key}
            disabled={!["draft", "scheduled", "verify"].includes(i.state)}
            onClick={async () => {
              try {
                const form = await call<Draft>(
                  i.id,
                  i.state === "scheduled" ? "undo" : "get",
                  i.key,
                );
                ref.current?.close();
                open(
                  i.state === "verify"
                    ? { ...form, readOnly: true }
                    : { ...form, stored: true },
                );
              } catch {
                fail(true);
                void refresh();
              }
            }}
          >
            {i.subject || tr("No subject", "Sin asunto")} ·{" "}
            {i.state === "scheduled"
              ? tr("Cancel", "Cancelar") + " " + new Date(i.at).toLocaleString()
              : i.state === "sent"
                ? i.draftCleanupFailed
                  ? tr("Sent · check Drafts", "Enviado · revisa Borradores")
                  : tr("Sent", "Enviado")
                : i.state === "draft"
                  ? tr("Edit", "Editar")
                  : tr("View (verify delivery)", "Ver (verificar entrega)")}
          </button>
        ))}
      </dialog>
    </>
  );
}
/** Unfinished messages kept on this computer, listed inside the Drafts folder. */
export function LocalDrafts({
  senders,
  tr,
  open,
}: {
  senders: Account[];
  tr: Tr;
  open: (draft: Draft) => void;
}) {
  const [items, set] = useState<(Item & { id: string })[]>([]);
  const ids = senders.map((a) => a.id).join();
  useEffect(() => {
    let live = true;
    async function load() {
      const lists = await Promise.all(
        ids
          .split(",")
          .filter(Boolean)
          .map((id) =>
            call<Box>(id, "list")
              .then((b) => b.items.map((i) => ({ ...i, id })))
              .catch(() => []),
          ),
      );
      if (live) set(lists.flat().filter((i) => i.state === "draft"));
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [ids]);
  if (!items.length) return null;
  return (
    <div className="localDrafts">
      <strong>{tr("On this computer", "En este equipo")}</strong>
      {items.map((i) => (
        <div key={i.id + i.key}>
          <button
            onClick={() =>
              void call<Draft>(i.id, "get", i.key)
                .then(open)
                .catch(() => set((v) => v.filter((x) => x !== i)))
            }
          >
            <FilePen size={15} />
            {i.subject || tr("No subject", "Sin asunto")}
          </button>
          <button
            aria-label={tr("Discard draft ", "Descartar borrador ") + i.subject}
            onClick={() => {
              if (confirm(tr("Discard this draft?", "¿Descartar borrador?")))
                void call(i.id, "discard", i.key)
                  .then(() => set((v) => v.filter((x) => x !== i)))
                  .catch(() => {});
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
