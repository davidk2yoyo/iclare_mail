import {
  canReply,
  empty,
  validPreferences,
  category,
} from "../../src/replies.ts";
import { randomUUID } from "node:crypto";
import { mailbox } from "./delivery.mjs";
export function replySettings(store, accounts, socket) {
  function get(id) {
    return (
      store.feature("replies", id) ?? {
        current: empty,
        versions: [],
        revision: "new",
      }
    );
  }
  function run(b) {
    const a = accounts.get(b.id);
    if (!a || a.kind === "smtp") throw Error("expired");
    const data = get(b.id);
    if (b.op === "save") {
      if (b.revision !== data.revision) throw Error("stale");
      if (!validPreferences(b.value) || JSON.stringify(b.value).length > 96000)
        throw Error("invalid");
      const active = b.value.away.active;
      const change =
        JSON.stringify(data.current.away) !== JSON.stringify(b.value.away) ||
        JSON.stringify(data.current.levels) !== JSON.stringify(b.value.levels);
      if (
        active &&
        change &&
        (b.approved !== true ||
          a.kind !== "imap" ||
          [...accounts.values()].filter(
            (x) => x.kind === "smtp" && x.address === a.address,
          ).length !== 1)
      )
        throw Error("scope");
      data.versions = [
        { at: Date.now(), value: data.current },
        ...data.versions,
      ].slice(0, 8);
      data.current = b.value;
      data.revision = randomUUID();
      if (change) data.since = Date.now();
      store.writeFeature("replies", b.id, data);
    }
    return data;
  }
  async function receive(id, a, before, next) {
    if (!before || a.kind !== "imap" || before.epoch !== next.epoch) return;
    const { current: p, since } = get(id);
    const out = [...accounts.values()].filter(
      (x) => x.kind === "smtp" && x.address === a.address,
    );
    if (out.length !== 1) return;
    const seen = store.feature("vacation", id) ?? {};
    const latest = Math.max(0, ...before.rows.map((r) => Number(r.id)));
    for (const row of next.rows
      .filter((r) => Number(r.id) > latest)
      .slice(0, 20)) {
      const sender = (row.sender ?? row.from).toLowerCase();
      if (
        accounts.get(id) !== a ||
        !row.messageId ||
        !row.date ||
        row.date < since ||
        !canReply(
          p.away,
          row,
          [...accounts.values()].map((x) => x.address),
          seen[sender] ?? 0,
        )
      )
        continue;
      if (
        p.levels[category(row.subject)] !== "auto" ||
        get(id).since !== since ||
        !get(id).current.away.active ||
        !Array.from(accounts.values()).includes(out[0])
      )
        continue;
      try {
        mailbox(sender);
        seen[sender] = Date.now();
        store.writeFeature("vacation", id, seen, 345600000);
        await socket(out[0], null, {
          draft: {
            to: [sender],
            cc: [],
            bcc: [],
            subject: "Re: " + row.subject,
            text: p.away.text,
            headers: { "Auto-Submitted": "auto-replied" },
            messageId: "<" + randomUUID() + "@" + a.address.split("@")[1] + ">",
          },
        });
      } catch {
        /* No retry when delivery may have succeeded. */
      }
    }
  }
  return { get, run, receive };
}
