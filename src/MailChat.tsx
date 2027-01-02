// SPDX-License-Identifier: Apache-2.0
import { back, dayOf, spanIn, validSpan, type Span } from "./periods";
import type { LetterStart } from "./Letters";
import { readPeople, withoutPeople } from "./people";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  History,
  ListChecks,
  CalendarDays,
  MailOpen,
  Inbox,
  CalendarClock,
  Info,
  Trash2,
  ArrowUp,
  Check,
  FolderInput,
  FolderTree,
  LoaderCircle,
  Plus,
  Reply,
  Send,
  Square,
  ShieldQuestion,
  CircleAlert,
  X,
  Wrench,
  Undo2,
  ChevronDown,
} from "lucide-react";
import { useAi, errorText, type Tr } from "./AiSession";
import {
  groups,
  readItems,
  readTurn,
  type Find,
  type Letter,
  type Turn,
  type Group,
  type Range,
} from "./agent-contract";
import { isProvider, names, type ProviderId } from "./ai-contract";
import type { Brief } from "./assistant";
import { Dictation } from "./Dictation";
import { claraAuto } from "./ClaraSettings";
import { aiReach } from "./ai-reach";
import type { AiPart } from "./AiCenter";
import { request, type Account, type Header } from "./MailConnections";
import {
  agenda,
  agendaAuto,
  OfferCard,
  offerFrom,
  type Agenda,
} from "./agenda";
import { spokenReminder } from "./date-hints";
import { addDays, here, localDay, momentOf, readDay } from "./moments";
import {
  agendaText,
  always,
  batches,
  byNumbers,
  excerpt,
  history,
  inRange,
  kitOf,
  kitText,
  lastMail,
  mailKey,
  mailList,
  newTalk,
  numberOf,
  mailRef,
  offerOf,
  pairs,
  planOf,
  type Link,
  type Mail,
  type Offer,
  type Person,
  type Piece,
  type Plan,
  type Said,
  type Shelf,
  type Step,
  type Tool,
} from "./mail-chat";
import { lookNow } from "./ReadyMail";
import "./mail-chat.css";
import { folderLabel } from "./mail-tools";
import { ChatHistory, type Past } from "./ChatHistory";
import { ClaraAnswer } from "./ClaraAnswer";
import { spoken } from "./transcript";
type Row = Header & { a: Account; epoch: string; folder?: string };
type Found = {
  id: string;
  account: string;
  folder: string;
  from: string;
  address?: string;
  subject: string;
  date: string | null;
  unread: boolean;
};
type Done = {
  actions: {
    action: string;
    can_undo: boolean;
    incomplete?: boolean;
    status: string;
  }[];
};
export const scopedTool =
  (scope: string) =>
  <T,>(name: string, args: object) =>
    request<T>("tools", { scope, tool: name, args });
type Props = {
  tr: Tr;
  rows: Row[];
  current?: Opened;
  /** A question from another part of the app. Each object is asked once. */
  handed?: { text: string; fresh?: boolean };
  open: (
    id: string,
    msg: string,
    epoch: string,
    text?: string,
    place?: { folder: string; subject: string },
  ) => void;
  /** Account on screen, for folders and filters without a clear owner. */
  mailbox: Account;
  /** Folders or messages changed. */
  changed: () => void;
  /** A repeated task is created and reviewed as an agent. */
  automate: (text: string) => void;
  filters?: (id: string, rule?: string) => void;
  /** Opens the AI settings. */
  settings: (part?: AiPart) => void;
  /** A pasted list of people, and what to tell them. */
  letters?: (start: LetterStart) => void;
  /** False while Clara is minimized. */
  visible?: boolean;
};
type Ask = {
  title: string;
  detail: string;
  action: string;
  answer: (yes: boolean) => void;
};
type Thread = ReturnType<typeof newTalk> & {
  key: string;
  input: string;
  at: number;
  /** The name in the history. Until it has one, its first words. */
  title?: string;
  pinned?: boolean;
  /** Saved, but its text has not been read yet. */
  closed?: boolean;
  /** What the disk already has, so only the rest is written. */
  saved: string[];
  /** The stored version this window knows. Zero is not stored yet. */
  rev: number;
  /** Another window changed or deleted it. Nothing is written until decided. */
  apart?: boolean;
};
const nameOf = (c: Thread) =>
  c.title ?? (c.said[0]?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
const fresh = (): Thread => ({
  ...newTalk(),
  key: crypto.randomUUID(),
  input: "",
  at: Date.now(),
  saved: [],
  rev: 0,
});
type Book = {
  items: Thread[];
  selected: Thread;
  loaded: boolean;
  writes: Promise<void>;
  /** The latest conversation asked for. An earlier answer is ignored. */
  opening: number;
  /** What Clara does now. It goes on while another window is on screen. */
  work?: { label: string; done?: number; all?: number };
  ask?: Ask;
  problem?: { text: string; again?: () => void; setup?: boolean };
  control: { current?: AbortController };
  latest: { current: Row[] };
  changed: { current: () => void };
  /** Its conversation is on screen. Otherwise the result is announced. */
  visible: boolean;
  news?: "done" | "problem";
};
const conversations = new Map<string, Book>();
const watchers = new Set<() => void>();
const announce = () => watchers.forEach((see) => see());
function useClaraNews() {
  const [, redraw] = useState(0);
  useEffect(() => {
    const see = () => redraw((n) => n + 1);
    watchers.add(see);
    see();
    return () => void watchers.delete(see);
  }, []);
}
function halt(book: Book) {
  book.control.current?.abort();
  book.ask?.answer(false);
}
let wanted: string | undefined;
/** The account whose conversation was asked for from anywhere in the app. */
export const claraWanted = () => wanted;
export const claraShown = () => {
  wanted = undefined;
};
/** Above everything: what Clara is doing, with its stop, and when she ends. */
export function ClaraStatus({ tr: t }: { tr: Tr }) {
  useClaraNews();
  const busy = [...conversations].filter(([, b]) => b.work || b.ask);
  const [id, book] =
    busy.find(([, b]) => b.ask) ??
    busy[0] ??
    [...conversations].find(([, b]) => b.news) ??
    [];
  // The live region stays in the page, so that a change in it is read aloud.
  return (
    <span className="claraStatus" role="status">
      {id && book && !(book.visible && book.ask) && (
        <>
          <button
            type="button"
            className="claraNews"
            data-news={book.work || book.ask ? undefined : book.news}
            title={t("Open the conversation", "Abrir la conversación")}
            onClick={() => {
              wanted = id;
              book.news = undefined;
              announce();
              window.dispatchEvent(new Event("iclare-clara"));
            }}
          >
            {book.ask ? (
              <ShieldQuestion />
            ) : book.work ? (
              <LoaderCircle className="spin" />
            ) : book.news === "done" ? (
              <Check />
            ) : (
              <CircleAlert />
            )}
            <span>
              {book.ask
                ? t("Clara needs your answer", "Clara necesita tu respuesta")
                : book.work
                  ? t("Clara is working", "Clara está trabajando") +
                    (busy.length > 1 ? " · " + busy.length : "")
                  : book.news === "done"
                    ? t("Clara finished", "Clara terminó")
                    : t("Clara could not finish", "Clara no pudo terminar")}
            </span>
          </button>
          <button
            type="button"
            aria-label={
              book.work || book.ask
                ? t("Stop Clara", "Detener a Clara")
                : t("Dismiss", "Quitar aviso")
            }
            title={
              book.work || book.ask
                ? t("Stop Clara", "Detener a Clara")
                : t("Dismiss", "Quitar aviso")
            }
            onClick={() => {
              if (book.work || book.ask) halt(book);
              else book.news = undefined;
              announce();
            }}
          >
            {book.work || book.ask ? <Square /> : <X />}
          </button>
        </>
      )}
    </span>
  );
}
function bookFor(id: string) {
  let book = conversations.get(id);
  if (!book) {
    const first = fresh();
    book = {
      items: [first],
      selected: first,
      loaded: false,
      writes: Promise.resolve(),
      opening: 0,
      control: {},
      latest: { current: [] },
      changed: { current: () => {} },
      visible: false,
    };
    conversations.set(id, book);
  }
  return book;
}
export function pendingChats(id: string) {
  return (
    conversations
      .get(id)
      ?.items.reduce(
        (n, c) => n + c.said.filter((s) => s.plan?.state === "ask").length,
        0,
      ) ?? 0
  );
}
export function retainChats(ids: string[]) {
  for (const key of [...conversations.keys()])
    if (!ids.includes(key)) clearChats(key);
}
export function clearChats(id: string) {
  const book = conversations.get(id);
  if (!book) return;
  conversations.delete(id);
  halt(book);
  announce();
}
/** Cards of a group shown at first. */
const few = 3;
const perRequest = 10;
const most = 100;
/** What went wrong with another service, in the person's words. */
export function linkTrouble(code: string, t: Tr) {
  switch (code.slice(5)) {
    case "sign":
      return t(
        "That service asks you to sign in again: Settings, AI, Tools.",
        "Ese servicio pide que vuelvas a entrar: Ajustes, IA, Herramientas.",
      );
    case "key":
      return t(
        "The service did not accept the key.",
        "El servicio no aceptó la clave.",
      );
    case "denied":
      return t(
        "The service did not allow it. Check your permissions there.",
        "El servicio no lo permitió. Revisa tus permisos allí.",
      );
    case "auth":
      return t(
        "The service's sign-in is not safe or did not finish. Try again.",
        "El inicio de sesión del servicio no es seguro o no terminó. Inténtalo de nuevo.",
      );
    case "address":
      return t(
        "Check the address. It must start with https://",
        "Revisa la dirección. Debe empezar por https://",
      );
    case "missing":
      return t(
        "That program is not installed on this computer. Write its full path.",
        "Ese programa no está instalado en este equipo. Escribe su ruta completa.",
      );
    case "signs":
      return t(
        "The command has signs that are not allowed.",
        "El comando tiene signos que no se permiten.",
      );
    case "invalid":
      return t("Check the data.", "Revisa los datos.");
    case "many":
      return t("You can connect up to 20.", "Puedes conectar hasta 20.");
    case "busy":
      return t(
        "The service is busy. Try again in a moment.",
        "El servicio está ocupado. Inténtalo en un momento.",
      );
    case "timeout":
      return t(
        "The service took too long. Check there before repeating.",
        "El servicio tardó demasiado. Mira allí antes de repetirlo.",
      );
    case "unknown":
      return t(
        "That tool is no longer available.",
        "Esa herramienta ya no está disponible.",
      );
    case "offline":
    case "closed":
      return t(
        "The service does not answer. Check the address and your connection.",
        "El servicio no responde. Revisa la dirección y tu conexión.",
      );
    default:
      return t(
        "That address does not answer like a tool service (MCP).",
        "Esa dirección no responde como un servicio de herramientas (MCP).",
      );
  }
}
const fatal = [
  "consent",
  "limit",
  "limited",
  "credential",
  "missing",
  "model",
  "stale",
];
class Stopped extends Error {}
/** The message on screen, and the rest of its conversation. */
export type Opened = { mail: Row; more: Row[] };
export function MailChat({
  filters,
  current,
  tr: t,
  rows,
  handed,
  mailbox,
  changed: onChange,
  open,
  automate,
  settings,
  letters,
  visible = true,
}: Props) {
  const main = mailbox.id;
  const tool = scopedTool(main);
  const book = bookFor(main);
  const talk = book.selected;
  const es = t("en", "es") === "es",
    language = es ? "es" : "en";
  const { profile, invoke } = useAi();
  const provider = profile?.routes?.automation ?? profile?.writer;
  const ready = isProvider(provider);
  const model = ready ? profile!.models[provider] : "";
  const free = provider === "ollamaLocal";
  const engine = ready ? names[provider] + " · " + model : "";
  useClaraNews();
  const refresh = announce;
  const { work, ask, problem, control, latest } = book;
  const doing = (value: Book["work"]) => {
    book.work = value;
    announce();
  };
  const setAsk = (value?: Ask) => {
    book.ask = value;
    announce();
  };
  const fail = (value: Book["problem"]) => {
    book.problem = value;
    announce();
  };
  // Work that started here ends in whatever window is open by then.
  book.changed.current = onChange;
  const changed = () => book.changed.current();
  useEffect(() => {
    book.visible = visible;
    if (visible && book.news) {
      book.news = undefined;
      announce();
    }
    return () => {
      book.visible = false;
    };
  }, [book, visible]);
  const [past, seePast] = useState(false);
  const [localOnly, warnLocal] = useState(false);
  const [text, type] = useState(talk.input);
  useEffect(() => {
    talk.input = text;
  }, [talk, text]);
  useEffect(() => {
    if (book.loaded || !mailbox.remember) return;
    let live = true;
    void request<{ items: Past[] }>("chats", { id: main, op: "list" })
      .then(({ items }) => {
        if (!live) return;
        addStored(items);
        book.loaded = true;
        refresh();
      })
      .catch(() => {
        if (live) warnLocal(true);
      });
    return () => {
      live = false;
    };
  }, [main]);
  function addStored(items: Past[]) {
    for (const { key, title, at, pinned, rev = 0 } of items)
      if (!book.items.some((i) => i.key === key))
        book.items.push({
          ...fresh(),
          key,
          title,
          at,
          pinned,
          rev,
          closed: true,
        });
  }
  const isChanged = (e: unknown) =>
    e instanceof Error && e.message === "changed";
  /** One write after another, and never after the account was removed. */
  function write(job: () => Promise<void>) {
    if (!mailbox.remember || conversations.get(main) !== book) return;
    book.writes = book.writes
      .then(async () => {
        if (conversations.get(main) === book) await job();
      })
      .catch(() => warnLocal(true));
  }
  /** Still this account's conversations, and this one among them. */
  const held = (thread: Thread) =>
    conversations.get(main) === book && book.items.includes(thread);
  const archive = (op: string, key: string, extra: object = {}) =>
    request<{ rev?: number }>("chats", { id: main, op, key, ...extra });
  /** A name or a pin. The conversation may be gone from another window. */
  function label(key: string, op: "rename" | "pin", extra: object) {
    write(async () => {
      try {
        await archive(op, key, extra);
      } catch (e) {
        if (!isChanged(e)) throw e;
        // Not stored yet, or deleted elsewhere. Only an unread one is dropped.
        book.items = book.items.filter((c) => c.key !== key || !c.closed);
        refresh();
      }
    });
  }
  /** Keeps this window's copy as a new conversation, beside the stored one. */
  function keepApart(thread: Thread) {
    thread.key = crypto.randomUUID();
    thread.saved = [];
    thread.rev = 0;
    thread.apart = false;
    persist(thread);
    refresh();
    write(async () => {
      const { items } = await request<{ items: Past[] }>("chats", {
        id: main,
        op: "list",
      });
      addStored(items);
      refresh();
    });
  }
  /** Writes only what changed. A long conversation is saved whole, in parts. */
  function persist(thread: Thread) {
    if (thread.closed || thread.apart) return;
    const turns = thread.said
      .map((s) => ({
        who: s.who,
        text: spoken(s, {
          tr: t,
          verbs,
          mail: (key) => {
            const m = find(key),
              known = thread.read.get(key);
            return (
              m &&
              [
                m.from || m.sender,
                m.subject,
                known?.summary,
                known?.due && t("Due ", "Para el ") + known.due,
              ]
                .filter(Boolean)
                .join(" · ")
            );
          },
          group: (key) => {
            const known = thread.read.get(key);
            return known && heads[known.group];
          },
        }),
      }))
      .filter((s) => s.text);
    if (!turns.length) return;
    thread.at = Date.now();
    write(async () => {
      if (thread.apart || !held(thread)) return;
      const marks = turns.map((turn) => JSON.stringify(turn));
      const send = async (start: number) => {
        const batch = crypto.randomUUID();
        let from = start;
        while (from < turns.length) {
          let to = from,
            size = 0;
          while (to < turns.length && to - from < 64) {
            size += new Blob([marks[to]]).size;
            if (size > 120000 && to > from) break;
            to++;
          }
          if (!held(thread)) return;
          const { rev } = await archive("save", thread.key, {
            rev: thread.rev,
            from: start,
            turns: turns.slice(from, to),
            batch,
            skip: from - start,
            more: to < turns.length,
          });
          from = to;
          if (to < turns.length) continue;
          thread.rev = rev ?? thread.rev + 1;
          thread.saved = marks;
        }
      };
      const same = marks.findIndex((mark, i) => mark !== thread.saved[i]);
      // Something was taken back at the end: write the last one again.
      const start =
        same >= 0
          ? same
          : thread.saved.length > marks.length
            ? marks.length - 1
            : marks.length;
      await send(start).catch((e) => {
        if (!isChanged(e)) throw e;
        thread.apart = true;
        refresh();
      });
    });
  }
  async function openThread(key: string) {
    const thread = book.items.find((c) => c.key === key);
    if (!thread || work || ask) return;
    const turn = ++book.opening;
    // Something else was opened, started or deleted while it was being read.
    const late = () => turn !== book.opening || !idle.current || !held(thread);
    if (thread.closed)
      try {
        const { turns, rev } = await request<{ turns: Said[]; rev: number }>(
          "chats",
          { id: main, op: "get", key },
        );
        if (late()) return;
        thread.said = turns;
        thread.rev = rev;
        thread.saved = turns.map(({ who, text }) =>
          JSON.stringify({ who, text }),
        );
        thread.closed = false;
      } catch (e) {
        if (late()) return;
        if (isChanged(e)) {
          book.items = book.items.filter((c) => c !== thread);
          fail({
            text: t(
              "That conversation was deleted in another window.",
              "Esa conversación se borró en otra ventana.",
            ),
          });
          return;
        }
        fail({
          text: t(
            "That conversation could not be opened.",
            "No se pudo abrir esa conversación.",
          ),
          again: () => void openThread(key),
        });
        return;
      }
    selectThread(thread);
  }
  function selectThread(thread: Thread) {
    if (work || ask) return;
    book.opening++;
    book.selected = thread;
    book.items = [
      thread,
      ...book.items.filter(
        (i) => i !== thread && (i.input || i.said.length || i.closed),
      ),
    ];
    type(thread.input);
    seePast(false);
    fail(undefined);
    refresh();
  }
  const idle = {
    get current() {
      return !book.work && !book.ask;
    },
  };
  latest.current = rows;
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    const log = end.current?.parentElement,
      last = log?.querySelectorAll<HTMLElement>(".chatTurn");
    const turn = last?.[last.length - 1];
    // A long overview is read from its beginning.
    if (log && turn && !work && !ask && turn.offsetHeight > log.clientHeight)
      turn.scrollIntoView({ block: "start" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [talk.key, talk.said.length, ask, problem, !!work]);
  const asked = useRef<object>(undefined);
  const next = useRef<string>(undefined);
  // Before the one below, so it waits until the new conversation is on screen.
  useEffect(() => {
    const text = next.current;
    next.current = undefined;
    if (text) void send(text);
  }, [talk.key]);
  useEffect(() => {
    if (!handed || handed === asked.current) return;
    asked.current = handed;
    // Clara is busy: the question waits, written, until the person sends it.
    if (work || ask || !ready) {
      type(handed.text);
      return;
    }
    if (handed.fresh && talk.said.length) {
      next.current = handed.text;
      selectThread(fresh());
    } else void send(handed.text);
  }, [handed]);
  const find = (key: string) =>
    latest.current.find((m) => mailKey(m) === key) ??
    (talk.found.get(key) as Row | undefined);
  const everything = () => [
    ...latest.current,
    ...([...talk.found.values()] as Row[]),
  ];
  const auto = claraAuto(main);
  const go = (m: Row, text?: string) =>
    open(m.a.id, m.id, m.epoch, text, {
      folder: m.folder ?? "INBOX",
      subject: m.subject,
    });
  const shelves = useRef<{ at: number; all: Record<string, Shelf[]> }>(
    undefined,
  );
  async function folders() {
    if (shelves.current && Date.now() - shelves.current.at < 60000)
      return shelves.current.all;
    const all: Record<string, Shelf[]> = {};
    for (const a of [mailbox])
      if (a.kind === "imap")
        all[a.id] = await request<{ folders: Shelf[] }>("folder", {
          id: a.id,
          kind: "folders",
        })
          .then((r) => r.folders)
          .catch(() => []);
    shelves.current = { at: Date.now(), all };
    return all;
  }
  /** What went wrong in the mailbox, in the person's language. */
  function trouble(e: unknown) {
    const m = e instanceof Error ? e.message : "";
    if (m.startsWith("link:")) return linkTrouble(m, t);
    if (!m.startsWith("tool:")) return errorText(e, t);
    if (/Sending is not set up/.test(m))
      return t(
        "This account can only receive. Add its outgoing mail in Settings, Accounts.",
        "Esta cuenta solo recibe. Añade su correo saliente en Ajustes, Cuentas.",
      );
    if (/changed|no longer|moved since/.test(m))
      return t(
        "The mailbox changed. Sync it and try again.",
        "La bandeja cambió. Sincroniza y vuelve a intentarlo.",
      );
    if (/connection was lost/.test(m))
      return t(
        "The connection was lost halfway. Check the folder before repeating.",
        "Se cortó la conexión a medias. Revisa la carpeta antes de repetirlo.",
      );
    if (/reached|busy/.test(m))
      return t(
        "The mail server did not answer. Try again.",
        "El servidor de correo no respondió. Inténtalo de nuevo.",
      );
    return t(
      "Your mail server did not accept the change.",
      "Tu servidor de correo no aceptó el cambio.",
    );
  }
  const many = new Set(rows.map((r) => r.a.id)).size > 1;
  function say(s: Said) {
    talk.said.push(s);
    talk.at = Date.now();
    persist(talk);
    refresh();
  }
  /** Shown in the conversation. Nothing is sent before the answer. */
  async function confirmed(title: string, detail: string, action: string) {
    const yes = await new Promise<boolean>((answer) =>
      setAsk({ title, detail, action, answer }),
    );
    setAsk(undefined);
    if (!yes) throw new Stopped();
  }
  const links = useRef<{ at: number; kit: Tool[] }>(undefined);
  /** What the person connected in Settings, AI, Tools. */
  async function toolkit() {
    if (links.current && Date.now() - links.current.at < 10000)
      return links.current.kit;
    const kit = await request<{ items: Link[] }>("links", { op: "list" })
      .then((r) => kitOf(r.items))
      .catch(() => []);
    links.current = { at: Date.now(), kit };
    return kit;
  }
  /** Asked once for each AI provider, unless Settings already settled it. */
  async function permit() {
    const grant = (op: "check" | "allow") =>
      request<{ allowed: boolean }>("permissions", { provider, op });
    if ((await grant("check")).allowed) return;
    await confirmed(
      t("Let ", "¿Permitir que ") +
        names[provider as ProviderId] +
        t(" read your mail to help you?", " lea tu correo para ayudarte?"),
      aiReach(free, t),
      t("Allow", "Permitir"),
    );
    await grant("allow");
  }
  /** Runs one action at a time and turns failures into something readable. */
  async function busy(
    label: string,
    job: (c: AbortController) => Promise<void>,
  ) {
    const c = new AbortController();
    control.current = c;
    fail(undefined);
    book.news = undefined;
    doing({ label });
    let declined = false;
    try {
      await job(c);
    } catch (e) {
      declined = e instanceof Stopped;
      if (!(e instanceof Stopped) && !c.signal.aborted)
        fail({
          text:
            e instanceof Error && ["changed", "expired"].includes(e.message)
              ? t(
                  "The mailbox changed. Sync it and try again.",
                  "La bandeja cambió. Sincroniza y vuelve a intentarlo.",
                )
              : trouble(e),
          again: () => void busy(label, job),
          setup: e instanceof Error && fatal.includes(e.message),
        });
    } finally {
      if (control.current === c) {
        if (!book.visible && !c.signal.aborted && !declined)
          book.news = book.problem ? "problem" : "done";
        doing(undefined);
        // Never takes the cursor from a message being written meanwhile.
        const at = document.activeElement;
        if (!at || at === document.body || at.closest("#claraDock"))
          input.current?.focus();
      }
    }
  }
  async function ai(brief: Omit<Brief, "language">, c: AbortController) {
    const value = await invoke(
      "write",
      { ...brief, language },
      c.signal,
      undefined,
      ["chat", "digest"].includes(brief.task)
        ? undefined
        : { cut: () => (cut.current = true) },
      // This window asks with its own card, before it starts reading.
      false,
    );
    if (c.signal.aborted) throw new Stopped();
    return value;
  }
  const sums = useRef<HTMLDetailsElement>(null);
  const hide = () => sums.current?.removeAttribute("open");
  const cut = useRef(false);
  async function body(m: Row) {
    if (m.a.kind === "pop") return "";
    if (m.a.kind === "imap") {
      const r = await tool<{ messages: { text?: string }[] }>("read_mail", {
        ids: [mailRef(m)],
        max_chars: 24000,
      });
      if (r.messages[0].text === undefined) throw Error("changed");
      return r.messages[0].text;
    }
    const data = await request<{ runs: { text: string }[] }>("open", {
      id: m.a.id,
      message: m.id,
      epoch: m.epoch,
    });
    return data.runs.map((r) => r.text).join("");
  }
  const now = () =>
    new Date().toLocaleDateString(language, { dateStyle: "full" });

  // ---- Overview: read messages in batches and sort them by what they need.
  const spanTitle = (v: Span) => {
    const show = (day: string, less = 0) => {
      const [y, m, d] = day.split("-").map(Number);
      return new Date(y, m - 1, d - less).toLocaleDateString(language, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    };
    return (
      t("From ", "Del ") +
      show(v.since) +
      (v.before
        ? t(" to ", " al ") + show(v.before, 1)
        : t(" to today", " a hoy"))
    );
  };
  /** Every message of the period, page by page, from the mail server. */
  async function gather(v: Span, c: AbortController) {
    const rows: Row[] = [];
    let total = 0,
      cursor: string | undefined;
    do {
      const r = await tool<{
        total: number;
        next_cursor?: string;
        messages: (Found & { automatic?: boolean })[];
      }>("search_mail", {
        folder: "INBOX",
        since: v.since,
        ...(v.before ? { before: v.before } : {}),
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      if (c.signal.aborted) throw new Stopped();
      total = Math.max(total, r.total);
      for (const m of r.messages) {
        const row = rowOf(m);
        if (row && !rows.some((x) => mailKey(x) === mailKey(row)))
          rows.push({ ...row, robot: m.automatic });
      }
      cursor = r.next_cursor;
    } while (cursor && rows.length < 1000);
    for (const row of rows)
      if (!latest.current.some((x) => mailKey(x) === mailKey(row)))
        talk.found.set(mailKey(row), row);
    return { rows, total };
  }
  /** What happened in the period, by topics, from what was read in it. */
  async function story(rows: Row[], v: Span, c: AbortController) {
    doing({ label: t("Putting it together", "Juntando lo importante") });
    const lines: string[] = [];
    let size = 0;
    for (const m of rows) {
      const line = [
        m.date ? dayOf(new Date(m.date)) : "",
        m.from.slice(0, 60),
        m.subject.slice(0, 120),
        talk.read.get(mailKey(m))!.summary,
      ].join(" · ");
      if ((size += line.length + 1) > 23000) break;
      lines.push(line);
    }
    return ai(
      {
        provider: provider as Brief["provider"],
        task: "ask",
        text: es
          ? "Resume este periodo para quien no leyó los correos. Agrupa por temas, como mucho seis, cada uno en una o dos líneas que empiecen por su nombre. Di qué pasó, qué se acordó, importes y fechas. Termina con lo que sigue pendiente. Usa solo estos datos y no cites frases."
          : "Summarize this period for someone who did not read the mail. Group it by topics, at most six, each in one or two lines starting with its name. Say what happened, what was agreed, amounts and dates. End with what is still pending. Use only this data and do not quote sentences.",
        context: lines.join("\n"),
        today: now().slice(0, 60),
      },
      c,
    );
  }
  async function overview(range: Range, c: AbortController, span?: Span) {
    let all: Row[],
      automatic = 0;
    if (span) {
      doing({ label: t("Looking for the mail", "Buscando los correos") });
      const found = (await gather(span, c)).rows;
      // Newsletters and notices would cost the most and say the least.
      all = found.filter((m) => !m.robot);
      automatic = found.length - all.length;
      const fresh = all.filter((m) => !talk.read.has(mailKey(m))).length;
      if (!all.length) {
        say({
          who: "ai",
          text: automatic
            ? t(
                "Only automatic mail arrived in that period.",
                "En ese periodo solo llegaron correos automáticos.",
              )
            : t(
                "There is no mail in that period.",
                "No hay correos en ese periodo.",
              ),
        });
        return;
      }
      if (fresh > 20) {
        const now = Math.min(fresh, most),
          asks = Math.ceil(now / (free ? 3 : perRequest)) + 1;
        await confirmed(
          t("Read ", "¿Leer ") + now + t(" messages?", " correos?"),
          spanTitle(span) +
            ". " +
            t(`There are ${all.length}`, `Hay ${all.length}`) +
            (automatic
              ? t(
                  `, without ${automatic} automatic ones`,
                  `, sin contar ${automatic} automáticos`,
                )
              : "") +
            ". " +
            (free
              ? t(
                  "Your computer reads them. It can take a while.",
                  "Los lee tu equipo. Puede tardar un rato.",
                )
              : t(
                  `It uses about ${asks} requests of your AI.`,
                  `Gasta unas ${asks} solicitudes de tu IA.`,
                )) +
            (fresh > most
              ? t(
                  " Afterwards you can go on with the rest.",
                  " Después puedes seguir con los demás.",
                )
              : ""),
          t("Read them", "Leerlos"),
        );
      }
    } else all = inRange(latest.current, range) as Row[];
    if (
      !all.length &&
      !span &&
      range === "today" &&
      inRange(latest.current, "pending").length
    ) {
      say({
        who: "ai",
        text: t(
          "Nothing new today. I'll check what is still pending from the last days.",
          "Hoy no ha llegado nada nuevo. Miro lo que sigue pendiente de estos días.",
        ),
      });
      return overview("pending", c);
    }
    if (!all.length) {
      say({
        who: "ai",
        text: t("There is no mail there.", "No hay correos ahí."),
      });
      return;
    }
    const unseen = all.filter((m) => !talk.read.has(mailKey(m)));
    const left = free ? Infinity : profile!.daily - profile!.used;
    if (unseen.length && left < 1) throw Error("limit");
    const size = free ? 3 : perRequest;
    const batch = unseen.slice(0, Math.min(most, left * size));
    if (batch.length) {
      await permit();
      let done = 0,
        halt = false,
        stop: unknown;
      doing({
        label: t("Reading your mail", "Leyendo tu correo"),
        done,
        all: batch.length,
      });
      await pairs(
        batches(batch, size),
        async (group) => {
          try {
            const texts: string[] = [];
            for (const m of group) {
              if (c.signal.aborted) return;
              // A message that cannot be opened is still judged by its subject.
              const content = await body(m).catch((e) => {
                if (["changed", "expired"].includes(e.message)) throw e;
                return "";
              });
              texts.push(
                [
                  "[" + numberOf(talk, mailKey(m)) + "]",
                  (es ? "De: " : "From: ") +
                    [m.from, m.sender]
                      .filter(Boolean)
                      .join(" · ")
                      .slice(0, 120),
                  (es ? "Asunto: " : "Subject: ") + m.subject.slice(0, 200),
                  (es ? "Fecha: " : "Date: ") +
                    (m.date ? new Date(m.date).toLocaleString(language) : ""),
                  excerpt(content, free ? 1300 : 1900),
                ].join("\n"),
              );
            }
            const value = JSON.parse(
              await ai(
                {
                  task: "digest",
                  text: es
                    ? "Clasifica y resume estos correos."
                    : "Classify and summarize these messages.",
                  context: texts.join("\n\n").slice(0, 24000),
                  today: now(),
                },
                c,
              ),
            );
            for (const item of readItems(value) ?? []) {
              const [m] = byNumbers(talk, group, [item.id]);
              const { id: _, ...rest } = item;
              if (m) talk.read.set(mailKey(m), rest);
            }
            done += group.length;
            doing({
              label: t("Reading your mail", "Leyendo tu correo"),
              done,
              all: batch.length,
            });
          } catch (e) {
            stop ??= e;
            // The other batches would fail for the same reason.
            if (e instanceof Error && fatal.includes(e.message)) halt = true;
          }
        },
        () => halt || c.signal.aborted,
      );
      const got = batch.filter((m) => talk.read.has(mailKey(m))).length;
      const halted = c.signal.aborted;
      if (!got) {
        if (halted) throw new Stopped();
        throw stop ?? Error("invalid");
      }
      if (got < batch.length && !halted)
        fail({
          text:
            batch.length -
            got +
            t(
              " messages could not be read. ",
              " correos no se pudieron resumir. ",
            ) +
            (stop ? errorText(stop, t) : ""),
          again: () =>
            void busy(t("Preparing", "Preparando"), (x) =>
              overview(range, x, span),
            ),
        });
    }
    const read = all.filter((m) => talk.read.has(mailKey(m)));
    // Trying again completes the previous overview instead of repeating it.
    const last = talk.said.at(-1)?.digest;
    if (
      last?.range === range &&
      JSON.stringify(last.span) === JSON.stringify(span)
    )
      talk.said.pop();
    // Without the overall view, each message is still there.
    const whole =
      span && read.length > 1 && !c.signal.aborted
        ? await story(read, span, c).catch((e) => {
            if (e instanceof Stopped || c.signal.aborted) return "";
            fail({ text: errorText(e, t) });
            return "";
          })
        : "";
    const order = (m: Row) => groups.indexOf(talk.read.get(mailKey(m))!.group);
    say({
      who: "ai",
      text:
        read.length +
        t(
          read.length === 1 ? " message" : " messages",
          read.length === 1 ? " correo" : " correos",
        ) +
        " · " +
        (span ? spanTitle(span) : titles[range]) +
        (whole ? "\n\n" + whole : ""),
      digest: {
        range,
        ...(span ? { span } : {}),
        keys: read.sort((a, b) => order(a) - order(b)).map(mailKey),
        more: all.length - read.length,
      },
    });
  }

  // ---- Conversation.
  async function draft(m: Row, note: string, c: AbortController) {
    const key = mailKey(m);
    const before = [...talk.said].reverse().find((s) => s.draft)?.draft;
    doing({ label: t("Writing the reply", "Redactando la respuesta") });
    cut.current = false;
    const first = m.from.split(/[ ,@]/)[0].slice(0, 120);
    const guide = await request<{ current: { rules: { reply?: string } } }>(
      "replies",
      { id: m.a.id },
    )
      .then((v) => v.current.rules.reply)
      .catch(() => undefined);
    const common = { provider: provider as Brief["provider"], first, guide };
    let value: string;
    if (note && before?.key === key)
      value = await ai(
        {
          ...common,
          task: "revise",
          text: note,
          context: before.text,
          subject: m.subject.slice(0, 300),
          today: now().slice(0, 60),
        },
        c,
      );
    else {
      const original = (m.subject + "\n" + (await body(m))).slice(0, 24000);
      value = await ai(
        {
          ...common,
          ...(note
            ? { task: "write", text: note, context: original }
            : { task: "reply", text: original }),
          subject: m.subject.slice(0, 300),
          today: now().slice(0, 60),
        },
        c,
      );
    }
    say({
      who: "ai",
      text: t(
        "Draft for you to review. Nothing has been sent.",
        "Borrador para que lo revises. No se ha enviado nada.",
      ),
      mails: [key],
      draft: { key, text: value, cut: cut.current },
    });
  }
  function rowOf(m: Found) {
    const [short, epoch, uid] = m.id.split(":");
    if (!mailbox.id.startsWith(short)) return;
    return {
      id: decodeURIComponent(uid),
      epoch,
      from: m.from,
      sender: m.address,
      subject: m.subject,
      date: m.date ? Date.parse(m.date) : null,
      unread: m.unread,
      folder: m.folder,
      a: mailbox,
    };
  }
  /** Looks on the mail server, first in the inbox and then everywhere. */
  async function look(q: Find) {
    const { folder, unread, ...words } = q;
    const args = {
      ...Object.fromEntries(Object.entries(words).filter(([, v]) => v)),
      ...(unread ? { unread } : {}),
      limit: free ? 12 : 40,
    };
    let r = await tool<{ total: number; messages: Found[] }>("search_mail", {
      ...args,
      ...(folder ? { folder } : {}),
    });
    if (!r.messages.length && !folder)
      r = await tool("search_mail", { ...args, folder: "all" });
    const keys: string[] = [];
    for (const m of r.messages) {
      const row = rowOf(m);
      if (!row) continue;
      const key = mailKey(row);
      if (!latest.current.some((x) => mailKey(x) === key))
        talk.found.set(key, row);
      keys.push(key);
    }
    return { total: r.total, keys };
  }
  /** Uses one tool of another service, with permission when it needs it. */
  async function outside(x: Tool, input: Record<string, unknown>) {
    const name = x.from + " · " + x.title;
    if (x.use !== "auto")
      await confirmed(
        t("Use ", "¿Usar ") + name + "?",
        (x.reads
          ? t("It says it only reads. ", "Dice que solo consulta. ")
          : t("It can make changes there. ", "Puede hacer cambios allí. ")) +
          t("This is sent to ", "Esto se envía a ") +
          x.where +
          ":\n" +
          (Object.entries(input)
            .map(
              ([k, v]) =>
                k + ": " + (typeof v === "string" ? v : JSON.stringify(v)),
            )
            .join("\n")
            .slice(0, 3000) || t("no data", "ningún dato")),
        t("Use it", "Usarla"),
      );
    doing({ label: t("Using ", "Usando ") + name });
    return request<{ ok: boolean; text: string }>("links", {
      op: "call",
      id: x.link,
      tool: x.name,
      args: input,
      confirmed: true,
    });
  }
  /** Leaves a new message ready. It appears with its Send button. */
  async function letter(mail: Letter, text: string, used?: string[]) {
    doing({ label: t("Preparing the message", "Preparando el correo") });
    const split = (s: string) =>
      s
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter(Boolean);
    const full = { ...mail };
    for (const field of ["to", "cc"] as const) {
      const done: string[] = [];
      for (const who of split(mail[field])) {
        const address = /[^\s<>]+@[^\s<>]+/.exec(who)?.[0];
        if (address) {
          done.push(address);
          continue;
        }
        const { people } = await tool<{ people: Person[] }>("find_people", {
          account: mailbox.address,
          name: who,
          limit: 6,
        });
        if (people.length === 1) {
          done.push(people[0].address);
          continue;
        }
        if (!people.length) {
          say({
            who: "ai",
            text:
              t("I can't find ", "No encuentro a ") +
              who +
              t(
                " in your mail. What is their address?",
                " en tu correo. ¿Cuál es su dirección?",
              ),
            used,
          });
          return;
        }
        say({
          who: "ai",
          text: t("Which ", "¿A qué ") + who + "?",
          pick: { name: who, people, mail },
          used,
        });
        return;
      }
      full[field] = [...new Set(done)].join(", ");
    }
    if (!full.text) {
      say({
        who: "ai",
        text: text || t("What should it say?", "¿Qué quieres decirle?"),
        used,
      });
      return;
    }
    full.subject ||=
      full.text
        .split("\n")
        .find((l) => l.trim().length > 12)
        ?.trim()
        .slice(0, 60) ?? t("Message", "Mensaje");
    const args = {
      account: mailbox.address,
      to: full.to,
      ...(full.cc ? { cc: full.cc } : {}),
      subject: full.subject,
      text: full.text,
    };
    const make = (more: object) =>
      tool<{ draft: string }>("create_draft", { ...args, ...more });
    let gaps = false;
    const prior = lastMail(talk);
    const old =
      prior?.to.toLowerCase() === full.to.toLowerCase()
        ? prior.draft
        : undefined;
    const add = (more: object) =>
      make({ ...more, ready: true }).catch((e) => {
        if (!/gaps/.test(e.message)) throw e;
        gaps = true;
        return make(more);
      });
    // A change replaces the earlier one, unless it already left or was edited.
    const { draft } = await (old
      ? add({ draft: old }).catch((e) => {
          if (!/Do not replace/.test(e.message)) throw e;
          return add({});
        })
      : add({}));
    say({
      who: "ai",
      text: gaps
        ? t(
            "I saved it in Drafts. Tell me what goes in the gaps and I'll finish it.",
            "Lo guardé en Borradores. Dime qué va en los huecos y lo termino.",
          )
        : text ||
          t(
            "It's ready. Review it and press Send.",
            "Ya está listo. Revísalo y pulsa Enviar.",
          ),
      mail: { ...full, draft },
      used,
    });
    lookNow();
  }
  // Leaving a message out lasts until another one is opened.
  const [aside, leave] = useState("");
  const [whole, take] = useState(false);
  const about =
    current && current.mail.a.id === main && aside !== mailKey(current.mail)
      ? current
      : undefined;
  /** What "this message" means, and its text when the question is about it. */
  async function onScreen(said: string, c: AbortController) {
    if (!about) return { text: "", mails: [] as Row[] };
    const mails = [about.mail, ...(whole ? about.more.slice(0, 7) : [])];
    for (const m of mails)
      if (!latest.current.some((r) => mailKey(r) === mailKey(m)))
        talk.found.set(mailKey(m), m);
    const head = es
      ? "Abierto en pantalla ahora. «Este correo» es el primero" +
        (mails.length > 1 ? "; «esta conversación», todos" : "") +
        ":\n"
      : "Open on screen now. “This message” is the first one" +
        (mails.length > 1 ? "; “this conversation”, all of them" : "") +
        ":\n";
    let text = head + mailList(talk, mails, 2000, es).text;
    const words = said.normalize("NFD").replace(/\p{M}/gu, "");
    const pointed =
      whole ||
      /\b(est[aeo]|aqui|this|here)\b/i.test(words) ||
      // A short order without saying which one is about what is on screen.
      (said.length < 70 &&
        /^\W*(resum|respond|contest|traduc|explic|que (dice|pide|quiere)|summar|reply|answer|translat|explain|what does)/i.test(
          words,
        ));
    if (pointed) {
      doing({ label: t("Reading your mail", "Leyendo tu correo") });
      for (const m of mails) {
        text +=
          (es ? "\n\nTexto del correo " : "\n\nText of message ") +
          numberOf(talk, mailKey(m)) +
          ":\n" +
          excerpt(
            await body(m),
            Math.floor((free ? 2000 : 9000) / mails.length),
          );
        if (c.signal.aborted) throw new Stopped();
      }
    }
    return { text, mails };
  }
  /** Days of the calendar, only when Clara needs them to answer. */
  async function days(q: NonNullable<Turn["agenda"]>) {
    const at = (day: string) =>
      momentOf({ day: readDay(day)!, sec: 0 }, here());
    const from = at(q.since),
      to = Math.min(at(q.before), from + 370 * 86400000);
    const { entries } = await agenda<Agenda>("list", { from, to });
    const { free } = q.minutes
      ? await agenda<{ free: { start: number; end: number }[] }>("free", {
          from,
          to: to - 1,
          minutes: q.minutes,
        })
      : { free: [] };
    return agendaText(talk.plots, entries, free, es, 5000);
  }
  async function plan(offers: Offer[], text: string, used?: string[]) {
    say({ who: "ai", text, events: offers, used });
    // The person said once that what they ask for needs no confirmation.
    if (agendaAuto() && offers.every((o) => o.do === "add")) {
      const { carryOffer } = await import("./agenda");
      for (const o of offers)
        try {
          o.state = "doing";
          o.undo = await carryOffer(o);
          o.state = "done";
        } catch {
          o.state = "failed";
        }
      persist(talk);
      refresh();
    }
  }
  async function answer(said: string, before: string, c: AbortController) {
    const kit = await toolkit();
    await permit();
    const tools = kitText(kit, free ? 900 : 6000, es);
    const used: string[] = [];
    const note = () => (used.length ? [...new Set(used)] : undefined);
    doing({ label: t("Thinking", "Pensando") });
    const places = await folders();
    const here = await onScreen(said, c);
    doing({ label: t("Thinking", "Pensando") });
    const shelf = Object.entries(places)
      .map(
        ([, all]) =>
          (es ? "Carpetas de " : "Folders of ") +
          mailbox.address +
          ": " +
          all
            .filter((f) => !["all", "flagged"].includes(f.role))
            .map((f) => f.path)
            .join(", ")
            .slice(0, free ? 400 : 1500),
      )
      .join("\n");
    const asked = new Set<string>();
    const results: string[] = [];
    let hits: string[] = [];
    let turn: Turn | undefined;
    const rounds = kit.length ? 7 : 5;
    for (let round = 0; round < rounds; round++) {
      const found = results.join("\n\n").slice(-(free ? 2000 : 9000));
      const room =
        (free ? 4500 : 23000) -
        shelf.length -
        found.length -
        tools.length -
        here.text.length;
      const list = mailList(talk, latest.current, room, es);
      turn = readTurn(
        JSON.parse(
          await ai(
            {
              task: "chat",
              text: said,
              context: [
                shelf,
                tools,
                here.text,
                found,
                (es ? "Entrada, más recientes:\n" : "Inbox, newest:\n") +
                  (list.text || (es ? "(sin correos)" : "(no messages)")),
              ]
                .filter(Boolean)
                .join("\n\n"),
              talk: free ? before.slice(-1500) : before || undefined,
              today: now(),
            },
            c,
          ),
        ),
      );
      if (!turn) throw Error("invalid");
      const q = turn.search && JSON.stringify(turn.search);
      const last = round === rounds - 1;
      if (!(turn.search && q && !asked.has(q))) {
        // Reading first, to write with what was said before.
        const wanted = byNumbers(talk, everything(), turn.read);
        const sheet = "read " + wanted.map(mailKey).join(" ");
        if (turn.write && wanted.length && !asked.has(sheet) && !last) {
          asked.add(sheet);
          doing({ label: t("Reading your mail", "Leyendo tu correo") });
          for (const m of wanted)
            results.push(
              (es ? "Texto del correo " : "Text of message ") +
                numberOf(talk, mailKey(m)) +
                ":\n" +
                excerpt(await body(m), free ? 900 : 3000),
            );
          if (c.signal.aborted) throw new Stopped();
          doing({ label: t("Thinking", "Pensando") });
          continue;
        }
        const dates = turn.agenda && "agenda " + JSON.stringify(turn.agenda);
        if (turn.agenda && dates && !asked.has(dates) && !last) {
          asked.add(dates);
          doing({
            label: t("Looking at your calendar", "Mirando tu calendario"),
          });
          results.push(
            (es ? "Calendario del " : "Calendar from ") +
              turn.agenda.since +
              (es ? " al " : " to ") +
              addDays(turn.agenda.before, -1) +
              ":\n" +
              (await days(turn.agenda)),
          );
          if (c.signal.aborted) throw new Stopped();
          doing({ label: t("Thinking", "Pensando") });
          continue;
        }
        const call = turn.tool && "tool " + JSON.stringify(turn.tool);
        if (!turn.tool || !call || asked.has(call) || last) break;
        asked.add(call);
        const { name, input } = turn.tool;
        const x = kit.find((k) => k.key === name);
        const r = x
          ? await outside(x, input)
          : { ok: false, text: es ? "No existe." : "It does not exist." };
        if (c.signal.aborted) throw new Stopped();
        if (x) used.push(x.from + " · " + x.title);
        results.push(
          (es ? "Resultado de " : "Result of ") +
            name +
            " " +
            JSON.stringify(input).slice(0, 400) +
            (r.ok ? "" : es ? " (falló)" : " (failed)") +
            ":\n" +
            (r.text.slice(0, free ? 1500 : 6000) ||
              (es ? "(sin texto)" : "(no text)")),
        );
        doing({ label: t("Thinking", "Pensando") });
        continue;
      }
      if (last) break;
      asked.add(q);
      const words = [
        turn.search.text,
        turn.search.from,
        turn.search.subject,
        turn.search.folder,
      ]
        .filter(Boolean)
        .join(" · ");
      doing({ label: t("Searching ", "Buscando ") + words });
      const r = await look(turn.search).catch((e) => {
        // A wrong folder or date: Clara reads why and corrects herself.
        const m = e instanceof Error ? e.message : "";
        if (!/^tool:.*(does not exist|Check the search)/.test(m)) throw e;
        return { total: 0, keys: [] as string[], why: m.slice(5, 1200) };
      });
      if (c.signal.aborted) throw new Stopped();
      if (r.keys.length) hits = r.keys;
      const lines = r.keys.flatMap((k) => find(k) ?? []);
      results.push(
        (es ? "Resultados de buscar " : "Results of searching ") +
          q +
          " (" +
          r.total +
          "):\n" +
          (mailList(talk, lines as Mail[], free ? 1800 : 5500, es).text ||
            ("why" in r ? r.why : es ? "(nada)" : "(nothing)")),
      );
      doing({ label: t("Thinking", "Pensando") });
    }
    if (!turn) return;
    const rows = everything();
    if (turn.events) {
      const offers = turn.events.flatMap(
        (p) => offerOf(p, talk.plots, byNumbers(talk, rows, [p.mail])[0]) ?? [],
      );
      if (offers.length) return plan(offers, turn.answer, note());
      say({
        who: "ai",
        text: t(
          "I could not find that event, or its calendar can only be read.",
          "No encontré ese evento, o su calendario es solo para leer.",
        ),
      });
      return;
    }
    if (turn.write) return letter(turn.write, turn.answer, note());
    if (turn.digest) return overview(turn.digest, c);
    if (turn.actions.length) {
      const steps = planOf(talk, rows, turn.actions, places, main);
      if (steps.length) return propose(steps, turn.answer, c);
      say({
        who: "ai",
        text: t(
          "I can only organize IMAP accounts, and I found nothing to change in them.",
          "Solo puedo organizar cuentas IMAP, y no encontré nada que cambiar en ellas.",
        ),
      });
      return;
    }
    const [target] = byNumbers(talk, rows, [turn.reply]);
    if (target) return draft(target, turn.note, c);
    const read = byNumbers(talk, rows, turn.read);
    const show = byNumbers(talk, rows, turn.show);
    if (!read.length) {
      // The search ended without an answer: what was found is still useful.
      if (!turn.answer && !show.length && hits.length) {
        say({
          who: "ai",
          text: t("This is what I found.", "Esto es lo que encontré."),
          mails: hits.slice(0, 30),
        });
        return;
      }
      say({
        who: "ai",
        text:
          turn.answer ||
          (show.length
            ? ""
            : t("I found nothing about that.", "No encontré nada sobre eso.")),
        mails: show.map(mailKey),
        used: note(),
      });
      return;
    }
    doing({
      label:
        t("Reading ", "Leyendo ") +
        read.length +
        t(
          read.length === 1 ? " message" : " messages",
          read.length === 1 ? " correo" : " correos",
        ),
    });
    const texts: string[] = [];
    for (const m of read) {
      if (c.signal.aborted) throw new Stopped();
      texts.push(
        [
          m.from + " · " + m.subject,
          m.date ? new Date(m.date).toLocaleString(language) : "",
          excerpt(await body(m), free ? 1000 : 4500),
        ].join("\n"),
      );
    }
    cut.current = false;
    const value = await ai(
      {
        task: "ask",
        provider: provider as Brief["provider"],
        text: said,
        context: texts.join("\n\n---\n\n").slice(0, 24000),
        talk: free ? before.slice(-1000) : before || undefined,
        today: now(),
      },
      c,
    );
    say({
      who: "ai",
      text:
        value + (cut.current ? t(" (cut answer)", " (respuesta cortada)") : ""),
      mails: [...new Set([...read, ...show].map(mailKey))],
    });
  }
  // ---- Changes: shown first, done together, and reversible.
  async function propose(steps: Step[], text: string, c: AbortController) {
    for (const s of steps)
      if (s.do === "filter") {
        doing({ label: t("Checking the filter", "Comprobando el filtro") });
        const preview = await tool<{
          count: number;
          ticket: string;
          examples: { from: string; subject: string }[];
        }>("preview_filter", {
          move_to: s.folder,
          create: true,
          account: s.account,
          ...terms(s),
        });
        Object.assign(s, {
          count: preview.count,
          ticket: preview.ticket,
          examples: preview.examples,
          others: await elsewhere(s).catch(() => []),
        });
        if (c.signal.aborted) throw new Stopped();
      }
    const plan: Plan = { steps, state: "ask", undo: [] };
    say({ who: "ai", text, plan });
    if (
      auto &&
      steps.length === 1 &&
      steps[0].mails.length === 1 &&
      ["read", "unread", "star", "unstar"].includes(steps[0].do)
    )
      await carry(plan);
  }
  /** Mail that fits the same filter and lives in the person's other folders. */
  async function elsewhere(s: Step): Promise<Piece[]> {
    const all = (await folders())[s.account] ?? [];
    const open = new Set(
      all
        .filter((f) => ["custom", "archive"].includes(f.role))
        .map((f) => f.path),
    );
    const r = await tool<{ messages: Found[] }>("search_mail", {
      folder: "all",
      limit: 100,
      ...(s.from ? { from: s.from } : {}),
      ...(s.subject ? { subject: s.subject } : {}),
      ...(s.contains ? { text: s.contains } : {}),
    });
    const wanted = s.from.toLowerCase();
    return r.messages
      .filter(
        (m) =>
          open.has(m.folder) &&
          m.folder !== s.folder &&
          m.folder !== "INBOX" &&
          (!wanted ||
            (m.from + " " + m.address).toLowerCase().includes(wanted)),
      )
      .map((m) => ({
        key: m.id,
        ref: m.id,
        from: m.from || m.address || "",
        address: m.address ?? "",
        subject: m.subject,
      }));
  }
  const terms = (s: Step) =>
    Object.fromEntries(
      (["from", "subject", "contains"] as const)
        .filter((k) => s[k])
        .map((k) => [k, s[k]]),
    );
  async function carry(plan: Plan) {
    if (plan.state !== "ask") return;
    plan.state = "doing";
    plan.note = undefined;
    refresh();
    let done = 0;
    try {
      for (const s of plan.steps) {
        if (s.off) continue;
        const ids = s.mails.filter((m) => !m.out).map((m) => m.ref);
        if (s.do === "folder")
          await tool("create_folder", { account: s.account, name: s.folder });
        else if (s.do === "filter") {
          const saved = await tool<{
            filter?: string;
            action?: string;
            can_undo?: boolean;
          }>("create_filter", {
            ticket: s.ticket,
            account: s.account,
            ...terms(s),
            move_to: s.folder,
            create: true,
            apply_to_existing: !!s.existing && !!s.count,
          });
          s.savedFilter = saved.filter;
          if (saved.action && saved.can_undo) plan.undo.unshift(saved.action);
          if (s.otherwhere && s.others?.length) {
            const r = await tool<Done>("move_mail", {
              ids: s.others.map((m) => m.ref),
              folder: s.folder,
              create: true,
            });
            plan.undo.unshift(
              ...r.actions.filter((x) => x.can_undo).map((x) => x.action),
            );
            if (r.actions.some((x) => x.incomplete || x.status !== "done")) {
              plan.state = "part";
              plan.note = t(
                "Check Activity before continuing.",
                "Revisa Actividad antes de continuar.",
              );
              return;
            }
          }
        } else if (!ids.length) continue;
        else {
          const r = await tool<Done>(
            ["move", "archive", "trash"].includes(s.do)
              ? "move_mail"
              : "mark_mail",
            ["move", "archive", "trash"].includes(s.do)
              ? { ids, folder: s.folder || s.do, create: true }
              : { ids, as: s.do },
          );
          plan.undo.unshift(
            ...r.actions.filter((x) => x.can_undo).map((x) => x.action),
          );
          if (r.actions.some((x) => x.incomplete || x.status !== "done")) {
            plan.state = "part";
            plan.note = t(
              "Check Activity before continuing.",
              "Revisa Actividad antes de continuar.",
            );
            return;
          }
        }
        done++;
      }
      plan.state = "done";
    } catch (e) {
      plan.state = done ? "part" : "no";
      plan.note = trouble(e);
    } finally {
      shelves.current = undefined;
      persist(talk);
      changed();
      refresh();
    }
  }
  async function revert(plan: Plan) {
    const before = plan.state;
    plan.state = "doing";
    plan.note = undefined;
    refresh();
    try {
      while (plan.undo.length) {
        await tool("undo_action", { action: plan.undo[0] });
        plan.undo.shift();
      }
      plan.state = "undone";
    } catch (e) {
      plan.state = before;
      plan.note = trouble(e);
    }
    persist(talk);
    changed();
    refresh();
  }
  const verbs: Record<string, string> = {
    move: t("Move to ", "Mover a "),
    archive: t("Archive", "Archivar"),
    trash: t("Move to trash", "Enviar a la papelera"),
    read: t("Mark as read", "Marcar como leídos"),
    unread: t("Mark as unread", "Marcar como no leídos"),
    star: t("Star", "Destacar"),
    unstar: t("Remove star", "Quitar destacado"),
    folder: t("Create folder ", "Crear la carpeta "),
    filter: t("Always move to ", "Mover siempre a "),
  };
  function planCard(plan: Plan) {
    const asking = plan.state === "ask";
    const live = plan.steps.filter(
      (s) => !s.off && (!s.mails.length || s.mails.some((m) => !m.out)),
    );
    const again = always(plan);
    return (
      <div className="chatPlan" data-state={plan.state}>
        {plan.steps.map((s, i) => {
          const chosen = s.mails.filter((m) => !m.out).length;
          return (
            <div key={i} className="planStep" data-off={!!s.off}>
              <label>
                <input
                  type="checkbox"
                  disabled={!asking}
                  checked={!s.off}
                  onChange={(e) => {
                    s.off = !e.target.checked;
                    refresh();
                  }}
                />
                <span>
                  <b>
                    {verbs[s.do]}
                    {["move", "folder", "filter"].includes(s.do) &&
                      s.folder &&
                      folderLabel(s.folder)}
                  </b>
                  {s.fresh && s.do !== "folder" && (
                    <em>{t("new folder", "carpeta nueva")}</em>
                  )}
                  {!!s.mails.length && (
                    <i>
                      {chosen}{" "}
                      {chosen === 1
                        ? t("message", "correo")
                        : t("messages", "correos")}
                    </i>
                  )}
                  <small>{mailbox.address}</small>
                </span>
              </label>
              {!!s.examples?.length && (
                <details>
                  <summary>
                    {t("Reviewed messages", "Correos revisados")} ·{" "}
                    {s.examples.length}/{s.count}
                  </summary>
                  {s.examples.map((m, i) => (
                    <p key={i}>
                      {m.from} · {m.subject}
                    </p>
                  ))}
                </details>
              )}
              {s.do === "filter" && (
                <p>
                  {[
                    s.from && t("From ", "De ") + s.from,
                    s.subject &&
                      t("subject contains ", "asunto contiene ") + s.subject,
                    s.contains && t("contains ", "contiene ") + s.contains,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  {!!s.count && (
                    <label>
                      <input
                        type="checkbox"
                        disabled={!asking || s.off}
                        checked={!!s.existing}
                        onChange={(e) => {
                          s.existing = e.target.checked;
                          refresh();
                        }}
                      />
                      {t("Also the ", "También los ")}
                      {s.count}
                      {t(
                        " already in the inbox",
                        " que ya están en la bandeja",
                      )}
                    </label>
                  )}
                  {!!s.others?.length && (
                    <label>
                      <input
                        type="checkbox"
                        disabled={!asking || s.off}
                        checked={!!s.otherwhere}
                        onChange={(e) => {
                          s.otherwhere = e.target.checked;
                          refresh();
                        }}
                      />
                      {t("Also the ", "También los ")}
                      {s.others.length}
                      {t(" in other folders", " de otras carpetas")}
                    </label>
                  )}
                </p>
              )}
              {!!s.mails.length && (
                <details open={s.mails.length <= 4}>
                  <summary>{t("See messages", "Ver correos")}</summary>
                  {s.mails.map((m) => (
                    <label key={m.key}>
                      <input
                        type="checkbox"
                        disabled={!asking || s.off}
                        checked={!m.out}
                        onChange={(e) => {
                          m.out = !e.target.checked;
                          refresh();
                        }}
                      />
                      <span>
                        <b>{m.from}</b> {m.subject}
                      </span>
                    </label>
                  ))}
                </details>
              )}
            </div>
          );
        })}
        {plan.note && <p role="alert">{plan.note}</p>}
        <div className="planFoot" role="status">
          {asking && (
            <>
              <button
                className="primary"
                disabled={!!work || !live.length}
                onClick={() => void carry(plan)}
              >
                <Check />
                {t("Do it", "Hacerlo")}
              </button>
              <button
                onClick={() => {
                  plan.state = "no";
                  persist(talk);
                  refresh();
                }}
              >
                {t("Not now", "Ahora no")}
              </button>
            </>
          )}
          {plan.state === "doing" && (
            <>
              <LoaderCircle className="spin" />
              {t("Organizing…", "Organizando…")}
            </>
          )}
          {plan.state === "no" && t("Not done", "No se hizo")}
          {plan.state === "no" &&
            plan.note &&
            plan.steps.every((s) => s.do === "filter") && (
              <button
                disabled={!!work}
                onClick={() =>
                  void busy(t("Checking", "Comprobando"), (c) =>
                    propose(
                      structuredClone(plan.steps),
                      t(
                        "Review the new matches",
                        "Revisa las nuevas coincidencias",
                      ),
                      c,
                    ),
                  )
                }
              >
                {t("Preview again", "Volver a revisar")}
              </button>
            )}
          {plan.state === "undone" &&
            (plan.steps.some((s) => s.savedFilter)
              ? t(
                  "The messages are back. The filter is still on for new mail.",
                  "Los correos volvieron. El filtro sigue activo para los nuevos.",
                )
              : t("Undone", "Deshecho"))}
          {["done", "part", "undone"].includes(plan.state) && (
            <>
              {plan.state !== "undone" && (
                <span>
                  <Check />
                  {plan.state === "done"
                    ? t("Done", "Hecho")
                    : t("Partly done", "Hecho en parte")}
                </span>
              )}
              {filters && plan.steps.some((s) => s.savedFilter) && (
                <button
                  onClick={() => {
                    const saved = plan.steps.filter((s) => s.savedFilter);
                    filters(
                      main,
                      saved.length === 1 ? saved[0].savedFilter : undefined,
                    );
                  }}
                >
                  <FolderInput />
                  {t("Manage saved filters", "Gestionar filtros guardados")}
                </button>
              )}
              {!!plan.undo.length && plan.state !== "undone" && (
                <button onClick={() => void revert(plan)}>
                  <Undo2 />
                  {t("Undo", "Deshacer")}
                </button>
              )}
              {plan.state === "done" && !!again.length && (
                <button
                  disabled={!!work}
                  onClick={() => {
                    say({
                      who: "user",
                      text: t(
                        "Always do this with these senders",
                        "Hazlo siempre con estos remitentes",
                      ),
                    });
                    void busy(t("Preparing", "Preparando"), (c) =>
                      propose(
                        again,
                        t(
                          "These filters will sort new mail by themselves, even without AI.",
                          "Estos filtros ordenarán solos los correos nuevos, incluso sin IA.",
                        ),
                        c,
                      ),
                    );
                  }}
                >
                  <FolderInput />
                  {t("Always do this", "Hacerlo siempre")}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }
  function period(v: Span) {
    if (work || !validSpan(v)) return;
    say({ who: "user", text: spanTitle(v) });
    void busy(t("Preparing", "Preparando"), (c) => overview("all", c, v));
  }
  async function send(value: string) {
    const said = value.trim().slice(0, 2000);
    if (!said || work) return;
    // A list of people stays here. Only the request goes to the AI, later.
    const people = letters ? readPeople(value) : [];
    if (
      people.length > 1 &&
      !/^\W*(busca|encuentra|prep[aá]r|prepare|recu[eé]rd|remind|mu[eé]stra|qu[eé]|cu[aá]|resum|mueve|archiva|borra|elimina|find|search|show|what|which|move|archive|delete)/i.test(
        said,
      )
    ) {
      type("");
      letters!({ people, ask: withoutPeople(value).slice(0, 2000) });
      return;
    }
    // "Remind me to call Ana on Thursday" needs no model.
    const order = spokenReminder(said);
    if (order?.time) {
      say({ who: "user", text: said });
      type("");
      const { time, title, kind } = order;
      void plan([offerFrom({ title, kind, time })], "");
      return;
    }
    if (!ready) return;
    if (
      /^(cada (vez|d[ií]a|semana|lunes|martes|mi[eé]rcoles|jueves|viernes)|cuando (llegue|reciba|me)|siempre que|every (time|day|week|friday)|whenever|when (a|an|i|new) )/i.test(
        said,
      ) &&
      // Sorting into folders is a filter. The rest needs an agent.
      /resum|summar|respond|respuesta|repl|prepar|draft|av[ií]sa|notif|recu[eé]rd|remind|extra/i.test(
        said,
      )
    ) {
      automate(said);
      return;
    }
    const before = history(talk, es);
    say({ who: "user", text: said });
    type("");
    const span = mailbox.kind === "imap" ? spanIn(said) : undefined;
    if (span) {
      await busy(t("Preparing", "Preparando"), (c) => overview("all", c, span));
      return;
    }
    await busy(t("Thinking", "Pensando"), (c) => answer(said, before, c));
  }
  const titles: Record<Range, string> = {
    pending: t("To review", "Por revisar"),
    today: t("Today", "Hoy"),
    unread: t("Unread", "Sin leer"),
    week: t("Last 7 days", "Últimos 7 días"),
    all: t("Loaded mail", "Cargados"),
  };
  const minute = Math.floor(Date.now() / 60000);
  const counts = useMemo(
    () =>
      new Map(
        (Object.keys(titles) as Range[]).map((r) => [
          r,
          inRange(rows, r).length,
        ]),
      ),
    [rows, minute],
  );
  const heads: Record<Group, string> = {
    urgent: t("Urgent", "Urgente"),
    reply: t("To answer", "Por responder"),
    pay: t("To pay", "Por pagar"),
    info: t("For your information", "Solo informativo"),
  };
  function start(range: Range) {
    if (work) return;
    say({ who: "user", text: titles[range] });
    void busy(t("Preparing", "Preparando"), (c) => overview(range, c));
  }
  function card(key: string, quiet = false) {
    const m = find(key);
    if (!m)
      return (
        <li key={key} className="chatGone">
          {t("No longer in the inbox", "Ya no está en la bandeja")}
        </li>
      );
    const known = talk.read.get(key);
    return (
      <li key={key}>
        <button className="chatMail" onClick={() => go(m)}>
          <span>
            <b>{m.from || m.sender}</b>
            {!!m.date && (
              <time>
                {new Date(m.date).toLocaleDateString(language, {
                  day: "numeric",
                  month: "short",
                })}
              </time>
            )}
          </span>
          <span className="chatSubject">{m.subject}</span>
          {known && <span className="chatSummary">{known.summary}</span>}
          {(known?.due || many || (m.folder && m.folder !== "INBOX")) && (
            <span className="chatFacts">
              {known?.due && (
                <em>
                  {t("Due ", "Para el ")}
                  {new Date(known.due + "T12:00").toLocaleDateString(language, {
                    day: "numeric",
                    month: "short",
                  })}
                </em>
              )}
              {m.folder && m.folder !== "INBOX" && (
                <span>{folderLabel(m.folder)}</span>
              )}
              {many && m.a.address}
            </span>
          )}
        </button>
        {!quiet && (
          <button
            className="chatReply"
            disabled={!!work}
            aria-label={
              t("Draft a reply to ", "Preparar respuesta a ") +
              (m.from || m.subject)
            }
            onClick={() => {
              say({
                who: "user",
                text:
                  t("Draft a reply to ", "Prepara una respuesta a ") + m.from,
              });
              void busy(t("Thinking", "Pensando"), async (c) => {
                await permit();
                await draft(m, "", c);
              });
            }}
          >
            <Reply />
            {t("Reply", "Responder")}
          </button>
        )}
      </li>
    );
  }
  function digest(d: NonNullable<Said["digest"]>) {
    return (
      <>
        {groups.map((g) => {
          const keys = d.keys.filter((k) => talk.read.get(k)?.group === g);
          return (
            !!keys.length && (
              <details
                key={g}
                className="chatGroup"
                data-group={g}
                open={g !== "info" || d.keys.length === keys.length}
              >
                <summary>
                  {heads[g]} <span>{keys.length}</span>
                </summary>
                <ul>{keys.slice(0, few).map((k) => card(k, g === "info"))}</ul>
                {keys.length > few && (
                  <details className="chatRest">
                    <summary>
                      {t("See ", "Ver ")}
                      {keys.length - few}
                      {t(" more", " más")}
                    </summary>
                    <ul>{keys.slice(few).map((k) => card(k, g === "info"))}</ul>
                  </details>
                )}
              </details>
            )
          );
        })}
        {d.more > 0 && (
          <button
            className="chatMore"
            disabled={!!work}
            onClick={() => (d.span ? period(d.span) : start(d.range))}
          >
            {t("Continue with ", "Seguir con ")}
            {d.more}
            {t(" more", " más")}
          </button>
        )}
      </>
    );
  }
  if (!ready)
    return (
      <div className="chatEmpty">
        <h3>{t("Hi, I'm Clara", "Hola, soy Clara")}</h3>
        <p>
          {t(
            "Connect your AI once and I can find, summarize, answer and organize your mail.",
            "Conecta tu IA una sola vez y podré buscar, resumir, responder y organizar tu correo.",
          )}
        </p>
        <button className="primary" onClick={() => settings()}>
          {t("Connect my AI", "Conectar mi IA")}
        </button>
      </div>
    );
  return (
    <section
      className="mailChat"
      aria-label={t("Chat with Clara", "Conversación con Clara")}
    >
      <div className="talkShelf">
        <div
          className="threadTabs"
          role="group"
          aria-label={t("Conversations", "Conversaciones")}
        >
          <button
            title={t("New chat", "Nueva conversación")}
            aria-label={t("New chat", "Nueva conversación")}
            disabled={!!work || !!ask}
            onClick={() => selectThread(fresh())}
          >
            <Plus size={16} />
          </button>
          {book.items.slice(0, 3).map((c) => (
            <button
              key={c.key}
              disabled={!!work || !!ask}
              aria-pressed={c === talk}
              onClick={() => void openThread(c.key)}
              title={nameOf(c)}
            >
              <span>{nameOf(c) || t("New", "Nueva")}</span>
            </button>
          ))}
          <button
            title={t("History", "Historial")}
            aria-expanded={past}
            onClick={() => seePast(!past)}
          >
            <History size={15} />
            {t("History", "Historial")}
          </button>
        </div>
        {past && (
          <ChatHistory
            tr={t}
            items={book.items
              .filter((c) => c.closed || c.said.length)
              .map((c) => ({
                key: c.key,
                title: nameOf(c),
                at: c.at,
                pinned: c.pinned,
              }))}
            current={talk.key}
            disabled={!!work || !!ask}
            note={
              mailbox.remember && !localOnly
                ? t(
                    "Saved on this device until you delete them",
                    "Se guardan en este equipo hasta que las borres",
                  )
                : t("This session only", "Solo esta sesión")
            }
            search={
              mailbox.remember && !localOnly
                ? (query) =>
                    request<{ found: { key: string; text?: string }[] }>(
                      "chats",
                      { id: main, op: "search", query },
                    ).then((r) => r.found)
                : undefined
            }
            open={(key) => void openThread(key)}
            rename={(key, title) => {
              book.items.find((c) => c.key === key)!.title = title;
              label(key, "rename", { title });
              refresh();
            }}
            pin={(key, on) => {
              book.items.find((c) => c.key === key)!.pinned = on;
              label(key, "pin", { on });
              refresh();
            }}
            remove={(key) => {
              const gone = book.items.find((c) => c.key === key);
              if (!gone) return;
              book.opening++;
              book.items = book.items.filter((c) => c !== gone);
              if (gone === talk) selectThread(fresh());
              else refresh();
              write(async () => {
                try {
                  await archive("remove", key, { rev: gone.rev });
                } catch (e) {
                  // It is still stored, so it is shown again.
                  if (conversations.get(main) !== book) return;
                  if (isChanged(e)) {
                    const { items } = await request<{ items: Past[] }>(
                      "chats",
                      { id: main, op: "list" },
                    );
                    addStored(items);
                  } else book.items.push(gone);
                  fail({
                    text: isChanged(e)
                      ? t(
                          "That conversation has something new from another window. Open it before deleting it.",
                          "Esa conversación tiene algo nuevo de otra ventana. Ábrela antes de borrarla.",
                        )
                      : t(
                          "That conversation could not be deleted. Try again.",
                          "No se pudo borrar esa conversación. Inténtalo de nuevo.",
                        ),
                  });
                }
              });
            }}
          />
        )}
        {talk.apart && (
          <div className="chatApart" role="status">
            <span>
              {t(
                "This conversation was changed or deleted in another window. What you write here is not being saved.",
                "Esta conversación se cambió o se borró en otra ventana. Lo que escribes aquí no se está guardando.",
              )}
            </span>
            <button
              className="outline"
              disabled={!!work || !!ask}
              onClick={() => keepApart(talk)}
            >
              {t("Save this copy separately", "Guardar esta copia aparte")}
            </button>
          </div>
        )}
        {localOnly && (
          <small role="status">
            {t(
              "Could not sync local history.",
              "No se pudo actualizar el historial local.",
            )}
          </small>
        )}
      </div>
      <div className="chatLog" role="log" aria-busy={!!work}>
        {!talk.said.length && (
          <div className="chatEmpty">
            <h3>{t("Hi, I'm Clara", "Hola, soy Clara")}</h3>
            <p>
              {t(
                "I find, summarize, answer and organize your mail. Tell me in your own words.",
                "Busco, resumo, respondo y organizo tu correo. Dímelo con tus palabras.",
              )}
            </p>
            <div>
              {[
                t("What is pending?", "¿Qué tengo pendiente?"),
                t(
                  "Organize my inbox into folders",
                  "Organízame la bandeja en carpetas",
                ),
                t("Write an email to ", "Escríbele un correo a "),
                t("What do I have tomorrow?", "¿Qué tengo mañana?"),
                t(
                  "Which newsletters could I archive?",
                  "¿Qué boletines puedo archivar?",
                ),
              ].map((q) => (
                <button
                  key={q}
                  onClick={() => {
                    // An unfinished sentence waits for the name.
                    if (!q.endsWith(" ")) return void send(q);
                    type(q);
                    input.current?.focus();
                  }}
                >
                  {q.trim() + (q.endsWith(" ") ? "…" : "")}
                </button>
              ))}
            </div>
          </div>
        )}
        {talk.said.map((s, i) => (
          <div key={i} className="chatTurn" data-who={s.who}>
            {s.text &&
              (s.who === "ai" ? (
                <ClaraAnswer text={s.text} />
              ) : (
                <p dir="auto">{s.text}</p>
              ))}
            {s.draft && (
              <div className="chatDraft">
                {s.draft.cut && (
                  <small role="alert">
                    {t(
                      "The answer was cut. Check the ending.",
                      "La respuesta llegó cortada. Revisa el final.",
                    )}
                  </small>
                )}
                <p dir="auto">{s.draft.text}</p>
                <div>
                  <button
                    disabled={!find(s.draft.key)}
                    onClick={() => {
                      const m = find(s.draft!.key);
                      if (m) go(m, s.draft!.text);
                    }}
                  >
                    {t("Open in the editor", "Abrir en el editor")}
                  </button>
                  <button
                    className="primary"
                    disabled={!!work || !find(s.draft.key)}
                    onClick={() => {
                      const m = find(s.draft!.key);
                      if (m)
                        void busy(t("Preparing", "Preparando"), async () => {
                          await tool("create_draft", {
                            reply_to: mailRef(m),
                            text: s.draft!.text,
                            ready: true,
                          });
                          lookNow();
                        });
                    }}
                  >
                    <Send size={15} />
                    {t("Review and send", "Revisar y enviar")}
                  </button>
                </div>
              </div>
            )}
            {s.mail && (
              <div className="chatDraft">
                <small>
                  {t("To ", "Para ")}
                  {[s.mail.to, s.mail.cc].filter(Boolean).join(", ")}
                </small>
                <b>{s.mail.subject}</b>
                <p dir="auto">{s.mail.text}</p>
              </div>
            )}
            {s.pick && (
              <div className="chatPeople">
                {s.pick.people.map((p) => (
                  <button
                    key={p.address}
                    disabled={!!work || s.pick!.done}
                    onClick={() => {
                      const { mail, name } = s.pick!;
                      s.pick!.done = true;
                      const swap = (v: string) =>
                        v
                          .split(/[,;]/)
                          .map((x) => (x.trim() === name ? p.address : x))
                          .join(",");
                      say({ who: "user", text: p.name || p.address });
                      void busy(t("Preparing", "Preparando"), () =>
                        letter(
                          { ...mail, to: swap(mail.to), cc: swap(mail.cc) },
                          "",
                        ),
                      );
                    }}
                  >
                    <b>{p.name || p.address}</b>
                    {p.name && <small>{p.address}</small>}
                  </button>
                ))}
              </div>
            )}
            {!!s.used?.length && (
              <small className="chatUsed">
                <Wrench size={13} />
                {s.used.join(" · ")}
              </small>
            )}
            {!!s.mails?.length && !s.draft && (
              <ul>{s.mails.map((k) => card(k))}</ul>
            )}
            {s.digest && digest(s.digest)}
            {s.plan && planCard(s.plan)}
            {s.events?.map((o, n) => (
              <OfferCard
                key={n}
                tr={t}
                offer={o}
                changed={() => {
                  persist(talk);
                  refresh();
                }}
              />
            ))}
          </div>
        ))}
        {ask && (
          <div className="chatAsk" role="group" aria-label={ask.title}>
            <b>{ask.title}</b>
            <p>{ask.detail}</p>
            <div>
              <button className="primary" onClick={() => ask.answer(true)}>
                {ask.action}
              </button>
              <button onClick={() => ask.answer(false)}>
                {t("Not now", "Ahora no")}
              </button>
            </div>
          </div>
        )}
        {work && !ask && (
          <div className="chatWork" role="status">
            <LoaderCircle className="spin" />
            {work.label}
            {work.all ? " · " + work.done + " / " + work.all : "…"}
            <button onClick={() => control.current?.abort()}>
              <Square />
              {t("Stop", "Detener")}
            </button>
          </div>
        )}
        {problem && (
          <div className="chatProblem" role="alert">
            {problem.text}
            {problem.again && (
              <button onClick={problem.again}>
                {t("Try again", "Reintentar")}
              </button>
            )}
            {problem.setup && (
              <button onClick={() => settings()}>
                {t("Open AI settings", "Abrir ajustes de IA")}
              </button>
            )}
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="chatFoot">
        <details className="digestHelp" ref={sums}>
          <summary>
            <ListChecks size={15} />
            {t("Summarize and organize", "Resumir y organizar")}
            <ChevronDown size={14} />
          </summary>
          <div className="chatChips">
            {(Object.keys(titles) as Range[]).map((r) => {
              const n = counts.get(r);
              const RangeIcon = {
                today: CalendarClock,
                week: CalendarDays,
                all: Inbox,
                unread: MailOpen,
                pending: ListChecks,
              }[r];
              return !n ? null : (
                <button
                  key={r}
                  disabled={!!work}
                  onClick={() => {
                    hide();
                    start(r);
                  }}
                >
                  <RangeIcon size={14} />
                  {titles[r]} <span>{n}</span>
                </button>
              );
            })}
            {!!talk.said.length && (
              <button
                disabled={!!work}
                onClick={() => {
                  hide();
                  void send(
                    t(
                      "Organize my inbox into folders",
                      "Organízame la bandeja en carpetas",
                    ),
                  );
                }}
              >
                <FolderTree />
                {t("Suggest folders", "Proponer carpetas")}
              </button>
            )}
          </div>
          {mailbox.kind === "imap" && (
            <div className="chatPeriods">
              {([1, 3, 12] as const).map((n) => (
                <button
                  key={n}
                  disabled={!!work}
                  onClick={() => {
                    hide();
                    period({ since: dayOf(back(new Date(), n)) });
                  }}
                >
                  {n === 1
                    ? t("Last month", "Último mes")
                    : n === 3
                      ? t("3 months", "3 meses")
                      : t("1 year", "1 año")}
                </button>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = new FormData(e.currentTarget),
                    until = String(v.get("until")),
                    next = until ? new Date(until + "T12:00") : undefined;
                  next?.setDate(next.getDate() + 1);
                  const span = {
                    since: String(v.get("since")),
                    ...(next ? { before: dayOf(next) } : {}),
                  };
                  if (!validSpan(span)) {
                    fail({ text: t("Check the dates.", "Revisa las fechas.") });
                    return;
                  }
                  hide();
                  period(span);
                }}
              >
                <input
                  type="date"
                  name="since"
                  required
                  max={dayOf(new Date())}
                  aria-label={t("From", "Desde")}
                />
                <input
                  type="date"
                  name="until"
                  max={dayOf(new Date())}
                  aria-label={t("Until", "Hasta")}
                />
                <button disabled={!!work}>{t("Summarize", "Resumir")}</button>
              </form>
            </div>
          )}
          <p>
            {t(
              "The numbers count loaded mail. To review: the last 7 days and the unread of a month.",
              "Los números cuentan correos cargados. Por revisar: los últimos 7 días y lo sin leer de un mes.",
            )}
          </p>
        </details>
        {about && (
          <div className="chatAbout">
            <MailOpen />
            <span title={about.mail.subject}>
              {t("About ", "Sobre ")}
              <b>{about.mail.subject || t("this message", "este correo")}</b>
            </span>
            {!!about.more.length && (
              <select
                aria-label={t("What Clara reads", "Qué lee Clara")}
                value={whole ? "all" : "one"}
                onChange={(e) => take(e.target.value === "all")}
              >
                <option value="one">{t("This email", "Este correo")}</option>
                <option value="all">
                  {t("Whole conversation", "Toda la conversación")} (
                  {Math.min(8, about.more.length + 1)})
                </option>
              </select>
            )}
            <button
              type="button"
              aria-label={t("Do not include it", "No incluirlo")}
              title={t("Do not include it", "No incluirlo")}
              onClick={() => leave(mailKey(about.mail))}
            >
              <X />
            </button>
          </div>
        )}
        <form
          className="chatInput"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            maxLength={letters ? 12000 : 2000}
            value={text}
            aria-label={t("Message", "Mensaje")}
            placeholder={t("Ask Clara for something", "Pídele algo a Clara")}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void send(text);
              }
            }}
          />
          <Dictation
            tr={t}
            label={t("Dictate message", "Dictar petición")}
            insert={(v) =>
              type((s) =>
                (s && !/\s$/.test(s) ? s + " " + v : s + v).slice(0, 2000),
              )
            }
          />
          <button
            className="primary"
            aria-label={t("Send to the assistant", "Preguntar")}
            disabled={!text.trim() || !!work}
          >
            <ArrowUp />
          </button>
        </form>
        <small>
          {engine}
          {!free &&
            " · " +
              (profile!.daily - profile!.used) +
              t(" requests left today", " solicitudes disponibles hoy")}
          {" · "}
          {t(
            "Nothing is sent without your click.",
            "Nada se envía sin tu clic.",
          )}
          {auto && (
            <>
              {" · "}
              <button className="link" onClick={() => settings("clara")}>
                {t("Organizes without asking", "Organiza sin preguntar")}
              </button>
            </>
          )}
        </small>
      </div>
    </section>
  );
}
