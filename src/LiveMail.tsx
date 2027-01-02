import type { LetterStart } from "./Letters";
import { lazy, Suspense } from "react";
import { memory } from "./desktop-memory";
import { AttachmentImage } from "./AttachmentImage";
import { MailboxLogo, MailboxMark } from "./MailboxLogo";
import { useDownloads } from "./Downloads";
import {
  FunnelPlus,
  CalendarDays,
  Paperclip,
  Folders,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  Palette,
} from "lucide-react";
import { MailFilters } from "./MailFilters";
import { Panel } from "./FolderPicker";
import { SearchMail } from "./SearchMail";
import { MailRow, RowTools } from "./MailRow";
import { CopyFull, CopyLine, useMailCopy } from "./MailCopy";
import {
  CommandCenter,
  WorkspaceLinks,
  WorkspaceHome,
  titles,
  type Space,
} from "./Workspace";
import { AgentDesk } from "./AgentDesk";
import { Studio } from "./Flows";
import type { Flow } from "./flow";
import type { AiPart } from "./AiCenter";
import { readMailbox, reason, syncMailbox } from "./mail-read";
import { DraftList, LocalDrafts } from "./LiveOutbox";
import {
  FolderRail,
  MoveMail,
  DeleteReview,
  MailTools,
  Commands,
  useFolders,
  perform,
  rowKey as key,
  type Row,
} from "./MailFolders";
import { dayGroup, humanDate, thread } from "./mail-tools";
import type { Arrival } from "./ArrivalCenter";
import { Reminder, useMailAlerts } from "./MailAlerts";
import { AgendaAlerts } from "./AgendaAlerts";
import { AgendaSpace } from "./AgendaSpace";
import type { AgendaGoal } from "./agenda";
import type { Source } from "./calendar";

import type { AttachedMessage } from "./AttachedMessage";
import { LiveReader, type Content } from "./LiveReader";
import {
  mailboxAppearance,
  MailboxColor,
  useMailboxColors,
} from "./MailboxColor";
import { inboxAgent } from "./inbox-agent";
import { Automations } from "./Automations";
import { MailAgent } from "./MailAgent";
import {
  Fragment,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
} from "react";
import { MailboxAi, type Tr } from "./AiSession";
import { SymbolIcon as Icon } from "./Icons";
import { Avatar } from "./ui";
import { request, type Account, type Header } from "./MailConnections";
import { keepLetter, letter, place } from "./memory";
import { openDraft } from "./DraftWindow";
import { LiveComposer, type Draft, type Held } from "./LiveComposer";
import type { sample } from "./live-sample";
import "./live.css";
import "./reading.css";
import "./mail-workspace.css";
type WindowData = {
  hasMore?: boolean;
  at: number;
  epoch: string;
  rows: Header[];
};
export type Inbox = {
  accounts: Account[];
  windows: Record<string, WindowData>;
};

import { ClaraConnect } from "./ClaraConnect";
import { ClaraTools } from "./ClaraTools";
import { ClaraStatus, claraShown, claraWanted, retainChats } from "./MailChat";
type LiveProps = {
  startup?: Inbox;
  arrival?: Arrival;
  arrivalOpened?: () => void;
  /** The desktop app has a single bar, so its logo and options live here. */
  brand?: React.ReactNode;
  controls?: React.ReactNode;
  /** Opens the settings of the mail saved on this device. */
  storage?: () => void;
  examples?: typeof sample;
  restore?: boolean;
  privateList: boolean;
  startAgent: boolean;
  local: boolean;
  tr: Tr;
  setup: () => void;
  /** Opens the only place where AI is configured. */
  ai?: (part?: AiPart) => void;
  addAccount?: () => void;
};
// It opens now and then. The mailbox does not wait for it.
const Letters = lazy(() =>
  import("./Letters").then((m) => ({ default: m.Letters })),
);
export function LiveMail(props: LiveProps) {
  const [chosen, select] = useState(
    () =>
      claraWanted() ??
      props.arrival?.id ??
      (props.restore ? (localStorage.getItem("mail.active") ?? "") : ""),
  );
  useEffect(() => {
    // The mailbox being left may still note itself while it closes. The
    // choice of all accounts is written after it, or the next start loses it.
    if (props.restore && chosen === "*")
      localStorage.setItem("mail.active", chosen);
  }, [chosen, props.restore]);
  useEffect(() => {
    if (props.arrival) select(props.arrival.id);
  }, [props.arrival]);
  useEffect(() => {
    const show = () => {
      const id = claraWanted();
      if (id) select(id);
    };
    window.addEventListener("iclare-clara", show);
    return () => window.removeEventListener("iclare-clara", show);
  }, []);
  return (
    <Mailbox
      key={chosen}
      {...props}
      chosen={chosen}
      choose={(id) => {
        localStorage.setItem("mail.active", id);
        select(id);
      }}
    />
  );
}
function automatic(a: Account) {
  return (
    a.kind === "imap" &&
    a.backgroundSync !== false &&
    localStorage.getItem("manualSync:" + a.id) !== "1"
  );
}
function Mailbox({
  startup,
  arrival,
  arrivalOpened,
  chosen,
  choose,
  privateList,
  startAgent,
  local,
  tr,
  setup,
  ai,
  addAccount = setup,
  examples,
  restore = false,
  brand,
  controls,
  storage,
}: LiveProps & {
  chosen: string;
  choose: (id: string) => void;
}) {
  const [page, browse] = useState<Omit<WindowData, "at"> & { id: string }>();
  const [paging, fetching] = useState(false);
  const [image, showImage] = useState<{ blob: Blob; name: string }>();
  const [source, original] = useState<string>();
  const [now, clock] = useState(Date.now),
    [saved, set] = useState<Inbox | undefined>(() => {
      const last = memory.inbox() ?? startup;
      if (
        !local ||
        !restore ||
        last?.accounts.some(
          (a) => a.until !== undefined && !(a.until > Date.now()),
        )
      )
        return;
      return last;
    }),
    [focused, filter] = useState(""),
    [query, search] = useState(""),
    [active, pick] = useState(""),
    [body, show] = useState<Content>(),
    [issue, warn] = useState(""),
    [message, note] = useState(""),
    [loading, wait] = useState(false),
    [syncing, spin] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [auto, enable] = useState<string[]>([]),
    [draft, write] = useState<Draft>();
  const held = useRef<Held>(undefined);
  /** The message whose reply is being written below it. */
  const [replying, answer] = useState("");
  const anchored = useRef(false);
  const busy = useRef(false);
  busy.current = !!draft;
  const { color: swatch, change, temporary } = useMailboxColors();
  const [letters, writeMany] = useState<LetterStart>();
  const [flows, manage] = useState<{ id: string; subject: string }>();
  const [minimized, minimize] = useState(false);
  const [desk, workspace] = useState(false),
    [pendingReply, reviewReply] = useState<{ key: string; text: string }>();
  const [filtersFor, filterFor] = useState<{
    initial?: string;
    sender?: string;
    rule?: string;
  }>();
  const filterLabel = tr(
    "Create filter from messages like this",
    "Crear filtro con correos como este",
  );
  const makeFilter = (row: Row, compact = false) => (
    <button
      className="makeFilter"
      title={filterLabel}
      aria-label={filterLabel}
      onClick={() => {
        setContext(undefined);
        filterFor({
          initial: row.a.id,
          sender: row.sender || (row.from.includes("@") ? row.from : ""),
        });
      }}
    >
      {compact ? (
        <>
          <FunnelPlus size={16} />
          <span>{tr("Create filter", "Crear filtro")}</span>
        </>
      ) : (
        filterLabel
      )}
    </button>
  );
  const [context, setContext] = useState<{ row: Row; x: number; y: number }>();
  const anchor = useRef<string>("");
  const [assistant, agent] = useState(startAgent);
  const demos = useRef(new Map<string, ReturnType<typeof inboxAgent>>());
  const demo = (id: string) => {
    if (!demos.current.has(id)) demos.current.set(id, inboxAgent());
    return demos.current.get(id)!;
  };
  const [sequence, advance] = useState(0);
  const mounted = useRef(true);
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
  const available = useMemo(
    () => box?.accounts.filter((a) => a.kind !== "smtp") ?? [],
    [box?.accounts],
  );
  const unified = restore && chosen === "*" && available.length > 1;
  const owner =
    restore && !unified
      ? (available.find((a) => a.id === chosen) ?? available[0])
      : undefined;
  const scope = owner?.id ?? focused;
  const accounts = useMemo(
    () => (owner ? [owner] : available),
    [owner, available],
  );
  useEffect(() => {
    if (!restore || !saved) return;
    retainChats(available.map((a) => a.id));
    if (owner) localStorage.setItem("mail.active", owner.id);
  }, [available, owner, saved, restore]);
  const senders = useMemo(
    () =>
      box?.accounts
        .filter(
          (a) =>
            a.kind === "smtp" &&
            (!owner || a.address.toLowerCase() === owner.address.toLowerCase()),
        )
        .map((a) => {
          const sources = accounts.filter(
            (m) => m.address.toLowerCase() === a.address.toLowerCase(),
          );
          return {
            ...a,
            aiInbox: sources.length === 1 ? sources[0].id : undefined,
          };
        }) ?? [],
    [box?.accounts, owner, accounts],
  );
  const rows: Row[] = useMemo(
    () =>
      accounts
        .flatMap((a) => {
          const w = box?.windows[a.id];
          return w ? w.rows.map((m) => ({ ...m, a, epoch: w.epoch })) : [];
        })
        .sort((a, b) => (b.date ?? 0) - (a.date ?? 0)),
    [accounts, box?.windows],
  );
  const account = accounts.find((a) => a.id === scope);
  const single = account ?? (accounts.length === 1 ? accounts[0] : undefined);
  const [space, navigate] = useState<Space>(() =>
    chosen && sessionStorage.getItem("mail.openAutomation") === chosen
      ? "automation"
      : sessionStorage.getItem("mail.view." + chosen) === "mail"
        ? "mail"
        : "home",
  );
  useEffect(() => {
    if (chosen && sessionStorage.getItem("mail.openAutomation") === chosen)
      sessionStorage.removeItem("mail.openAutomation");
  }, [chosen]);
  const [launch, start] = useState({ text: "", n: 0, fresh: false });
  /** The Command Center shows the conversation in all its space. */
  const [centre, fill] = useState(false);
  const [preset, template] = useState<Flow>();
  const view = owner ? space : "mail";
  const outside = view !== "mail";
  const hasRail = !!owner || accounts.some((a) => restore && a.kind === "imap");
  // The calendar: where it starts, a form over the mail, and today beside it.
  const [goal, aim] = useState<AgendaGoal>();
  const [quick, edit] = useState<AgendaGoal>();
  const [today, beside] = useState(() => localStorage.agendaPanel === "on");
  const showToday = (v: boolean) => {
    beside(v);
    localStorage.agendaPanel = v ? "on" : "off";
    if (v && desk) minimize(true);
  };
  function calendarAt(next: AgendaGoal) {
    if (next.draft && view !== "calendar") return edit({ ...next });
    aim({ ...next });
    if (view !== "calendar") go("calendar");
  }
  useEffect(() => {
    if (!nav) return;
    const open = (e: Event) =>
      calendarAt((e as CustomEvent<AgendaGoal>).detail);
    window.addEventListener("iclare-agenda-open", open);
    return () => window.removeEventListener("iclare-agenda-open", open);
  });
  function go(next: Space) {
    fill(false);
    if (next !== "calendar") aim(undefined);
    if (next !== "mail") {
      clear();
      folders.home();
      search("");
      browse(undefined);
      if (desk) minimize(true);
      template(undefined);
    }
    navigate(next);
    setDrawer(false);
    if (owner) sessionStorage.setItem("mail.view." + owner.id, next);
  }
  const nav = owner && {
    go,
    view,
    t: tr,
    account: owner,
    settings: (part?: AiPart) => ai?.(part),
  };
  const folders = useFolders(restore ? accounts : [], single, tr, {
    reset: () => {
      clear();
      browse(undefined);
      search("");
    },
    note,
    reload: async () => set(await request<Inbox>("inbox")),
    enter: (id) => {
      go("mail");
      setDrawer(false);
      if (accounts.length > 1) filter(id);
    },
    applied: (keys, change) =>
      browse(
        (p) =>
          p && {
            ...p,
            rows: p.rows
              .filter(
                (m) =>
                  !change.gone ||
                  !keys.includes(JSON.stringify([p.id, p.epoch, m.id])),
              )
              .map((m) =>
                keys.includes(JSON.stringify([p.id, p.epoch, m.id]))
                  ? { ...m, ...change }
                  : m,
              ),
          },
      ),
  });
  const [later, schedule] = useState(false);
  const copy = useMailCopy(
    restore && local,
    folders.page && { id: folders.page.id, folder: folders.page.folder },
    () => void folders.repaint(),
  );
  const alerts = useMailAlerts(
    restore && online ? auto : [],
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
  const pageOwner = folders.page
    ? accounts.find((a) => a.id === folders.page!.id)
    : single;
  const list: Row[] = (
    folders.multi
      ? folders.multi.pages
          .flatMap((p) => {
            const a = accounts.find((x) => x.id === p.id);
            return a ? p.rows.map((m) => ({ ...m, a, epoch: p.epoch })) : [];
          })
          .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
      : previous && pageOwner
        ? previous.rows
            .map((m) => ({ ...m, a: pageOwner, epoch: previous.epoch }))
            .sort((a, b) => (restore ? (b.date ?? 0) - (a.date ?? 0) : 0))
        : rows
  )
    .map((m) => ({ ...m, ...folders.overlay[key(m)] }))
    .filter((m) => !folders.overlay[key(m)]?.gone);
  const visible = list.filter(
    (m) =>
      !alerts.hidden(m.a.id, m.epoch, m.id) &&
      (!scope || scope === m.a.id) &&
      [m.subject, m.from, m.to, m.sender, m.a.address]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const selected = visible.find((m) => key(m) === active);
  const picked = visible.filter((m) => folders.checked.includes(key(m)));
  const selectedRows = (r: Row) =>
    picked.some((m) => key(m) === key(r)) ? picked : [r];
  const movable = (items: Row[]) => {
    if (
      items.length &&
      items.every((x) => x.a.kind === "imap" && x.a.id === items[0].a.id)
    )
      folders.move(items);
    else
      note(
        tr(
          "Select messages in a single account.",
          "Selecciona correos de una misma cuenta.",
        ),
      );
  };
  const outgoing = !!folders.page && ["sent", "drafts"].includes(folders.role);
  const color = (a: Account) => swatch(a.id, available.indexOf(a));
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
    if (folders.multi) return folders.find(folders.multi.filters, true);
    if (folders.page)
      return folders.visit(
        folders.folder,
        folders.page.filters,
        {
          before: folders.page.cursor ?? folders.page.rows.at(-1)?.id,
          epoch: folders.page.epoch,
        },
        folders.page.id,
      );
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
        const initial =
          startup && startup.windows === saved?.windows
            ? startup
            : await request<Inbox>("inbox");
        if (!mounted.current) return;
        set(initial);
        sources = initial.accounts;
        ids = initial.accounts
          .filter(
            (a) =>
              a.kind !== "smtp" &&
              (a.kind !== "imap" || automatic(a)) &&
              (!initial.windows[a.id] ||
                Date.now() - initial.windows[a.id].at >= 120000),
          )
          .map((a) => a.id);
        // Give the selected account priority over other slow providers.
        const preferred =
          initial.accounts.find((a) => a.id === chosen && a.kind !== "smtp") ??
          initial.accounts.find((a) => a.kind !== "smtp");
        const position = preferred ? ids.indexOf(preferred.id) : -1;
        if (position > 0) ids.unshift(...ids.splice(position, 1));
        enable(initial.accounts.filter(automatic).map((a) => a.id));
        for (const account of initial.accounts) {
          const oldPreference = "manualSync:" + account.id;
          if (
            account.kind !== "imap" ||
            account.backgroundSync === undefined ||
            localStorage.getItem(oldPreference) !== "1"
          )
            continue;
          if (account.backgroundSync === false)
            localStorage.removeItem(oldPreference);
          else
            void request("sync-preference", { id: account.id, enabled: false })
              .then(() => localStorage.removeItem(oldPreference))
              .catch(() => {});
        }
        if (!ids.length || !navigator.onLine) return;
      }
      for (const id of ids) {
        if (!mounted.current) return;
        try {
          await syncMailbox(id, () => mounted.current);
          if (id !== ids.at(-1) && mounted.current) {
            const latest = await request<Inbox>("inbox");
            if (!mounted.current) return;
            set(latest);
          }
        } catch (e) {
          const name = sources?.find((a) => a.id === id)?.address;
          errors.push((name ? name + " · " : "") + reason(e, tr));
          if (e instanceof Error && ["expired", "auth"].includes(e.message))
            enable((prev) => prev.filter((x) => x !== id));
        }
      }
      if (!mounted.current) return;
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
    mounted.current = true;
    if (local) void refresh([], true);
    return () => {
      mounted.current = false;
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
      void refresh(due && navigator.onLine ? auto : [], false, true);
    }
    const pause = () => setOnline(false);
    const resume = () => {
      setOnline(true);
      lastCheck.current = 0;
      tick();
    };
    window.addEventListener("offline", pause);
    if (!syncing && lastCheck.current === 0 && navigator.onLine) tick();
    window.addEventListener("online", resume);
    const timer = window.setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", pause);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [auto, local, saved, syncing]);
  useEffect(() => {
    if (active && !selected) clear();
    if (scope && !account) filter("");
  }, [!!selected, !!account, scope, active]);
  async function load(
    row: Row,
    part?: string,
    inboxOnly = false,
    previewEml?: (value: AttachedMessage) => void,
    previewImage = false,
  ) {
    go("mail");
    const attachment = part && body?.files.find((file) => file.id === part);
    const pop = row.a.kind === "pop";
    const source =
      folders.page ?? folders.multi?.pages.find((p) => p.id === row.a.id);
    const where = place(
      row.a.id,
      (!inboxOnly && source?.folder) || "INBOX",
      row.epoch,
      row.id,
    );
    const near = part || !restore ? undefined : letter(where);
    if (
      pop &&
      !near &&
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
      pick(key(row));
      show(undefined);
    }
    warn("");
    note("");
    const seen = () => {
      if (
        row.unread &&
        (!inboxOnly || !folders.page) &&
        restore &&
        row.a.kind === "imap" &&
        localStorage.autoRead !== "off"
      )
        folders.edit([row], "read", {}, true);
    };
    if (near) {
      wait(false);
      show(near);
      seen();
      return;
    }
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
        const data =
          !inboxOnly && source
            ? await readMailbox<Content>("folder", {
                ...args,
                view: source.view,
                folder: source.folder,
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
          seen();
        }
        if (data && restore) keepLetter(where, data);
      } else if (previewEml) {
        const params = { ...args, preview: "eml" };
        const value = source
          ? await readMailbox<AttachedMessage>(
              "folder",
              {
                ...params,
                view: source.view,
                folder: source.folder,
                kind: "body",
              },
              () => seq === generation.current,
            )
          : await request<AttachedMessage>("file", params);
        if (seq === generation.current) previewEml(value);
      } else {
        const file = source
          ? await readMailbox<{ name: string; data: string }>("folder", {
              ...args,
              view: source.view,
              folder: source.folder,
              kind: "body",
            })
          : local
            ? await request<{ name: string; data: string }>("file", args)
            : undefined;
        if (seq !== generation.current) {
          if (attachment && !previewEml && !previewImage)
            downloads.interrupted(attachment.name);
          return;
        }
        const blob = file
          ? new Blob(
              [Uint8Array.from(atob(file.data), (x) => x.charCodeAt(0))],
              { type: "application/octet-stream" },
            )
          : new Blob([body!.runs.at(-1)!.text]);
        const name = file?.name ?? body!.files[0].name;
        if (previewImage) {
          const header = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
          if (seq !== generation.current) return;
          const kind =
            header[0] === 0x89 &&
            header[1] === 0x50 &&
            header[2] === 0x4e &&
            header[3] === 0x47
              ? "png"
              : header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
                ? "jpeg"
                : String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
                    String.fromCharCode(...header.slice(8, 12)) === "WEBP"
                  ? "webp"
                  : "";
          if (!kind) throw Error("invalid");
          showImage({ name, blob: blob.slice(0, blob.size, "image/" + kind) });
        } else downloads.save(blob, name);
      }
    } catch (e) {
      if (attachment && !previewEml && !previewImage)
        downloads.interrupted(attachment.name);
      if (seq === generation.current) warn(reason(e, tr));
    } finally {
      if (seq === generation.current) wait(false);
    }
  }
  /** A picture attached to the message and shown in its text. */
  async function insidePicture(row: Row, part: string) {
    const source =
      folders.page ?? folders.multi?.pages.find((p) => p.id === row.a.id);
    const args = {
      id: row.a.id,
      message: row.id,
      epoch: row.epoch,
      part,
    };
    const file = source
      ? await readMailbox<{ data: string }>("folder", {
          ...args,
          view: source.view,
          folder: source.folder,
          kind: "body",
        })
      : await request<{ data: string }>("file", args);
    return file.data;
  }
  const [sought, seek] = useState("");
  useEffect(() => {
    const row = sought && list.find((m) => key(m) === sought);
    if (sought) seek("");
    if (row) void load(row);
    else if (sought)
      note(
        tr("Message no longer available", "Ese correo ya no está disponible"),
      );
  }, [sought]);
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
  const openingCompose = useRef(false);
  function afterCompose(status?: string) {
    if (status) note(status);
    if (
      status &&
      folders.page &&
      folders.role === "drafts" &&
      /^(Sent|Enviado)/i.test(status)
    ) {
      void folders.visit(
        folders.folder,
        folders.page.filters,
        undefined,
        folders.page.id,
      );
      folders.recount(folders.page.id, 300);
    }
  }
  async function compose(
    kind?: "reply" | "forward" | "all" | "draft",
    suggested = "",
    profile?: string,
  ) {
    if (openingCompose.current) return;
    if (inline && !suggested && draft?.mode === kind) {
      // It is already open. Asking again must not start it over.
      const open = document.querySelector<HTMLElement>(".inlineReply");
      open?.scrollIntoView({ block: "nearest" });
      open?.querySelector<HTMLElement>(".ProseMirror")?.focus();
      return;
    }
    // One reply at a time beside the message. The other goes to its window.
    if (draft) {
      const last = held.current;
      if (!setAside()) {
        // Without a window, it waits in Drafts and the new one opens.
        if (!last || !(await last.save())) return;
        note(
          tr(
            "Your other reply is in Drafts and outbox.",
            "Tu otra respuesta está en Borradores y salida.",
          ),
        );
      }
    }
    const saved = kind === "draft";
    const mode = saved ? undefined : kind;
    if (!senders.length) {
      note(
        tr(
          "Set up sending in Settings → Accounts to send mail.",
          "Falta configurar el envío en Ajustes → Cuentas.",
        ),
      );
      return;
    }
    const origin = kind ? selected?.a : account;
    const sender =
      senders.find(
        (s) => s.address.toLowerCase() === origin?.address.toLowerCase(),
      ) ?? (!origin && senders.length === 1 ? senders[0] : undefined);
    if (kind && origin && !sender) {
      note(
        tr(
          "Set up sending for " + origin.address + " in Settings → Accounts.",
          "Falta configurar el envío para " +
            origin.address +
            " en Ajustes → Cuentas.",
        ),
      );
      return;
    }
    const composeId = crypto.randomUUID().replaceAll("-", "");
    let attachments: { name: string; data: string }[] | undefined;
    let bcc = "";
    let draftSource: string | undefined;
    openingCompose.current = true;
    try {
      if (
        saved &&
        selected &&
        body &&
        folders.page &&
        folders.role === "drafts"
      ) {
        note(tr("Opening draft…", "Abriendo borrador…"));
        const resumed = await readMailbox<{
          bcc?: string[];
          attachments?: { name: string; data: string }[];
          draftSource?: string;
        }>("folder", {
          kind: "resume",
          id: selected.a.id,
          folder: folders.page.folder,
          view: folders.page.view,
          epoch: selected.epoch,
          message: selected.id,
          composeId,
        });
        bcc = (resumed.bcc ?? []).join(", ");
        attachments = resumed.attachments?.length
          ? resumed.attachments
          : undefined;
        draftSource = resumed.draftSource;
        note("");
      } else if (
        mode === "forward" &&
        selected &&
        body &&
        body.files.length > 0 &&
        // Only the installed app can send attachments.
        restore
      ) {
        const pop = selected.a.kind === "pop";
        if (
          pop &&
          !confirm(
            tr(
              "POP3 retrieves the entire message with attachments (up to 8 MiB) to forward it. Continue?",
              "POP3 descarga el mensaje completo con adjuntos (hasta 8 MiB) para reenviarlo. ¿Continuar?",
            ),
          )
        )
          return;
        note(tr("Loading attachments…", "Cargando adjuntos…"));
        const sourcePage =
          folders.page ??
          folders.multi?.pages.find((p) => p.id === selected.a.id);
        try {
          const forwarded = sourcePage
            ? await readMailbox<{
                attachments?: { name: string; data: string }[];
              }>("folder", {
                kind: "forward",
                id: selected.a.id,
                folder: sourcePage.folder,
                view: sourcePage.view,
                epoch: selected.epoch,
                message: selected.id,
              })
            : await request<{
                attachments?: { name: string; data: string }[];
              }>("file", {
                kind: "forward",
                id: selected.a.id,
                epoch: selected.epoch,
                message: selected.id,
                ...(pop ? { retrieve: true } : {}),
              });
          attachments = forwarded.attachments?.length
            ? forwarded.attachments
            : undefined;
          note("");
        } catch (e) {
          note(reason(e, tr));
          if (
            !confirm(
              tr(
                "Could not load the original attachments. Forward without them?",
                "No se pudieron cargar los adjuntos originales. ¿Reenviar sin adjuntos?",
              ),
            )
          )
            return;
        }
      }
    } catch (e) {
      note(reason(e, tr));
      return;
    } finally {
      openingCompose.current = false;
    }
    const context =
      (mode === "reply" || mode === "all") && body && selected
        ? (
            selected.subject +
            "\n" +
            body.runs.map((r) => r.text).join("")
          ).slice(0, 24000)
        : undefined;
    const initial: Draft = {
      // Each message has its own identity. A new one never reuses open fields.
      composeId,
      inbox: origin?.id ?? single?.id,
      account: origin?.address ?? single?.address,
      contact: selected?.from,
      profile,
      mode,
      ...(attachments ? { attachments } : {}),
      ...(draftSource ? { draftSource } : {}),
      ...(context
        ? {
            quote: context.slice(0, 4001),
            refs: selected?.refs,
            mismatch: !!body?.fromAddress && body.reply !== body.fromAddress,
          }
        : {}),
      id: sender?.id ?? "",
      to: saved
        ? (body?.to ?? []).join(", ")
        : mode === "reply" || mode === "all"
          ? (body?.reply ?? "")
          : "",
      inReplyTo:
        mode === "reply" || mode === "all" ? body?.messageId : undefined,
      cc: saved
        ? (body?.cc ?? []).join(", ")
        : mode === "all"
          ? copies.join(", ")
          : "",
      bcc,
      subject: mode
        ? (
            (mode === "forward"
              ? "Fwd: "
              : /^re:/i.test(selected!.subject)
                ? ""
                : "Re: ") + selected!.subject
          ).slice(0, 300)
        : saved
          ? selected!.subject
          : "",
      text: saved
        ? body!.runs.map((x) => x.text).join("")
        : mode === "forward"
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
          accounts: senders.map(
            ({
              id,
              kind,
              address,
              host,
              signature,
              signatureStyle,
              aiInbox,
            }) => ({
              aiInbox,
              id,
              kind,
              address,
              host,
              signature,
              signatureStyle,
            }),
          ),
        },
        () =>
          note(
            tr(
              "Could not open a separate window. Try again.",
              "No se pudo abrir la ventana. Vuelve a intentarlo.",
            ),
          ),
        afterCompose,
      )
    )
      return;
    original(context);
    answer(mode ? active : "");
    write(initial);
  }
  /**
   * Takes the open message to its own window with everything written in it.
   * False when it has to stay here because no window could open.
   */
  function setAside(empty = false) {
    const last = held.current;
    held.current = undefined;
    anchored.current = false;
    if (!draft || !last || last.value.composeId !== draft.composeId)
      return !draft;
    const value = last.value;
    const done = () => {
      answer("");
      original(undefined);
      write(undefined);
    };
    if (last.leaving()) {
      done();
      note(
        tr(
          "Sending continues. Follow it in Drafts and outbox.",
          "El envío continúa. Síguelo en Borradores y salida.",
        ),
      );
      return true;
    }
    if (!empty && !value.written && !value.text.trim()) {
      if (!value.stored) void last.discard();
      done();
      return true;
    }
    const context = source;
    if (
      openDraft(
        { initial: value, accounts: senders, source: context },
        () => {
          // The window never answered. Come back with the same words.
          if (busy.current) {
            note(
              tr(
                "Your reply is in Drafts and outbox.",
                "Tu respuesta está en Borradores y salida.",
              ),
            );
            return;
          }
          original(context);
          write(value);
        },
        afterCompose,
      )
    ) {
      // Also on this device, whatever happens to that window.
      void last.save();
      done();
      return true;
    }
    answer("");
    write(value);
    return false;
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
    (replying === active ||
      (body && draft.inReplyTo && draft.inReplyTo === body.messageId))
  );
  // Another message was opened while writing.
  const moving = !!draft && !inline && anchored.current;
  useLayoutEffect(() => {
    if (moving) setAside();
    else anchored.current = !!draft && inline;
  });
  const leave = useRef(setAside);
  leave.current = setAside;
  useLayoutEffect(
    () => () => {
      // Settings and another account close the whole inbox, not just the message.
      const last = held.current;
      if (anchored.current && !leave.current()) void last?.save();
    },
    [],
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
      hold={(v) => {
        held.current = v;
      }}
      many={
        restore && !draft.mode && !draft.draftSource
          ? (v) => {
              answer("");
              original(undefined);
              write(undefined);
              writeMany(v);
            }
          : undefined
      }
      popout={inline ? () => void setAside(true) : undefined}
      close={(s) => {
        answer("");
        original(undefined);
        write(undefined);
        afterCompose(s);
      }}
    />
  );
  const spread =
    centre && view === "home" && desk && !minimized && !!owner && !!nav;
  const docked = desk && !minimized && accounts.length > 0 && !spread;
  const askClara = (text: string) => {
    start((v) => ({ text, n: v.n + 1, fresh: true }));
    workspace(true);
    minimize(false);
  };
  const openSource = (s: Source) => {
    if (!available.some((a) => a.id === s.account))
      return note(
        tr("That account is no longer here.", "Esa cuenta ya no está aquí."),
      );
    if (view !== "mail") go("mail");
    deskProps.open(s.account, s.message, s.epoch, undefined, {
      folder: s.folder,
      subject: s.subject,
    });
  };
  const toggleClara = () => {
    if (!restore) {
      agent(true);
      return;
    }
    if (!owner) return;
    if (spread) {
      minimize(true);
      return;
    }
    if (!desk) {
      fill(view === "home");
      start((v) => ({ text: "", n: v.n + 1, fresh: false }));
      workspace(true);
    } else if (!docked) fill(view === "home");
    minimize(docked);
    if (minimized && desk)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLTextAreaElement>("#claraDock .chatInput textarea")
          ?.focus({ preventScroll: true }),
      );
  };
  const showClara = () => {
    if (!owner || claraWanted() !== owner.id) return;
    claraShown();
    if (view === "home") fill(true);
    workspace(true);
    minimize(false);
  };
  useEffect(() => {
    showClara();
    window.addEventListener("iclare-clara", showClara);
    return () => window.removeEventListener("iclare-clara", showClara);
  });
  const minimizeClara = () => {
    minimize(true);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(
          narrow && selected
            ? ".mobileFolders .agentLaunch"
            : ".liveTools .agentLaunch",
        )
        ?.focus({ preventScroll: true }),
    );
  };
  const downloads = useDownloads(tr);
  const [folded, fold] = useState(
    () => localStorage.getItem("mail.hideFolders") === "1",
  );
  const [expanded, expand] = useState(false);
  const [options, setOptions] = useState(false);
  const [drawer, setDrawer] = useState(false),
    [compact, setCompact] = useState(
      () => matchMedia("(max-width: 1599px)").matches,
    ),
    [medium, setMedium] = useState(
      () => matchMedia("(max-width: 1139px)").matches,
    ),
    [narrow, setNarrow] = useState(
      () => matchMedia("(max-width: 1080px)").matches,
    );
  useEffect(() => {
    const media = matchMedia("(max-width: 1080px)");
    const mid = matchMedia("(max-width: 1139px)");
    const small = matchMedia("(max-width: 1599px)");
    const listener = () => {
      setCompact(small.matches);
      setMedium(mid.matches);
      setNarrow(media.matches);
      setDrawer(false);
    };
    media.addEventListener("change", listener);
    mid.addEventListener("change", listener);
    small.addEventListener("change", listener);
    return () => {
      small.removeEventListener("change", listener);
      mid.removeEventListener("change", listener);
      media.removeEventListener("change", listener);
    };
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => note(""), 8000);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!folders.toast?.undo.length) return;
    const key = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== "z" ||
        e.repeat ||
        e.shiftKey ||
        e.altKey ||
        e.defaultPrevented ||
        document.querySelector("dialog[open]") ||
        (e.target as Element)?.closest?.(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      e.preventDefault();
      void folders.reverse();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [folders.toast]);
  useEffect(() => {
    if (!arrival || !saved || chosen !== arrival.id || draft) return;
    const row = rows.find(
      (item) =>
        item.a.id === arrival.id &&
        item.id === arrival.message &&
        item.epoch === arrival.epoch,
    );
    if (!row && syncing) return;
    go("mail");
    folders.home();
    if (row) void load(row, undefined, true);
    else
      note(
        tr(
          "The message is no longer in this inbox. Use Search to find it.",
          "El correo ya no está en esta bandeja. Usa el buscador para encontrarlo.",
        ),
      );
    arrivalOpened?.();
  }, [arrival, chosen, saved, !!draft, syncing]);
  const placed = (m: Row) =>
    folders.page || folders.multi ? { folder: folders.folder, ...m } : m;
  const deskProps: React.ComponentProps<typeof AgentDesk> = {
    current:
      selected && !privateList && selected.a.kind !== "pop"
        ? {
            mail: placed(selected),
            more: thread(
              visible.filter((r) => r.a.id === selected.a.id),
              selected,
            ).map(placed),
          }
        : undefined,
    filters: (id, rule) => filterFor({ initial: id, rule }),
    letters: restore && senders.length ? writeMany : undefined,
    minimize: minimizeClara,
    minimized,
    accounts,
    rows,
    initial: scope || "",
    tr,
    close: () => workspace(false),
    changed: () => {
      for (const a of accounts) if (a.kind === "imap") void folders.list(a.id);
      void refresh([], false, true);
    },
    settings: (part) => {
      workspace(false);
      ai?.(part);
    },
    open: (id, message, epoch, text, place) => {
      go("mail");
      const row =
        place && place.folder !== "INBOX"
          ? undefined
          : rows.find(
              (r) => r.a.id === id && r.id === message && r.epoch === epoch,
            );
      if (matchMedia("(max-width: 760px)").matches) minimize(true);
      if (!row && place && accounts.some((a) => a.id === id)) {
        // Found by Clara outside the synced inbox: go to its folder.
        const k = JSON.stringify([id, epoch, message]);
        if (text) reviewReply({ key: k, text });
        search("");
        const words = place.subject.replace(/\s+/g, " ").trim();
        void folders
          .visit(
            place.folder,
            words ? { subject: words.slice(0, 120) } : {},
            undefined,
            id,
          )
          .then(() => seek(k));
        return;
      }
      if (!row && !place && owner?.id === id && owner.kind === "imap") {
        clear();
        folders.home();
        search("");
        const token = generation.current;
        void request<{ epoch: string; rows: Header[] }>("workflows", {
          id,
          op: "locate",
          message,
          epoch,
        })
          .then((page) => {
            if (token !== generation.current) return;
            const k = JSON.stringify([id, epoch, message]);
            browse({ ...page, id });
            if (text) reviewReply({ key: k, text });
            seek(k);
          })
          .catch(() => {
            if (token === generation.current)
              note(
                tr(
                  "Message moved or unavailable",
                  "El mensaje se movió o ya no está disponible",
                ),
              );
          });
        return;
      }
      if (!row) {
        note(tr("Sync this mailbox", "Sincroniza esta cuenta"));
        return;
      }
      clear();
      filter(id);
      search("");
      browse(undefined);
      if (text) reviewReply({ key: key(row), text });
      folders.home();
      void load(row, undefined, true);
    },
  };
  const dayOpen =
    today && !docked && !spread && !narrow && !!nav && view === "mail";
  const railDrawer = narrow || (docked && compact);
  const claraSingle = docked && medium;
  const railInline = hasRail && !railDrawer && !folded;
  const composeButton = (
    <button className="primary" id="liveWrite" onClick={() => compose()}>
      <Icon name="file-pencil" />
      {tr("Compose", "Redactar")}
    </button>
  );
  // Color, logo and sync belong to one account: the chosen one, or the only one.
  const tuned = restore ? single : account;
  const railTop = (
    <>
      {!railDrawer && composeButton}
      {nav && (
        <WorkspaceHome
          go={go}
          t={tr}
          view={view}
          imap={folders.on}
          all={available.length > 1 && !draft ? () => choose("*") : undefined}
        />
      )}
    </>
  );
  const links = nav && <WorkspaceLinks {...nav} />;
  const rail = !folders.on ? (
    <nav className="folderRail">
      {railTop}
      {links}
    </nav>
  ) : (
    <FolderRail
      outside={outside}
      workspace={links}
      filters={() => {
        setDrawer(false);
        filterFor({ initial: folders.id });
      }}
      top={railTop}
      state={folders}
      scope={scope}
      color={color}
      all={() => {
        setDrawer(false);
        folders.home();
        filter("");
        browse(undefined);
        search("");
        clear();
      }}
      tr={tr}
    />
  );
  useEffect(() => {
    if (!selected || narrow || claraSingle) expand(false);
  }, [!!selected, narrow, claraSingle]);
  useEffect(() => setOptions(false), [scope]);
  const reading = expanded && !!selected && !narrow;
  useEffect(() => {
    if (!reading) return;
    const back = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector("dialog[open],.liveEditor") &&
        !(e.target as Element)?.closest?.(
          "input,textarea,select,[contenteditable]",
        )
      )
        expand(false);
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, [reading]);
  const toggleLabel = folded
    ? tr("Show folders", "Mostrar carpetas")
    : tr("Hide folders", "Ocultar carpetas");
  const readLabel = reading
    ? tr("Restore panels", "Restaurar paneles")
    : tr("Expand message", "Ampliar lectura");
  const prefLabel = tr(
    "Account color, logo and sync",
    "Color, logo y sincronización de la cuenta",
  );
  const folderButton = railDrawer && hasRail && (
    <button className="showFolders" onClick={() => setDrawer(true)}>
      <Folders size={16} />
      {tr("Folders", "Carpetas")}
    </button>
  );
  const locale = tr("en-US", "es-ES");
  const heading = (r?: Row) => {
    if (!r) return "";
    const g = dayGroup(r.date, now, locale);
    return (
      {
        today: tr("Today", "Hoy"),
        yesterday: tr("Yesterday", "Ayer"),
        week: tr("Past week", "Última semana"),
      }[g] ?? g
    );
  };
  const all = tr("All accounts", "Todas las cuentas");
  const targets = (account ? [account] : accounts).map((a) => a.id);
  const last = Math.max(0, ...targets.map((id) => box?.windows[id]?.at || 0));
  const refreshButton = (
    <button
      aria-label={tr("Sync mail", "Sincronizar correo")}
      title={tr("Sync mail", "Sincronizar correo")}
      className="syncMail"
      aria-busy={syncing || !!folders.pending}
      disabled={syncing || !!folders.pending || !targets.length}
      onClick={() => {
        if (folders.multi) void folders.find(folders.multi.filters);
        else if (folders.page) {
          void folders.visit(folders.folder, folders.page.filters);
          folders.recount(folders.page.id);
          return;
        }
        if (previous) {
          browse(undefined);
          clear();
        }
        void refresh(targets).then(() =>
          accounts
            .filter((a) => a.kind === "imap" && targets.includes(a.id))
            .forEach((a) => {
              if (!folders.trees[a.id]?.folders) void folders.list(a.id);
              else folders.recount(a.id);
            }),
        );
      }}
    >
      <Icon name="refresh" />
    </button>
  );
  const searchField = (
    <label className="liveFind">
      <Icon name="search" />
      <input
        type="search"
        placeholder={tr(
          folders.on
            ? "Search · Enter for all mail"
            : "Search sender or subject",
          folders.on
            ? "Buscar · Intro para todo el correo"
            : "Buscar remitente o asunto",
        )}
        aria-label={tr("Search mail", "Buscar correo")}
        value={query}
        onChange={(e) => {
          search(e.target.value);
          clear();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !folders.on || !query.trim()) return;
          e.preventDefault();
          void folders.find({ text: query.trim() });
        }}
      />
    </label>
  );
  const content = (
    <div
      className={
        "liveMail" +
        (selected ? " liveReading" : "") +
        (single ? " tintedMail" : "")
      }
      data-look={single ? mailboxAppearance(single.id) : undefined}
      style={
        single
          ? ({ "--mailbox": color(single) } as React.CSSProperties)
          : undefined
      }
    >
      {downloads.messages}
      {image && (
        <AttachmentImage
          tr={tr}
          file={image}
          close={() => showImage(undefined)}
          save={() => downloads.save(image.blob, image.name)}
        />
      )}
      <div className="liveBar">
        {!railDrawer && hasRail && !reading && (
          <button
            className="toggleRail"
            title={toggleLabel}
            aria-label={toggleLabel}
            aria-expanded={!folded}
            onClick={() => {
              fold(!folded);
              localStorage.setItem("mail.hideFolders", folded ? "0" : "1");
            }}
          >
            {folded ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        )}
        {brand}
        {owner && <strong className="spaceCrumb">{titles(tr)[view]}</strong>}
        {restore && available.length > 0 && (
          <label className="liveScope accountPicker">
            {owner && <MailboxMark id={owner.id} color={color(owner)} />}
            <select
              aria-label={tr("Active mailbox", "Cuenta activa")}
              value={owner?.id ?? "*"}
              disabled={!!draft}
              onChange={(e) => choose(e.target.value)}
            >
              {available.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.address}
                </option>
              ))}
              {available.length > 1 && <option value="*">{all}</option>}
            </select>
          </label>
        )}
        {!restore && (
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
                title={a.address + " · " + (a.host || a.kind)}
                aria-pressed={scope === a.id}
                onClick={() => {
                  folders.home();
                  filter(a.id);
                  browse(undefined);
                  clear();
                }}
              >
                <MailboxMark id={a.id} color={color(a)} />
                <span>{a.address}</span>
              </button>
            ))}
          </div>
        )}
        <div className="liveTools">
          {folderButton}
          {restore && !!senders.length && (
            <DraftList
              senders={senders}
              tr={tr}
              open={(v) => {
                if (
                  v.readOnly ||
                  !openDraft(
                    { initial: v, accounts: senders },
                    () =>
                      note(
                        tr("Reopen the draft", "Vuelve a abrir el borrador"),
                      ),
                    afterCompose,
                  )
                )
                  write(v);
              }}
            />
          )}
          {restore && (
            <Commands
              find={() => {
                go("mail");
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLInputElement>(
                      ".liveFind input,.searchHead input",
                    )
                    ?.focus(),
                );
              }}
              tr={tr}
              compose={() => compose()}
              letters={senders.length ? () => writeMany({}) : undefined}
              act={(what) => {
                if (what === "move") {
                  movable(picked.length ? picked : selected ? [selected] : []);
                  return;
                }
                if (what === "reply") {
                  if (body && selected && folders.role !== "drafts")
                    compose("reply");
                } else
                  perform(
                    folders,
                    picked.length ? picked : selected ? [selected] : [],
                    what,
                    tr,
                  );
              }}
            />
          )}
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
          {restore && nav && !narrow && view === "mail" && (
            <button
              className="agentLaunch agendaLaunch"
              aria-pressed={dayOpen}
              title={tr("Today's agenda", "Agenda de hoy")}
              aria-label={tr("Today's agenda", "Agenda de hoy")}
              onClick={() => showToday(!dayOpen)}
            >
              <CalendarDays size={17} />
            </button>
          )}
          {restore && <ClaraStatus tr={tr} />}
          <button
            className="agentLaunch"
            aria-expanded={docked}
            disabled={!accounts.length || unified}
            title={
              unified
                ? tr(
                    "Select a mailbox to use Clara",
                    "Elige una cuenta para usar Clara",
                  )
                : undefined
            }
            onClick={toggleClara}
          >
            <Icon name="sparkles" />
            Clara
          </button>
          {refreshButton}
          {controls}
          {!railInline && composeButton}
        </div>
      </div>
      <CopyFull
        state={copy.state}
        tr={tr}
        saved={copy.set}
        open={() => storage?.()}
      />
      <MoveMail s={folders} tr={tr} />
      <DeleteReview state={folders} tr={tr} />
      {filtersFor && (
        <MailFilters
          {...filtersFor}
          automations={(id) => {
            filterFor(undefined);
            if (owner?.id === id) go("automation");
            else {
              sessionStorage.setItem("mail.openAutomation", id);
              choose(id);
            }
          }}
          locked={owner?.id}
          privateList={privateList}
          tr={tr}
          close={() => {
            filterFor(undefined);
            for (const a of accounts)
              if (a.kind === "imap") void folders.list(a.id);
            void refresh([], false, true);
          }}
        />
      )}
      {context && (
        <Panel
          cls="messageMenu"
          point={context}
          title={context.row.from}
          close={() => setContext(undefined)}
        >
          <button
            onClick={() => {
              const row = context.row;
              setContext(undefined);
              if (selected === row && body) compose("reply");
              else {
                reviewReply({ key: key(row), text: "" });
                void load(row);
              }
            }}
          >
            {tr("Reply", "Responder")}
          </button>
          <div
            onClick={(e) => {
              if ((e.target as Element).closest("button"))
                setContext(undefined);
            }}
          >
            <MailTools
              state={folders}
              rows={selectedRows(context.row)}
              tr={tr}
            />
          </div>
          {makeFilter(context.row)}
        </Panel>
      )}
      {message && !folders.toast && (
        <div className="liveNotice" role="status">
          {message}
          <button onClick={() => note("")} aria-label={tr("Dismiss", "Cerrar")}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {folders.toast && (
        <div className="liveNotice undoNotice" role="status">
          {folders.toast.text}
          {folders.toast.undo.length > 0 && (
            <button
              title="Ctrl + Z"
              aria-keyshortcuts="Control+z Meta+z"
              onClick={() => void folders.reverse()}
            >
              {tr("Undo", "Deshacer")}
            </button>
          )}
          <button
            onClick={folders.dismiss}
            aria-label={tr("Dismiss", "Cerrar")}
          >
            <Icon name="x" />
          </button>
        </div>
      )}
      <div
        className={
          "mailSplit" +
          (docked ? " hasClara" : "") +
          (dayOpen ? " hasDay" : "") +
          (spread ? " claraSpread" + (railInline ? "" : " noRail") : "")
        }
      >
        {local && !saved ? (
          <div className="liveEmpty" role="status">
            <img width="52" src="/brand/inbox.svg" alt="" />
            {!syncing && message ? (
              <button
                className="outline"
                onClick={() => void refresh([], true)}
              >
                {tr("Retry", "Reintentar")}
              </button>
            ) : (
              tr("Opening mail…", "Abriendo correo…")
            )}
          </div>
        ) : !accounts.length ? (
          <div className="liveEmpty glass">
            <img width="74" src="/brand/inbox.svg" alt="" />
            <h2>{tr("Bring your inboxes together", "Reúne tus bandejas")}</h2>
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
          <div
            className={
              "livePanes glass" +
              (outside ? " inSpace" : "") +
              (hasRail && (narrow || (!railDrawer && !folded))
                ? " withRail"
                : "") +
              (claraSingle ? " claraSingle" : "") +
              (reading ? " focusReader" : "")
            }
          >
            {hasRail &&
              (!railDrawer
                ? !folded && rail
                : drawer && (
                    <Panel
                      title={tr("Folders", "Carpetas")}
                      cls="folderDrawer"
                      close={() => setDrawer(false)}
                    >
                      {rail}
                    </Panel>
                  ))}
            {spread ? null : outside && nav ? (
              view === "home" ? (
                <CommandCenter
                  {...nav}
                  rows={rows}
                  privateList={privateList}
                  open={(r) => {
                    folders.home();
                    void load(r, undefined, true);
                  }}
                  ask={(text) => {
                    start((v) => ({ text, n: v.n + 1, fresh: true }));
                    fill(true);
                    workspace(true);
                    minimize(false);
                  }}
                  resume={
                    desk
                      ? () => {
                          fill(true);
                          minimize(false);
                        }
                      : undefined
                  }
                  create={(p) => {
                    go("automation");
                    template(p);
                  }}
                />
              ) : view === "calendar" ? (
                <AgendaSpace
                  tr={tr}
                  accounts={available}
                  me={owner?.address}
                  goal={goal}
                  openMail={openSource}
                  ask={askClara}
                />
              ) : (
                <div className="spaceCanvas">
                  <div className="spaceStudio desk">
                    <h2>{titles(tr)[view]}</h2>
                    <p>{owner?.address}</p>
                    {view === "integrations" ? (
                      <div className="claraPane integrationHub">
                        <div className="deskLine">
                          <button
                            className="outline"
                            onClick={() => go("mail")}
                          >
                            {tr("Back to mail", "Volver al correo")}
                          </button>
                          <button className="outline" onClick={setup}>
                            {tr("Manage accounts", "Gestionar cuentas")}
                          </button>
                        </div>
                        <p>
                          {tr(
                            "Connect services for Clara, and use your mail from other AIs. It is the same as in Settings, AI.",
                            "Conecta servicios para Clara y usa tu correo desde otras IA. Es lo mismo que en Ajustes, IA.",
                          )}
                        </p>
                        <ClaraTools tr={tr} />
                        <ClaraConnect tr={tr} accounts={available} />
                      </div>
                    ) : owner?.kind === "imap" ? (
                      <Studio
                        {...deskProps}
                        key={owner.id + view}
                        id={owner.id}
                        preset={preset}
                        initialTab={
                          view === "activity" ? 2 : view === "approval" ? 1 : 0
                        }
                        chat={(text) => {
                          start((v) => ({ text, n: v.n + 1, fresh: false }));
                          workspace(true);
                          minimize(false);
                        }}
                      />
                    ) : (
                      <p>
                        {tr(
                          "Persistent automations require an IMAP mailbox.",
                          "Las automatizaciones persistentes requieren una cuenta IMAP.",
                        )}
                      </p>
                    )}
                  </div>
                </div>
              )
            ) : (
              <>
                <div className="liveIndex">
                  {folders.on && (!account || account.kind === "imap") ? (
                    <SearchMail
                      key={folders.id}
                      state={folders}
                      tr={tr}
                      field={searchField}
                    />
                  ) : (
                    searchField
                  )}
                  {folders.on && (
                    <div className="folderHead">
                      <input
                        type="checkbox"
                        aria-label={tr("Select all", "Seleccionar todo")}
                        disabled={!visible.length}
                        checked={
                          !!visible.length && picked.length === visible.length
                        }
                        ref={(el) => {
                          if (el)
                            el.indeterminate =
                              picked.length > 0 &&
                              picked.length < visible.length;
                        }}
                        onChange={(e) =>
                          folders.check(
                            e.target.checked ? visible.map(key) : [],
                          )
                        }
                      />
                      {picked.length ? (
                        <>
                          <b>{picked.length}</b>
                          <MailTools state={folders} rows={picked} tr={tr} />
                        </>
                      ) : (
                        <>
                          <strong title={folders.title}>{folders.title}</strong>
                          {folders.page?.total !== undefined && (
                            <small>{folders.page.total}</small>
                          )}
                          {folders.id &&
                            visible.some((r) => r.unread) &&
                            !Object.keys(folders.page?.filters ?? {})
                              .length && (
                              <button
                                disabled={folders.working}
                                onClick={() => void folders.whole("seen")}
                              >
                                {tr("Mark all read", "Marcar todo leído")}
                              </button>
                            )}
                          {["trash", "junk"].includes(folders.role) &&
                            !!folders.page?.total &&
                            !Object.keys(folders.page.filters).length && (
                              <button
                                disabled={folders.working}
                                onClick={() =>
                                  folders.reviewDeletion({
                                    page: folders.page!,
                                  })
                                }
                              >
                                {tr("Empty", "Vaciar")}
                              </button>
                            )}
                        </>
                      )}
                      {tuned && !picked.length && (
                        <button
                          className="mailOptions"
                          title={prefLabel}
                          aria-label={prefLabel}
                          aria-expanded={options}
                          onClick={() => setOptions(!options)}
                        >
                          <Palette size={16} />
                          <span>{tr("Customize", "Personalizar")}</span>
                        </button>
                      )}
                    </div>
                  )}
                  {tuned && (!folders.on || options) && (
                    <div className="livePrefs">
                      <MailboxColor
                        tr={tr}
                        address={tuned.address}
                        value={color(tuned)}
                        onChange={(hex) => change(tuned.id, hex)}
                      />
                      {restore && (
                        <MailboxLogo key={tuned.id} id={tuned.id} tr={tr} />
                      )}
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
                            checked={auto.includes(tuned.id)}
                            onChange={async (e) => {
                              const enabled = e.target.checked;
                              if (restore && tuned.kind === "imap") {
                                try {
                                  await request("sync-preference", {
                                    id: tuned.id,
                                    enabled,
                                  });
                                } catch (error) {
                                  note(reason(error, tr));
                                  return;
                                }
                                localStorage.removeItem(
                                  "manualSync:" + tuned.id,
                                );
                              }
                              enable(
                                enabled
                                  ? [...auto, tuned.id]
                                  : auto.filter((x) => x !== tuned.id),
                              );
                            }}
                          />
                          {tr("Automatic sync", "Sincronización automática")}
                        </label>
                      )}
                    </div>
                  )}
                  <div
                    className={"liveRows" + (folders.pending ? " waiting" : "")}
                    aria-busy={!!folders.pending}
                    key={
                      (folders.page?.spot ?? (folders.multi ? "multi" : "")) +
                      (page?.rows[0]?.id ?? "recent")
                    }
                  >
                    {folders.pending && (
                      <p role="status">{tr("Loading…", "Cargando…")}</p>
                    )}
                    {folders.checking &&
                      (folders.multi || folders.page?.filters.text) && (
                        <p className="stillLooking" role="status">
                          {tr(
                            "From this computer. Checking the server…",
                            "De tu PC. Buscando también en el servidor…",
                          )}
                        </p>
                      )}
                    {folders.page && folders.role === "drafts" && (
                      <LocalDrafts
                        senders={senders}
                        tr={tr}
                        open={(v) => {
                          if (
                            !openDraft(
                              { initial: v, accounts: senders },
                              () => write(v),
                              note,
                            )
                          )
                            write(v);
                        }}
                      />
                    )}
                    {previous && (folders.folder === "INBOX" || page) && (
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
                    {visible.map((r, i) => (
                      <Fragment key={key(r)}>
                        {restore && heading(r) !== heading(visible[i - 1]) && (
                          <h3 className="dayGroup">{heading(r)}</h3>
                        )}
                        <div
                          className="messageLine"
                          draggable={folders.on && r.a.kind === "imap"}
                          onDragStart={(e) => {
                            folders.drag.current = selectedRows(r);
                            e.dataTransfer.setData(
                              "application/x-iclare",
                              "move",
                            );
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => {
                            folders.drag.current = [];
                          }}
                          onContextMenu={(e) => {
                            if (folders.on && r.a.kind === "imap") {
                              e.preventDefault();
                              setContext({
                                row: r,
                                x: e.clientX,
                                y: e.clientY,
                              });
                            }
                          }}
                        >
                          {folders.on && r.a.kind === "imap" && (
                            <input
                              aria-label={
                                tr("Select ", "Seleccionar ") + r.from
                              }
                              type="checkbox"
                              checked={folders.checked.includes(key(r))}
                              onChange={(e) => {
                                const start = visible.findIndex(
                                    (m) => key(m) === anchor.current,
                                  ),
                                  end = visible.indexOf(r);
                                const keys =
                                  (e.nativeEvent as MouseEvent).shiftKey &&
                                  start >= 0
                                    ? visible
                                        .slice(
                                          Math.min(start, end),
                                          Math.max(start, end) + 1,
                                        )
                                        .map(key)
                                    : [key(r)];
                                anchor.current = key(r);
                                folders.check(
                                  e.target.checked
                                    ? [
                                        ...new Set([
                                          ...folders.checked,
                                          ...keys,
                                        ]),
                                      ]
                                    : folders.checked.filter(
                                        (x) => !keys.includes(x),
                                      ),
                                );
                              }}
                            />
                          )}
                          {restore ? (
                            <>
                              <MailRow
                                row={r}
                                tr={tr}
                                color={color(r.a)}
                                active={key(r) === active}
                                outgoing={outgoing}
                                hidden={privateList}
                                owner={
                                  accounts.length > 1 &&
                                  (!account || !!folders.multi)
                                }
                                date={date}
                                open={() => void load(r)}
                              />
                              {folders.on &&
                                r.a.kind === "imap" &&
                                !picked.length && (
                                  <RowTools state={folders} row={r} tr={tr} />
                                )}
                            </>
                          ) : (
                            <button
                              className={
                                "liveRow" + (r.unread ? " unread" : "")
                              }
                              style={{ borderInlineStartColor: color(r.a) }}
                              key={key(r)}
                              aria-pressed={key(r) === active}
                              onClick={() => load(r)}
                            >
                              <Avatar name={r.from || "?"} />
                              <span>
                                <b>
                                  {outgoing
                                    ? tr("To: ", "Para: ") + (r.to || "—")
                                    : r.from || "—"}
                                </b>
                                <span>
                                  {privateList
                                    ? tr("Subject hidden", "Asunto oculto")
                                    : r.subject ||
                                      tr("No subject", "Sin asunto")}
                                </span>
                                {!privateList && r.snippet && (
                                  <small className="snippet">{r.snippet}</small>
                                )}
                                <small>
                                  {(!account || folders.multi) && (
                                    <>
                                      <i style={{ background: color(r.a) }} />
                                      {r.a.address}
                                    </>
                                  )}
                                  {r.flagged && " ★"}
                                  {r.follow &&
                                    " · " + tr("Follow-up", "Seguimiento")}
                                  {!privateList &&
                                    r.automationLabels?.map(
                                      (label) => " · " + label,
                                    )}
                                </small>
                              </span>
                              <time title={date(r.date, true)}>
                                {date(r.date)}{" "}
                                {r.hasFile && (
                                  <Paperclip
                                    size={14}
                                    aria-label={tr("Attachment", "Adjunto")}
                                  />
                                )}
                                {r.unread && (
                                  <i aria-label={tr("Unread", "No leído")} />
                                )}
                              </time>
                            </button>
                          )}
                        </div>
                      </Fragment>
                    ))}
                    {local &&
                      ((pageOwner?.kind === "imap" && current?.hasMore) ||
                        folders.multi?.pages.some((p) => p.hasMore)) && (
                        <button
                          className="historyPage"
                          disabled={paging || !!folders.pending}
                          onClick={older}
                        >
                          {paging
                            ? tr("Loading…", "Cargando…")
                            : tr("Older messages", "Mensajes anteriores")}
                        </button>
                      )}
                    {!visible.length && !folders.pending && (
                      <p>
                        {query ||
                        folders.multi ||
                        Object.keys(folders.page?.filters ?? {}).length
                          ? tr(
                              "No matches in this list",
                              "Sin resultados en esta lista",
                            )
                          : syncing
                            ? tr("Loading messages…", "Cargando correos…")
                            : folders.page
                              ? tr(
                                  "This folder is empty.",
                                  "Esta carpeta está vacía.",
                                )
                              : tr(
                                  "No messages. Sync to check.",
                                  "Sin mensajes. Sincroniza para comprobar.",
                                )}
                      </p>
                    )}
                  </div>
                  <div className="liveFoot">
                    <small
                      title={
                        last
                          ? tr("Last sync", "Última sincronización") +
                            " · " +
                            date(last, true)
                          : undefined
                      }
                    >
                      <Icon name="clock" />
                      {last
                        ? (restore
                            ? tr("Updated", "Al día")
                            : tr("Last sync", "Última sincronización")) +
                          " · " +
                          date(last)
                        : tr("No recent sync", "Sin sincronizar")}
                    </small>
                    {restore && (
                      <CopyLine
                        state={copy.state}
                        ids={targets}
                        tr={tr}
                        open={() => storage?.()}
                      />
                    )}
                    <button
                      onClick={addAccount}
                      aria-label={tr("Add account", "Añadir cuenta")}
                    >
                      <Icon name="circle-plus" />
                    </button>
                  </div>
                </div>
                <section className="liveReader" key={active}>
                  {selected && narrow && (
                    <div className="mobileFolders">
                      {folderButton}
                      {restore && (
                        <button
                          className="agentLaunch"
                          aria-expanded={docked}
                          onClick={toggleClara}
                        >
                          <Icon name="sparkles" />
                          Clara
                        </button>
                      )}
                      {refreshButton}
                    </div>
                  )}
                  {!selected ? (
                    <div className="liveEmpty readerEmpty">
                      <img width="68" src="/brand/envelope.svg" alt="" />
                      <h2>{tr("Select a message", "Elige un mensaje")}</h2>
                      <p>
                        {tr(
                          "Open a message to read it here. Remote images stay blocked.",
                          "Abre un mensaje para leerlo aquí. Las imágenes remotas se bloquean.",
                        )}
                      </p>
                      {restore && (
                        <dl className="shortcutHints">
                          {(
                            [
                              [
                                "J K",
                                tr("Next and previous", "Siguiente y anterior"),
                              ],
                              ["R", tr("Reply", "Responder")],
                              ["E", tr("Archive", "Archivar")],
                              ["/", tr("Search", "Buscar")],
                              [
                                "Ctrl K",
                                tr("All commands", "Todos los comandos"),
                              ],
                            ] as const
                          ).map(([k, text]) => (
                            <div key={k}>
                              <dt>
                                {k.split(" ").map((x) => (
                                  <kbd key={x}>{x}</kbd>
                                ))}
                              </dt>
                              <dd>{text}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  ) : (
                    <>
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
                      <MailboxAi mailbox={restore ? selected.a.id : undefined}>
                        <LiveReader
                          privateList={privateList}
                          previewImage={
                            local
                              ? (part) =>
                                  void load(
                                    selected,
                                    part,
                                    false,
                                    undefined,
                                    true,
                                  )
                              : undefined
                          }
                          part={
                            local && selected.a.kind !== "pop"
                              ? (part) => insidePicture(selected, part)
                              : undefined
                          }
                          previewFile={
                            local
                              ? (part, onOpen) =>
                                  void load(selected, part, false, onOpen)
                              : undefined
                          }
                          canAct={folders.on && selected.a.kind === "imap"}
                          onSnooze={() => schedule(true)}
                          onFilter={() =>
                            filterFor({
                              initial: selected.a.id,
                              sender:
                                selected.sender ||
                                (selected.from.includes("@")
                                  ? selected.from
                                  : ""),
                            })
                          }
                          viewButton={
                            !narrow &&
                            !claraSingle &&
                            restore && (
                              <button
                                className="wideRead"
                                title={readLabel}
                                aria-label={readLabel}
                                aria-pressed={reading}
                                onClick={() => expand(!reading)}
                              >
                                {reading ? (
                                  <Minimize2 size={17} />
                                ) : (
                                  <Maximize2 size={17} />
                                )}
                              </button>
                            )
                          }
                          key={active}
                          {...{
                            visible,
                            selected,
                            load,
                            date,
                            clear,
                            senders,
                            body,
                            compose,
                            copies,
                            setup,
                            inline,
                            composer,
                            color,
                            loading,
                            issue,
                            restore,
                            folders,
                            tr,
                            active,
                          }}
                        />
                      </MailboxAi>
                    </>
                  )}
                </section>
              </>
            )}
          </div>
        )}
        {dayOpen && (
          <AgendaSpace
            tr={tr}
            accounts={available}
            me={owner?.address}
            panel
            full={calendarAt}
            openMail={openSource}
            ask={askClara}
            close={() => showToday(false)}
          />
        )}
        {desk && !!owner && (
          <AgentDesk
            key={owner.id}
            launch={launch}
            spread={spread}
            aside={() => go("mail")}
            {...deskProps}
          />
        )}
      </div>
      {quick && (
        <AgendaSpace
          tr={tr}
          accounts={available}
          me={owner?.address}
          quick
          goal={quick}
          openMail={openSource}
          close={() => edit(undefined)}
        />
      )}
      {restore && nav && <AgendaAlerts tr={tr} privateList={privateList} />}
      {letters && !!senders.length && (
        <MailboxAi mailbox={senders[0].aiInbox}>
          <Suspense>
            <Letters
              tr={tr}
              senders={senders}
              start={letters}
              close={() => writeMany(undefined)}
            />
          </Suspense>
        </MailboxAi>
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
            folders.home();
            void load(row, undefined, true);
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
            folders.home();
            void load(row, undefined, true);
          }}
        />
      )}
      {draft && !inline && !moving && composer}
    </div>
  );
  return <MailboxAi mailbox={owner?.id}>{content}</MailboxAi>;
}
