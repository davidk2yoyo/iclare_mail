import { AgentDesk } from "./AgentDesk";
import { readMailbox, reason } from "./mail-read";
import { Attention } from "./Attention";
import { ReplyIdeas } from "./ReplyIdeas";
import { DraftList } from "./LiveOutbox";
import {
  FolderRail,
  FilterForm,
  MailTools,
  Commands,
  useFolders,
} from "./MailFolders";
import { humanDate, thread } from "./mail-tools";
import { Reminder, useMailAlerts } from "./MailAlerts";

import {
  ReplyAll,
  Reply,
  Forward,
  FileText,
  PanelsTopLeft,
} from "lucide-react";
import { MailLayout, type MailNode } from "./MailLayout";
import { MailboxColor, useMailboxColors } from "./MailboxColor";
import { inboxAgent } from "./inbox-agent";
import { Automations } from "./Automations";
import { MailAgent } from "./MailAgent";
import { ReadingAssistant } from "./WritingAssistant";
import { useState, useEffect, useRef } from "react";
import type { Tr } from "./AiSession";
import { SymbolIcon as Icon } from "./Icons";
import { Avatar } from "./ui";
import { request, type Account, type Header } from "./MailConnections";
import { openDraft } from "./DraftWindow";
import { LiveComposer, type Draft } from "./LiveComposer";
import type { sample } from "./live-sample";
import "./live.css";
type WindowData = {
  hasMore?: boolean;
  at: number;
  epoch: string;
  rows: Header[];
};
type Inbox = { accounts: Account[]; windows: Record<string, WindowData> };
type Row = Header & { a: Account; epoch: string };
type Content = {
  imageKey?: string;
  trusted?: boolean;
  tree?: MailNode[];
  blocked?: boolean;
  reply: string;
  to?: string[];
  cc?: string[];
  fromAddress?: string;
  messageId?: string;
  runs: { text: string; bold?: boolean }[];
  files: { name: string; id: string; size: number }[];
};
const key = (m: Row) => JSON.stringify([m.a.id, m.epoch, m.id]);

export function LiveMail({
  privateList,
  startAgent,
  local,
  tr,
  setup,
  addAccount = setup,
  examples,
  restore = false,
}: {
  examples?: typeof sample;
  restore?: boolean;
  privateList: boolean;
  startAgent: boolean;
  local: boolean;
  tr: Tr;
  setup: () => void;
  addAccount?: () => void;
}) {
  const [attachment, extract] = useState("");
  const [page, browse] = useState<Omit<WindowData, "at"> & { id: string }>();
  const [paging, fetching] = useState(false);
  const [source, original] = useState<string>();
  const [plain, plainView] = useState(false);
  const [now, clock] = useState(Date.now),
    [saved, set] = useState<Inbox>(),
    [scope, filter] = useState(""),
    [query, search] = useState(""),
    [active, pick] = useState(""),
    [body, show] = useState<Content>(),
    [issue, warn] = useState(""),
    [message, note] = useState(""),
    [loading, wait] = useState(false),
    [syncing, spin] = useState(false),
    [auto, enable] = useState<string[]>([]),
    [draft, write] = useState<Draft>();
  const { color: swatch, change, temporary } = useMailboxColors();
  const [flows, manage] = useState<{ id: string; subject: string }>();
  const [desk, workspace] = useState(false),
    [pendingReply, reviewReply] = useState<{ key: string; text: string }>();
  const [assistant, agent] = useState(startAgent);
  const demos = useRef(new Map<string, ReturnType<typeof inboxAgent>>());
  const demo = (id: string) => {
    if (!demos.current.has(id)) demos.current.set(id, inboxAgent());
    return demos.current.get(id)!;
  };
  const [sequence, advance] = useState(0);
  const lock = useRef(false),
    generation = useRef(0);
  const preview = !local && examples ? examples(tr, now, sequence) : undefined;
  useEffect(() => {
    if (preview)
      for (const [id, window] of Object.entries(preview.windows)) {
        if (demos.current.has(id)) demo(id).onSync(window);
      }
  }, [sequence]);
  const box = local ? saved : preview;
  const accounts = box?.accounts.filter((a) => a.kind !== "smtp") ?? [];
  const senders = box?.accounts.filter((a) => a.kind === "smtp") ?? [];
  const rows: Row[] = accounts
    .flatMap((a) => {
      const w = box?.windows[a.id];
      return w ? w.rows.map((m) => ({ ...m, a, epoch: w.epoch })) : [];
    })
    .sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
  const account = accounts.find((a) => a.id === scope);
  const single = account ?? (accounts.length === 1 ? accounts[0] : undefined);
  const folders = useFolders(
    restore && single?.kind === "imap" ? single : undefined,
    tr,
    () => {
      clear();
      browse(undefined);
      search("");
    },
    note,
    async () => set(await request<Inbox>("inbox")),
  );
  const [later, schedule] = useState(false);
  const alerts = useMailAlerts(
    restore ? auto : [],
    rows,
    tr,
    note,
    async (id) => refresh([id], false, true),
  );
  const recent: WindowData | undefined = single && box?.windows[single.id];
  const previous =
    folders.page ??
    (page && single?.id === page.id && recent?.epoch === page.epoch
      ? page
      : undefined);
  const current = previous ?? recent;
  const list =
    previous && single
      ? previous.rows.map((m) => ({ ...m, a: single, epoch: previous.epoch }))
      : rows;
  const visible = list.filter(
    (m) =>
      !alerts.hidden(m.a.id, m.epoch, m.id) &&
      (!scope || scope === m.a.id) &&
      [m.subject, m.from, m.a.address]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const selected = visible.find((m) => key(m) === active);
  const color = (a: Account) => swatch(a.id, accounts.indexOf(a));
  const date = (n: number | null, long = false) =>
    humanDate(n, tr("en-US", "es-ES"), long);
  function clear() {
    schedule(false);
    generation.current++;
    pick("");
    show(undefined);
    warn("");
    note("");
    wait(false);
  }
  async function older() {
    if (folders.page)
      return folders.visit(folders.folder, folders.page.filters, true);
    const before = current?.rows.at(-1)?.id;
    if (!single || !current || !before || paging) return;
    const id = single.id;
    clear();
    const seq = generation.current;
    fetching(true);
    try {
      const data = await readMailbox<Omit<WindowData, "at">>(
        "older",
        { id, epoch: current.epoch, before },
        () => generation.current === seq,
      );
      if (seq !== generation.current) return;
      if (!data.rows.length)
        note(tr("No earlier messages.", "No hay mensajes anteriores."));
      else {
        browse({ ...data, id });
        search("");
      }
    } catch (e) {
      if (seq === generation.current) note(reason(e, tr));
    } finally {
      fetching(false);
    }
  }
  async function refresh(ids: string[] = [], opening = false, quiet = false) {
    if (lock.current) return;
    if (!local) {
      clock(Date.now());
      advance((n) => n + 1);
      note(tr("Demo refreshed", "Demo actualizada"));
      return;
    }
    lock.current = true;
    spin(true);
    const errors: string[] = [];
    let sources = saved?.accounts;
    try {
      if (opening && restore) {
        const initial = await request<Inbox>("inbox");
        set(initial);
        sources = initial.accounts;
        ids = initial.accounts
          .filter(
            (a) =>
              a.kind !== "smtp" &&
              (!initial.windows[a.id] ||
                Date.now() - initial.windows[a.id].at >= 120000),
          )
          .map((a) => a.id);
        enable(
          initial.accounts
            .filter(
              (a) =>
                a.kind === "imap" &&
                localStorage.getItem("manualSync:" + a.id) !== "1",
            )
            .map((a) => a.id),
        );
        if (!ids.length) return;
      }
      for (const id of ids) {
        try {
          await readMailbox("sync", { id });
        } catch (e) {
          const name = sources?.find((a) => a.id === id)?.address;
          errors.push((name ? name + " · " : "") + reason(e, tr));
          if (e instanceof Error && ["expired", "auth"].includes(e.message))
            enable((prev) => prev.filter((x) => x !== id));
        }
      }
      const updated = await request<Inbox>("inbox");
      set(updated);
      if (ids.length && (!quiet || errors.length))
        note(errors.length ? errors.join(" ") : tr("Up to date", "Al día"));
    } catch (e) {
      note(reason(e, tr));
    } finally {
      lock.current = false;
      spin(false);
    }
  }
  useEffect(() => {
    if (local) void refresh([], true);
    return () => {
      generation.current++;
    };
  }, [local]);
  const lastCheck = useRef(Date.now());
  useEffect(() => {
    if (!local) return;
    function tick() {
      if (document.hidden || lock.current) return;
      const due = Date.now() - lastCheck.current >= 120000;
      if (due) lastCheck.current = Date.now();
      void refresh(due ? auto : [], false, true);
    }
    const timer = window.setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [auto, local, saved]);
  useEffect(() => {
    if (active && !selected) clear();
    if (scope && !account) filter("");
  }, [!!selected, !!account, scope, active]);
  async function load(row: Row, part?: string) {
    const pop = row.a.kind === "pop";
    if (
      pop &&
      !confirm(
        tr(
          "POP3 retrieves the entire message with attachments (up to 8 MiB) for each request. Continue?",
          "POP3 descarga el mensaje completo con adjuntos (hasta 8 MiB) en cada solicitud. ¿Continuar?",
        ),
      )
    )
      return;
    const seq = ++generation.current;
    if (!part) {
      extract("");
      pick(key(row));
      show(undefined);
    }
    warn("");
    note("");
    wait(true);
    try {
      const args = {
        id: row.a.id,
        message: row.id,
        epoch: row.epoch,
        part,
        retrieve: pop,
      };
      if (!part) {
        const data = folders.page
          ? await request<Content>("folder", {
              ...args,
              view: folders.page.view,
              folder: folders.folder,
              kind: "body",
            })
          : local
            ? await readMailbox<Content>(
                "open",
                args,
                () => seq === generation.current,
              )
            : preview?.rows.find((r) => r.id === row.id);
        if (seq === generation.current) {
          show(data);
          if (
            row.unread &&
            folders.id === row.a.id &&
            localStorage.autoRead !== "off" &&
            (!page || folders.page)
          )
            void folders.edit([row.id], row.epoch, "read", undefined, true);
        }
      } else {
        const file = folders.page
          ? await request<{ name: string; data: string }>("folder", {
              ...args,
              view: folders.page.view,
              folder: folders.folder,
              kind: "body",
            })
          : local
            ? await request<{ name: string; data: string }>("file", args)
            : undefined;
        if (seq !== generation.current) return;
        const blob = file
          ? new Blob(
              [Uint8Array.from(atob(file.data), (x) => x.charCodeAt(0))],
              { type: "application/octet-stream" },
            )
          : new Blob([body!.runs.at(-1)!.text]);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file?.name ?? body!.files[0].name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch (e) {
      if (seq === generation.current) warn(reason(e, tr));
    } finally {
      if (seq === generation.current) wait(false);
    }
  }
  const excluded = new Set(
    [
      body?.reply,
      ...accounts.map((a) => a.address),
      ...senders.map((a) => a.address),
    ].map((a) => a?.toLowerCase()),
  );
  const copies = [...(body?.to ?? []), ...(body?.cc ?? [])].filter(
    (address) => {
      const key = address.toLowerCase();
      if (excluded.has(key)) return false;
      excluded.add(key);
      return true;
    },
  );
  function compose(
    mode?: "reply" | "forward" | "all",
    suggested = "",
    profile?: string,
  ) {
    if (!senders.length) {
      note(
        tr(
          "Enable SMTP in account setup to send mail.",
          "Habilita SMTP en Ajustes → Cuentas para enviar correo.",
        ),
      );
      return;
    }
    const origin = mode ? selected?.a : account;
    const sender =
      senders.find((s) => s.address === origin?.address) ??
      (!origin && senders.length === 1 ? senders[0] : undefined);
    const context =
      (mode === "reply" || mode === "all") && body && selected
        ? (
            selected.subject +
            "\n" +
            body.runs.map((r) => r.text).join("")
          ).slice(0, 4001)
        : undefined;
    const initial: Draft = {
      inbox: origin?.id ?? single?.id,
      account: origin?.address ?? single?.address,
      contact: selected?.from,
      profile,
      mode,
      ...(context
        ? {
            quote: context,
            refs: selected?.refs,
            mismatch: !!body?.fromAddress && body.reply !== body.fromAddress,
          }
        : {}),
      id: sender?.id ?? "",
      to: mode === "reply" || mode === "all" ? (body?.reply ?? "") : "",
      inReplyTo:
        mode === "reply" || mode === "all" ? body?.messageId : undefined,
      cc: mode === "all" ? copies.join(", ") : "",
      bcc: "",
      subject: mode
        ? (
            (mode === "forward"
              ? "Fwd: "
              : /^re:/i.test(selected!.subject)
                ? ""
                : "Re: ") + selected!.subject
          ).slice(0, 300)
        : "",
      text:
        mode === "forward"
          ? "\n\n— " +
            selected!.from +
            " —\n" +
            body!.runs.map((x) => x.text).join("")
          : suggested,
    };
    if (
      restore &&
      (!mode || mode === "forward") &&
      openDraft(
        {
          initial,
          source: context,
          accounts: senders.map(({ id, kind, address, host, signature }) => ({
            id,
            kind,
            address,
            host,
            signature,
          })),
        },
        () =>
          note(
            tr(
              "Could not open a separate window. Try again.",
              "No se pudo abrir la ventana. Vuelve a intentarlo.",
            ),
          ),
        note,
      )
    )
      return;
    original(context);
    write(initial);
  }
  useEffect(() => {
    if (pendingReply && pendingReply.key === active && body) {
      reviewReply(undefined);
      compose("reply", pendingReply.text);
    }
  }, [body, active, pendingReply]);
  const inline = !!(
    restore &&
    draft?.mode &&
    draft.mode !== "forward" &&
    selected &&
    body &&
    draft.inReplyTo === body.messageId
  );
  const composer = draft && (
    <LiveComposer
      key={draft.composeId || "draft"}
      native={restore}
      source={source}
      initial={draft}
      local={local}
      accounts={senders}
      tr={tr}
      popout={
        inline
          ? (v) => {
              if (
                openDraft(
                  { initial: v, accounts: senders, source },
                  () => {
                    write(v);
                  },
                  note,
                )
              )
                write(undefined);
            }
          : undefined
      }
      close={(s) => {
        original(undefined);
        write(undefined);
        if (s) note(s);
      }}
    />
  );
  const all = tr("All accounts", "Todas las cuentas");
  const targets = (account ? [account] : accounts).map((a) => a.id);
  const last = Math.max(0, ...targets.map((id) => box?.windows[id]?.at || 0));
  return (
    <div className={"liveMail" + (selected ? " liveReading" : "")}>
      <div className="liveBar">
        <div className="liveScope">
          <button
            aria-pressed={!scope}
            onClick={() => {
              folders.home();
              filter("");
              browse(undefined);
              clear();
            }}
          >
            <Icon name="inbox" />
            {all}
            <b>{rows.length}</b>
          </button>
          {accounts.map((a) => (
            <button
              key={a.id}
              title={a.host || a.kind}
              aria-pressed={scope === a.id}
              onClick={() => {
                folders.home();
                filter(a.id);
                browse(undefined);
                clear();
              }}
            >
              <i style={{ background: color(a) }} />
              {a.address}
            </button>
          ))}
        </div>
        <div className="liveTools">
          {restore && !!senders.length && (
            <DraftList
              senders={senders}
              tr={tr}
              open={(v) => {
                if (
                  !openDraft(
                    { initial: v, accounts: senders },
                    () =>
                      note(
                        tr("Reopen the draft", "Vuelve a abrir el borrador"),
                      ),
                    note,
                  )
                )
                  write(v);
              }}
            />
          )}
          {restore && <Commands tr={tr} compose={() => compose()} />}
          <small>
            <Icon name={local ? "device-desktop" : "eye"} />
            {local
              ? tr("Local", "Local")
              : tr("Fictional data", "Datos ficticios")}
          </small>
          {local && !restore && !!accounts.length && (
            <button
              className="flowLaunch"
              aria-label={tr("Automations", "Automatizaciones")}
              title={tr("Automations", "Automatizaciones")}
              onClick={() =>
                manage({ id: scope || selected?.a.id || "", subject: "" })
              }
            >
              <Icon name="automation" />
              <span>{tr("Automations", "Automatizaciones")}</span>
            </button>
          )}
          <button
            className="agentLaunch"
            disabled={!accounts.length}
            onClick={() => (restore ? workspace(true) : agent(true))}
          >
            <Icon name="sparkles" />
            {tr("Inbox agent", "Agente de correo")}
          </button>
          <button
            aria-label={tr("Sync mail", "Sincronizar correo")}
            title={tr("Sync mail", "Sincronizar correo")}
            disabled={syncing || !targets.length}
            onClick={() => {
              if (folders.page) {
                void folders.visit(folders.folder, folders.page.filters);
                return;
              }
              if (previous) {
                browse(undefined);
                clear();
              }
              void refresh(targets);
            }}
          >
            <Icon name="refresh" />
          </button>
          <button className="primary" id="liveWrite" onClick={() => compose()}>
            <Icon name="file-pencil" />
            {tr("Compose", "Redactar")}
          </button>
        </div>
      </div>
      {message && (
        <div className="liveNotice" role="status">
          {message}
          {folders.undo && (
            <button onClick={() => void folders.reverse()}>
              {tr("Undo", "Deshacer")}
            </button>
          )}
          <button onClick={() => note("")} aria-label={tr("Dismiss", "Cerrar")}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {!accounts.length ? (
        <div className="liveEmpty glass">
          <img width="74" src="/brand/inbox.svg" alt="" />
          <h2>
            {syncing
              ? tr("Checking sessions…", "Buscando sesiones…")
              : tr("Bring your inboxes together", "Reúne tus bandejas")}
          </h2>
          <p>
            {tr(
              "Connect an account to see your recent messages. Content loads when you open a message.",
              "Conecta una cuenta para ver los mensajes recientes. El contenido se carga al abrir cada mensaje.",
            )}
          </p>
          <button className="primary" onClick={addAccount}>
            <Icon name="circle-plus" />
            {tr("Add account", "Añadir cuenta")}
          </button>
        </div>
      ) : (
        <div className={"livePanes glass" + (folders.id ? " withRail" : "")}>
          {folders.id && <FolderRail state={folders} tr={tr} />}
          <div className="liveIndex">
            <label className="liveFind">
              <Icon name="search" />
              <input
                type="search"
                placeholder={tr(
                  "Search sender or subject",
                  "Buscar remitente o asunto",
                )}
                aria-label={tr("Search mail", "Buscar correo")}
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  clear();
                }}
              />
            </label>
            {folders.id && <FilterForm state={folders} tr={tr} />}
            {folders.checked.length > 0 && visible[0] && (
              <MailTools
                state={folders}
                row={
                  visible.find((r) => folders.checked.includes(r.id)) ??
                  visible[0]
                }
                tr={tr}
                snooze={() => {}}
              />
            )}
            {account && (
              <div className="livePrefs">
                <MailboxColor
                  tr={tr}
                  address={account.address}
                  value={color(account)}
                  onChange={(hex) => change(account.id, hex)}
                />
                {temporary && (
                  <small role="status">
                    {tr(
                      "Color could not be saved on this device.",
                      "No se pudo guardar el color en el equipo.",
                    )}
                  </small>
                )}
                {local && (
                  <label>
                    <input
                      type="checkbox"
                      checked={auto.includes(scope)}
                      onChange={(e) => {
                        if (restore && account.kind === "imap") {
                          if (e.target.checked)
                            localStorage.removeItem("manualSync:" + scope);
                          else localStorage.setItem("manualSync:" + scope, "1");
                        }
                        enable(
                          e.target.checked
                            ? [...auto, scope]
                            : auto.filter((x) => x !== scope),
                        );
                      }}
                    />
                    {tr(
                      "Sync every 2 min while visible",
                      "Cada 2 min en esta vista",
                    )}
                  </label>
                )}
              </div>
            )}
            <div className="liveRows" key={previous?.rows[0]?.id ?? "recent"}>
              {previous && (
                <button
                  className="historyPage"
                  onClick={() => {
                    clear();
                    folders.home();
                    browse(undefined);
                    search("");
                  }}
                >
                  {tr("Back to latest", "Volver a los más recientes")}
                </button>
              )}
              {visible.map((r) => (
                <div className="messageLine" key={key(r)}>
                  {folders.id && (
                    <input
                      aria-label={tr("Select ", "Seleccionar ") + r.from}
                      type="checkbox"
                      checked={folders.checked.includes(r.id)}
                      onChange={(e) =>
                        folders.check(
                          e.target.checked
                            ? [...folders.checked, r.id]
                            : folders.checked.filter((x) => x !== r.id),
                        )
                      }
                    />
                  )}
                  <button
                    className="liveRow"
                    style={{ borderInlineStartColor: color(r.a) }}
                    key={key(r)}
                    aria-pressed={key(r) === active}
                    onClick={() => load(r)}
                  >
                    <Avatar name={r.from || "?"} />
                    <span>
                      <b>{r.from || "—"}</b>
                      <span>
                        {privateList
                          ? tr("Subject hidden", "Asunto oculto")
                          : r.subject || tr("No subject", "Sin asunto")}
                      </span>
                      <small>
                        <i style={{ background: color(r.a) }} />
                        {r.a.address}
                        {r.flagged && " ★"}
                        {r.follow && " · " + tr("Follow-up", "Seguimiento")}
                        {!privateList &&
                          r.automationLabels?.map((label) => " · " + label)}
                      </small>
                    </span>
                    <time title={date(r.date, true)}>
                      {date(r.date)}
                      {r.unread && <i aria-label={tr("Unread", "No leído")} />}
                    </time>
                  </button>
                </div>
              ))}
              {local && single?.kind === "imap" && current?.hasMore && (
                <button
                  className="historyPage"
                  disabled={paging || syncing}
                  onClick={older}
                >
                  {paging
                    ? tr("Loading…", "Cargando…")
                    : tr("Older messages", "Mensajes anteriores")}
                </button>
              )}
              {!visible.length && (
                <p>
                  {query
                    ? tr("No matches", "Sin resultados")
                    : syncing
                      ? tr("Loading messages…", "Cargando correos…")
                      : tr(
                          "No messages. Sync to check.",
                          "Sin mensajes. Sincroniza para comprobar.",
                        )}
                </p>
              )}
            </div>
            <div className="liveFoot">
              <small>
                <Icon name="clock" />
                {last
                  ? tr("Last sync", "Última sincronización") +
                    " · " +
                    date(last)
                  : tr("No recent sync", "Sin sincronizar")}
              </small>
              <button
                onClick={addAccount}
                aria-label={tr("Add account", "Añadir cuenta")}
              >
                <Icon name="circle-plus" />
              </button>
            </div>
          </div>
          <section className="liveReader" key={active}>
            {!selected ? (
              <div className="liveEmpty">
                <img width="68" src="/brand/envelope.svg" alt="" />
                <h2>{tr("Select a message", "Elige un mensaje")}</h2>
                <p>
                  {tr(
                    "Open a message to read it here. Remote images stay blocked.",
                    "Abre un mensaje para leerlo aquí. Las imágenes remotas se bloquean.",
                  )}
                </p>
              </div>
            ) : (
              <>
                {folders.id && !folders.checked.length && (
                  <MailTools
                    state={folders}
                    row={selected}
                    tr={tr}
                    snooze={() => schedule(true)}
                  />
                )}
                {later && (
                  <Reminder
                    tr={tr}
                    onClose={() => schedule(false)}
                    onSave={(at) => {
                      void alerts.defer(
                        selected.a.id,
                        selected.epoch,
                        selected.id,
                        at,
                      );
                      schedule(false);
                    }}
                  />
                )}
                {thread(
                  visible.filter((r) => r.a.id === selected.a.id),
                  selected,
                ).map((m) => (
                  <button
                    key={key(m)}
                    className="threadItem"
                    onClick={() => load(m)}
                  >
                    {m.from} · {date(m.date)} · {m.subject}
                  </button>
                ))}
                <div className="readerCommands">
                  <button className="liveBack" onClick={clear}>
                    <Icon name="chevron-right" />
                    {tr("Back", "Volver")}
                  </button>
                  {senders.length ? (
                    <>
                      <button
                        className="primary"
                        disabled={!body}
                        onClick={() => compose("reply")}
                      >
                        <Reply size={17} />
                        {tr("Reply", "Responder")}
                      </button>
                      {body?.reply &&
                        copies.length > 0 &&
                        copies.length < 25 && (
                          <button
                            className="outline replyGroup"
                            aria-label={tr("Reply all", "Responder a todos")}
                            title={tr("Reply all", "Responder a todos")}
                            onClick={() => compose("all")}
                          >
                            <ReplyAll size={17} />
                            <span>{tr("Reply all", "Responder a todos")}</span>
                          </button>
                        )}
                      <button
                        className="outline"
                        disabled={!body}
                        onClick={() => compose("forward")}
                      >
                        <Forward size={17} />
                        {tr("Forward", "Reenviar")}
                      </button>
                    </>
                  ) : (
                    <button className="outline" onClick={setup}>
                      <Reply size={17} />
                      {tr(
                        "Set up sending to reply",
                        "Configurar envío para responder",
                      )}
                    </button>
                  )}
                  {body?.tree?.length ? (
                    <button
                      className="layoutToggle"
                      onClick={() => plainView(!plain)}
                      aria-label={
                        plain
                          ? tr("Formatted view", "Ver con formato")
                          : tr("Plain text", "Texto plano")
                      }
                    >
                      {plain ? (
                        <PanelsTopLeft size={17} />
                      ) : (
                        <FileText size={17} />
                      )}
                      <span>
                        {plain
                          ? tr("Formatted view", "Ver con formato")
                          : tr("Plain text", "Texto plano")}
                      </span>
                    </button>
                  ) : null}
                </div>
                {inline && composer}
                <div className="liveMeta">
                  <small>
                    <i style={{ background: color(selected.a) }} />
                    {selected.a.address}
                  </small>
                  <small
                    title={tr(
                      "Remote images blocked",
                      "Imágenes remotas bloqueadas",
                    )}
                  >
                    <Icon name="shield-check" />
                    {tr("Protected view", "Vista protegida")}
                  </small>
                </div>
                <h2 dir="auto">
                  {selected.subject || tr("No subject", "Sin asunto")}
                </h2>
                <div className="liveSender">
                  <Avatar name={selected.from || "?"} />
                  <div>
                    <b dir="auto">{selected.from}</b>
                    {body?.fromAddress &&
                      !selected.from.includes(body.fromAddress) && (
                        <small dir="auto">{body.fromAddress}</small>
                      )}
                    {body?.reply && body.reply !== body.fromAddress && (
                      <small>
                        {tr("Reply to ", "Responder a ")}
                        {body.reply}
                      </small>
                    )}
                  </div>
                  <time>{date(selected.date, true)}</time>
                </div>
                {!!body?.to?.length && (
                  <details className="recipientInfo">
                    <summary>
                      {tr("Recipients", "Destinatarios")} ·{" "}
                      {body.to.length + (body.cc?.length ?? 0)}
                    </summary>
                    <p>
                      {tr("To", "Para")} · {body.to.join(", ")}
                    </p>
                    {!!body.cc?.length && <p>Cc · {body.cc.join(", ")}</p>}
                  </details>
                )}
                {loading && <p role="status">{tr("Loading…", "Cargando…")}</p>}
                {issue && (
                  <p role="alert">
                    {issue}{" "}
                    {!body && (
                      <button
                        className="outline"
                        onClick={() => load(selected)}
                      >
                        {tr("Retry", "Reintentar")}
                      </button>
                    )}
                  </p>
                )}
                {body && (
                  <>
                    {!plain && body.tree?.length ? (
                      <MailLayout
                        tree={body.tree}
                        key={body.imageKey}
                        id={selected.a.id}
                        imageKey={body.imageKey}
                        trusted={body.trusted}
                        blocked={body.blocked}
                        tr={tr}
                      />
                    ) : (
                      <div className="liveBody" dir="auto">
                        {body.runs.map((r, i) =>
                          r.bold ? <strong key={i}>{r.text}</strong> : r.text,
                        )}
                      </div>
                    )}
                    {body.files.map((f) => (
                      <button
                        className="liveFile"
                        disabled={loading}
                        key={f.id}
                        onClick={() => load(selected, f.id)}
                      >
                        <Icon name="file-text" />
                        <span>
                          {f.name}
                          <small>
                            {(f.size / 1024).toLocaleString(tr("en", "es"), {
                              maximumFractionDigits: 1,
                            })}{" "}
                            KB
                          </small>
                        </span>
                        <Icon name="download" />
                      </button>
                    ))}
                    {restore && (
                      <ReplyIdeas
                        key={"idea" + active}
                        row={selected}
                        sent={folders.boxes.some(
                          (f) => f.path === folders.folder && f.role === "sent",
                        )}
                        body={body.runs.map((r) => r.text).join("")}
                        tr={tr}
                        reply={(text, p) => compose("reply", text, p)}
                      />
                    )}
                    {restore &&
                      !folders.page &&
                      selected.a.kind === "imap" &&
                      body.files
                        .filter((f) => /\.pdf$/i.test(f.name))
                        .map((f) => (
                          <button
                            className="outline"
                            key={"pdf" + f.id}
                            onClick={async () => {
                              const seq = generation.current;
                              try {
                                const result = await request<{ text: string }>(
                                  "file",
                                  {
                                    id: selected.a.id,
                                    message: selected.id,
                                    epoch: selected.epoch,
                                    part: f.id,
                                    extract: true,
                                  },
                                );
                                if (seq === generation.current) {
                                  if (!result.text.trim()) throw Error();
                                  extract(result.text);
                                }
                              } catch {
                                if (seq === generation.current)
                                  warn(
                                    tr(
                                      "Cannot read this PDF. It may need OCR.",
                                      "No se pudo leer el PDF. Puede requerir OCR.",
                                    ),
                                  );
                              }
                            }}
                          >
                            {tr("Review PDF", "Revisar PDF")} · {f.name}
                          </button>
                        ))}
                    {restore ? (
                      <Attention
                        key={active + attachment.length}
                        tr={tr}
                        id={selected.a.id}
                        uid={JSON.stringify([
                          folders.folder,
                          selected.epoch,
                          selected.id,
                        ])}
                        from={selected.from}
                        body={
                          attachment || body.runs.map((r) => r.text).join("")
                        }
                        reply={(text) => compose("reply", text)}
                        conversation={
                          !folders.page &&
                          selected.a.kind === "imap" &&
                          thread(
                            visible.filter((r) => r.a.id === selected.a.id),
                            selected,
                          ).length
                            ? async () => {
                                const items = [
                                  selected,
                                  ...thread(
                                    visible.filter(
                                      (r) => r.a.id === selected.a.id,
                                    ),
                                    selected,
                                  ).slice(0, 7),
                                ].sort((a, b) => (a.date ?? 0) - (b.date ?? 0));
                                const lines: string[] = [];
                                for (const r of items) {
                                  const data =
                                    r === selected
                                      ? body
                                      : await readMailbox<Content>("open", {
                                          id: r.a.id,
                                          message: r.id,
                                          epoch: r.epoch,
                                        });
                                  lines.push(
                                    (
                                      r.from +
                                      " · " +
                                      data.runs.map((t) => t.text).join("")
                                    ).slice(0, 740),
                                  );
                                }
                                return lines.join("\n");
                              }
                            : undefined
                        }
                      />
                    ) : (
                      <ReadingAssistant
                        key={active}
                        tr={tr}
                        message={{
                          from: selected.from,
                          body: body.runs.map((r) => r.text).join(""),
                        }}
                        reply={(text) => compose("reply", text)}
                      />
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
      {flows && !!accounts.length && (
        <Automations
          accounts={accounts}
          initial={flows.id}
          subject={flows.subject}
          privateList={privateList}
          tr={tr}
          close={() => {
            manage(undefined);
            void refresh();
          }}
          open={(id, message, epoch) => {
            const row = rows.find(
              (r) => r.a.id === id && r.id === message && r.epoch === epoch,
            );
            manage(undefined);
            browse(undefined);
            if (!row) {
              note(
                tr(
                  "Sync the inbox or check older mail in your provider.",
                  "Sincroniza la bandeja o consulta el correo anterior en tu proveedor.",
                ),
              );
              return;
            }
            filter(id);
            search("");
            void load(row);
          }}
        />
      )}
      {desk && !!accounts.length && (
        <AgentDesk
          accounts={accounts}
          rows={rows}
          initial={scope || selected?.a.id || ""}
          tr={tr}
          close={() => workspace(false)}
          legacy={(id, flows) => {
            workspace(false);
            filter(id);
            if (flows) manage({ id, subject: "" });
            else agent(true);
          }}
          open={(id, message, epoch, text) => {
            const row = rows.find(
              (r) => r.a.id === id && r.id === message && r.epoch === epoch,
            );
            workspace(false);
            if (!row) {
              note(tr("Sync this mailbox", "Sincroniza esta cuenta"));
              return;
            }
            clear();
            filter(id);
            search("");
            browse(undefined);
            if (text) reviewReply({ key: key(row), text });
            void load(row);
          }}
        />
      )}
      {assistant && !!accounts.length && (
        <MailAgent
          automate={(id, subject) => {
            agent(false);
            manage({ id, subject });
          }}
          local={local}
          tr={tr}
          demo={demo}
          initial={scope || selected?.a.id || ""}
          scopes={accounts.map((a) => ({
            a,
            rows: box?.windows[a.id]?.rows ?? [],
            epoch: box?.windows[a.id]?.epoch ?? "",
          }))}
          close={() => agent(false)}
          open={(id, message, epoch) => {
            const row = rows.find(
              (r) => r.a.id === id && r.id === message && r.epoch === epoch,
            );
            agent(false);
            browse(undefined);
            if (!row) {
              note(tr("Message no longer available", "Mensaje no disponible"));
              return;
            }
            clear();
            filter(id);
            search("");
            void load(row);
          }}
        />
      )}
      {draft && !inline && composer}
    </div>
  );
}
