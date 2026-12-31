// SPDX-License-Identifier: Apache-2.0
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
  Wrench,
  Undo2,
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
import { isProvider, names } from "./ai-contract";
import type { Brief } from "./assistant";
import { Dictation } from "./Dictation";
import { claraAuto } from "./ClaraSettings";
import type { AiPart } from "./AiCenter";
import { request, type Account, type Header } from "./MailConnections";
import {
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
  pairs,
  planOf,
  type Link,
  type Mail,
  type Person,
  type Plan,
  type Said,
  type Shelf,
  type Step,
  type Tool,
} from "./mail-chat";
import { lookNow } from "./ReadyMail";
import "./mail-chat.css";
import { ClaraAnswer } from "./ClaraAnswer";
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
  initial?: string;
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
};
type Ask = {
  title: string;
  detail: string;
  action: string;
  remember: boolean;
  answer: (yes: boolean) => void;
};
type Thread = ReturnType<typeof newTalk> & {
  key: string;
  input: string;
  at: number;
};
const fresh = (): Thread => ({
  ...newTalk(),
  key: crypto.randomUUID(),
  input: "",
  at: Date.now(),
});
type Book = {
  items: Thread[];
  selected: Thread;
  loaded: boolean;
  writes: Promise<void>;
};
const conversations = new Map<string, Book>();
function bookFor(id: string) {
  let book = conversations.get(id);
  if (!book) {
    const first = fresh();
    book = {
      items: [first],
      selected: first,
      loaded: false,
      writes: Promise.resolve(),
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
  for (const key of conversations.keys())
    if (!ids.includes(key)) conversations.delete(key);
}
export function revokeChat(id: string) {
  conversations.get(id)?.items.forEach((c) => delete c.allowed);
}
export function clearChats(id: string) {
  conversations.delete(id);
}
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
const fatal = ["limit", "limited", "credential", "missing", "model", "stale"];
class Stopped extends Error {}
export function MailChat({
  filters,
  tr: t,
  rows,
  initial,
  mailbox,
  changed,
  open,
  automate,
  settings,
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
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  const [past, seePast] = useState(false);
  const [localOnly, warnLocal] = useState(false);
  const [text, type] = useState(talk.input),
    [work, doing] = useState<{ label: string; done?: number; all?: number }>(),
    [ask, setAsk] = useState<Ask>(),
    [remember, keep] = useState(false),
    [problem, fail] = useState<{
      text: string;
      again?: () => void;
      setup?: boolean;
    }>();
  useEffect(() => {
    talk.input = text;
  }, [talk, text]);
  useEffect(() => {
    if (book.loaded || !mailbox.remember) return;
    let live = true;
    void request<{ items: { key: string; turns: Said[]; at: number }[] }>(
      "chats",
      { id: main, op: "list" },
    )
      .then(({ items }) => {
        if (!live) return;
        for (const c of items)
          if (!book.items.some((i) => i.key === c.key))
            book.items.push({
              ...fresh(),
              key: c.key,
              said: c.turns,
              at: c.at,
            });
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
  function persist(thread: Thread, op: "save" | "remove") {
    if (!mailbox.remember || conversations.get(main) !== book) return;
    const turns = thread.said
      .map((s) => ({
        who: s.who,
        text: [s.text, s.draft?.text].filter(Boolean).join("\n").slice(0, 4000),
      }))
      .filter((s) => s.text)
      .slice(-32);
    while (JSON.stringify(turns).length > 34000) turns.shift();
    if (op === "save" && !turns.length) return;
    book.writes = book.writes
      .then(async () => {
        if (conversations.get(main) !== book) return;
        await request("chats", {
          id: main,
          op,
          key: thread.key,
          turns: op === "save" ? turns : undefined,
        });
      })
      .catch(() => warnLocal(true));
  }
  function selectThread(thread: Thread) {
    if (work || ask) return;
    book.selected = thread;
    book.items = [
      thread,
      ...book.items.filter((i) => i !== thread && (i.input || i.said.length)),
    ].slice(0, 20);
    type(thread.input);
    seePast(false);
    fail(undefined);
    keep(false);
    refresh();
  }
  const control = useRef<AbortController>(undefined);
  const latest = useRef(rows);
  latest.current = rows;
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const waiting = useRef<Ask>(undefined);
  waiting.current = ask;
  useEffect(() => {
    input.current?.focus();
    if (initial) void send(initial);
    return () => {
      control.current?.abort();
      waiting.current?.answer(false);
    };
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
    persist(talk, "save");
    refresh();
  }
  /** Shown in the conversation. Nothing is sent before the answer. */
  async function confirmed(
    title: string,
    detail: string,
    action: string,
    offer = false,
  ) {
    keep(false);
    const yes = await new Promise<boolean>((answer) =>
      setAsk({ title, detail, action, remember: offer, answer }),
    );
    setAsk(undefined);
    if (!yes) throw new Stopped();
  }
  const kept = useRef(false);
  kept.current = remember;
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
  async function permit(kit: Tool[] = []) {
    const accounts = [main];
    const key = JSON.stringify([
      provider,
      model,
      profile!.revision,
      kit.length ? "mailbox-chat-tools" : "mailbox-chat",
    ]);
    const mine = key + main;
    if (talk.allowed === mine) return;
    const each = (op: string) =>
      Promise.all(
        accounts.map((id) =>
          request<{ allowed: boolean }>("permissions", { id, key, op }),
        ),
      );
    if ((await each("check")).every((r) => r.allowed)) return;
    await confirmed(
      t("Let ", "¿Permitir que ") +
        engine +
        t(" answer about your mail?", " responda sobre tu correo?"),
      t(
        "It gets what you write here, your folder names, the account, sender, subject, date and summary of your recent messages and of the ones it searches for, and the full text of up to 5 when a question needs it. ",
        "Recibe lo que escribas aquí, los nombres de tus carpetas, la cuenta, el remitente, el asunto, la fecha y el resumen de tus correos recientes y de los que busque, y el texto completo de hasta 5 cuando la pregunta lo necesite. ",
      ) +
        (kit.length
          ? t(
              "Also the tools you connected and what they answer. ",
              "También las herramientas que conectaste y lo que contesten. ",
            )
          : "") +
        (free
          ? t(
              "Everything stays on this computer.",
              "Todo queda en este equipo.",
            )
          : t(
              "Each message you send usually uses 1 to 4 paid requests, and never more than ",
              "Cada mensaje tuyo suele usar de 1 a 4 solicitudes con coste, y nunca más de ",
            ) +
            (kit.length ? 14 : 10) +
            "."),
      t("Allow in this conversation", "Permitir en esta conversación"),
      true,
    );
    if (kept.current) await each("allow");
    else talk.allowed = mine;
  }
  /** Runs one action at a time and turns failures into something readable. */
  async function busy(
    label: string,
    job: (c: AbortController) => Promise<void>,
  ) {
    const c = new AbortController();
    control.current = c;
    fail(undefined);
    doing({ label });
    try {
      await job(c);
    } catch (e) {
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
        doing(undefined);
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
    );
    if (c.signal.aborted) throw new Stopped();
    return value;
  }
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
  async function overview(range: Range, c: AbortController) {
    const all = inRange(latest.current, range) as Row[];
    if (
      !all.length &&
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
      const requests = Math.ceil(batch.length / size);
      await confirmed(
        t("Read ", "¿Leer ") +
          batch.length +
          t(
            batch.length === 1 ? " message?" : " messages?",
            batch.length === 1 ? " correo?" : " correos?",
          ),
        (free
          ? t(
              "Everything stays on this computer.",
              "Todo queda en este equipo.",
            )
          : engine +
            t(
              " gets the sender, subject, date and start of each one. ",
              " recibe el remitente, el asunto, la fecha y el comienzo de cada uno. ",
            ) +
            requests +
            t(
              requests === 1 ? " paid request, " : " paid requests, ",
              requests === 1
                ? " solicitud con coste, "
                : " solicitudes con coste, ",
            ) +
            t("up to ", "hasta ") +
            requests * 2 +
            t(
              " if an answer has to be repeated.",
              " si hay que repetir alguna respuesta.",
            )) +
          (batch.length < unseen.length
            ? t(" The newest go first; ", " Empiezo por los más recientes; ") +
              (unseen.length - batch.length) +
              t(" stay for later.", " quedan para después.")
            : ""),
        t("Read them", "Leerlos"),
      );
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
            void busy(t("Preparing", "Preparando"), (x) => overview(range, x)),
        });
    }
    const read = all.filter((m) => talk.read.has(mailKey(m)));
    // Trying again completes the previous overview instead of repeating it.
    if (talk.said.at(-1)?.digest?.range === range) talk.said.pop();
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
        titles[range],
      digest: {
        range,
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
        { ...common, task: "revise", text: note, context: before.text },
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
      const [short, epoch, uid] = m.id.split(":");
      const a = mailbox.id.startsWith(short) ? mailbox : undefined;
      if (!a) continue;
      const row = {
        id: decodeURIComponent(uid),
        epoch,
        from: m.from,
        sender: m.address,
        subject: m.subject,
        date: m.date ? Date.parse(m.date) : null,
        unread: m.unread,
        folder: m.folder,
        a,
      };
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
  async function answer(said: string, before: string, c: AbortController) {
    const kit = await toolkit();
    await permit(kit);
    const tools = kitText(kit, free ? 900 : 6000, es);
    const used: string[] = [];
    const note = () => (used.length ? [...new Set(used)] : undefined);
    doing({ label: t("Thinking", "Pensando") });
    const places = await folders();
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
    const rounds = kit.length ? 6 : 4;
    for (let round = 0; round < rounds; round++) {
      const found = results.join("\n\n").slice(-(free ? 2000 : 9000));
      const room =
        (free ? 4500 : 23000) - shelf.length - found.length - tools.length;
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
          const saved = await tool<{ filter?: string }>("create_filter", {
            ticket: s.ticket,
            account: s.account,
            ...terms(s),
            move_to: s.folder,
            create: true,
            apply_to_existing: !!s.existing && !!s.count,
          });
          s.savedFilter = saved.filter;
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
                    {["move", "folder", "filter"].includes(s.do) && s.folder}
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
          {plan.state === "undone" && t("Undone", "Deshecho")}
          {["done", "part"].includes(plan.state) && (
            <>
              <span>
                <Check />
                {plan.state === "done"
                  ? t("Done", "Hecho")
                  : t("Partly done", "Hecho en parte")}
              </span>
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
              {!!plan.undo.length && (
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
  async function send(value: string) {
    const said = value.trim().slice(0, 2000);
    if (!said || !ready || work) return;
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
              {m.folder && m.folder !== "INBOX" && <span>{m.folder}</span>}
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
                <ul>{keys.map((k) => card(k, g === "info"))}</ul>
              </details>
            )
          );
        })}
        {d.more > 0 && (
          <button
            className="chatMore"
            disabled={!!work}
            onClick={() => start(d.range)}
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
              onClick={() => selectThread(c)}
              title={c.said[0]?.text}
            >
              <span>{c.said[0]?.text || t("New", "Nueva")}</span>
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
          <div className="pastTalks">
            <small>
              {mailbox.remember && !localOnly
                ? t(
                    "Recent text on this device · up to 20 chats",
                    "Texto reciente en este equipo · hasta 20 chats",
                  )
                : t("This session only", "Solo esta sesión")}
            </small>
            {book.items.map((c) => (
              <div key={c.key}>
                <button
                  disabled={!!work || !!ask}
                  onClick={() => selectThread(c)}
                >
                  <span>{c.said[0]?.text || t("New", "Nueva")}</span>
                  <small>
                    {new Date(c.at).toLocaleDateString(es ? "es" : "en")}
                  </small>
                </button>
                <button
                  disabled={!!work || !!ask}
                  aria-label={
                    t("Delete conversation", "Eliminar conversación") +
                    " " +
                    (c.said[0]?.text ?? "")
                  }
                  onClick={() => {
                    if (
                      !confirm(
                        t(
                          "Delete this conversation from this device?",
                          "¿Eliminar esta conversación de este equipo?",
                        ),
                      )
                    )
                      return;
                    persist(c, "remove");
                    book.items = book.items.filter((v) => v !== c);
                    if (c === talk) selectThread(book.items[0] ?? fresh());
                    else refresh();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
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
                t("Find my invoices", "Busca mis facturas"),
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
          </div>
        ))}
        {ask && (
          <div className="chatAsk" role="group" aria-label={ask.title}>
            <b>{ask.title}</b>
            <p>{ask.detail}</p>
            {ask.remember && (
              <label>
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => keep(e.target.checked)}
                />
                {t(
                  "Remember for this account and this model",
                  "Recordar para estas cuentas y este modelo",
                )}
              </label>
            )}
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
        <details className="digestHelp">
          <summary>
            <ListChecks size={15} />
            {t("Summarize emails", "Resumir correos")}
            <Info size={14} />
          </summary>
          <p>
            {t(
              "Numbers count loaded messages. Groups can overlap. To review includes the last 7 days plus unread, non-automated mail from the last 30 days.",
              "Cada grupo cuenta correos cargados y puede coincidir con otro. «Por revisar» incluye todo lo de los últimos 7 días. También suma los correos sin leer de los últimos 30 días que no sean automáticos.",
            )}
          </p>
        </details>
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
              <button key={r} disabled={!!work} onClick={() => start(r)}>
                <RangeIcon size={14} />
                {titles[r]} <span>{n}</span>
              </button>
            );
          })}
          {!!talk.said.length && (
            <button
              disabled={!!work}
              onClick={() =>
                void send(
                  t(
                    "Organize my inbox into folders",
                    "Organízame la bandeja en carpetas",
                  ),
                )
              }
            >
              <FolderTree />
              {t("Suggest folders", "Proponer carpetas")}
            </button>
          )}
        </div>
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
            maxLength={2000}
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
