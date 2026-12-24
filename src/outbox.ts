import type { Mail, Content, Box } from "./core.ts";

export type Draft = Content &
  Pick<Mail, "cc" | "bcc" | "id" | "from" | "subject" | "account"> & {
    version?: number;
  };
export function contactsFor(mail: Mail[], account: string) {
  return [
    ...new Set(
      mail
        .filter(
          (m) =>
            m.account === account &&
            !["sent", "drafts"].includes(m.folder) &&
            !m.lines,
        )
        .map((m) => m.from),
    ),
  ].map((name) => ({
    name,
    address: name.toLowerCase().replace(/[^a-z0-9]+/g, ".") + "@example.test",
  }));
}
export function validRecipients(d: Draft) {
  return [d.from, d.cc, d.bcc].every((line, i) => {
    if (i && !line?.trim()) return true;
    return (
      !!line &&
      line
        .split(/[,;]/)
        .every(
          (item) =>
            /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(item.trim()) ||
            /^[\p{L}][\p{L} .'-]*$/u.test(item.trim()),
        )
    );
  });
}
export function prepare(d: Draft, send: boolean): Mail {
  if (!d.from.trim() || !d.subject.trim() || (send && !validRecipients(d)))
    throw Error("invalid");
  // Whitelist outgoing fields. Private notes and conversation context stay separate.
  return {
    id: d.id || crypto.randomUUID(),
    account: d.account,
    from: d.from.trim(),
    cc: d.cc?.trim(),
    bcc: d.bcc?.trim(),
    subject: d.subject.trim(),
    body: d.body,
    lines: d.lines,
    signature: d.signature,
    files: d.files,
    replyTo: d.replyTo,
    date: Date.now(),
    label: "",
    star: false,
    unread: false,
    folder: send ? "sent" : "drafts",
    version: (d.version ?? 0) + 1,
  };
}
export function storeMessage(box: Box, message: Mail, allowed: string[]): Box {
  const old = box.mail.find((m) => m.id === message.id);
  if (
    !allowed.includes(message.account) ||
    !["drafts", "sent"].includes(message.folder) ||
    (old && (old.folder !== "drafts" || old.account !== message.account)) ||
    message.version !== (old?.version ?? 0) + 1 ||
    (message.replyTo &&
      !box.mail.some(
        (m) => m.account === message.account && m.id === message.replyTo,
      ))
  )
    throw Error("stale");
  const { id, account, version } = message;
  const sent = message.folder === "sent";
  return {
    mail: [
      { ...message, star: old?.star ?? false, tags: old?.tags },
      ...box.mail.filter((m) => m.id !== id),
    ],
    log: sent
      ? [
          {
            id: crypto.randomUUID(),
            agent: "you",
            action: "sent",
            at: Date.now(),
            targets: [{ id, account, version }],
            before: [],
          },
          ...box.log,
        ]
      : box.log,
  };
}
export function conversation(mail: Mail[], focus: Mail) {
  const same = mail.filter((m) => m.account === focus.account);
  const root = same.find((m) => m.id === focus.replyTo) ?? focus;
  return [
    root,
    ...same
      .filter(
        (m) =>
          m.replyTo === root.id &&
          m.folder !== "drafts" &&
          m.folder !== "trash",
      )
      .sort((a, b) => a.date - b.date),
  ].filter((m) => m.id !== focus.id);
}
