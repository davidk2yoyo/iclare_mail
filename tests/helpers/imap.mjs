// A small in-memory IMAP server so tests exercise the real client and protocol.
import { createServer } from "node:net";
import { once } from "node:events";
const q = (s) =>
  s === null || s === undefined
    ? "NIL"
    : '"' + String(s).replace(/(["\\])/g, "\\$1") + '"';
export async function imapServer({
  move = true,
  delimiter = "/",
  disconnectMove = 0,
  gmail = false,
  rejectPeek = false,
  uidplus = true,
  prefix = "",
  folders,
}) {
  // folders: { path: { use, noselect, messages: [{ from, to, subject, flags, body }] } }
  let moves = 0;
  let validity = 100;
  const boxes = new Map();
  const add = (path, f = {}) =>
    boxes.set(path, {
      use: f.use,
      noselect: f.noselect,
      validity: ++validity,
      next: (f.messages?.length ?? 0) + 1,
      messages: (f.messages ?? []).map((m, i) => ({
        date: Date.UTC(2026, 11, 1 + i, 12),
        body: "Hola",
        ...m,
        flags: new Set(m.flags),
        uid: i + 1,
      })),
    });
  for (const [path, f] of Object.entries(folders)) add(path, f);
  const log = [];
  let logins = 0;
  const sockets = new Set();
  const caps = () =>
    "IMAP4rev1 NAMESPACE SPECIAL-USE IDLE" +
    (gmail ? " X-GM-EXT-1" : "") +
    (move ? " MOVE" : "") +
    (uidplus ? " UIDPLUS" : "");
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let selected,
      readOnly,
      buffer = "";
    const say = (s) => socket.writable && socket.write(s + "\r\n");
    say("* OK [CAPABILITY " + caps() + "] ready");
    const inSet = (set, uid) =>
      set.split(",").some((part) => {
        const [a, b = a] = part
          .split(":")
          .map((x) => (x === "*" ? Infinity : Number(x)));
        return uid >= Math.min(a, b) && uid <= Math.max(a, b);
      });
    const pick = (set, uid) =>
      selected.messages.filter((m, i) => inSet(set, uid ? m.uid : i + 1));
    function tokens(line) {
      return [...line.matchAll(/"((?:[^"\\]|\\.)*)"|\([^)]*\)|[^\s]+/g)].map(
        (m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[0]),
      );
    }
    function search(args) {
      const t = tokens(args);
      let i = 0;
      const text = (m, k) => String(m[k] ?? "").toLowerCase();
      function one() {
        const k = t[i++].toUpperCase();
        const next = () => t[i++].toLowerCase();
        if (k === "NOT") {
          const child = one();
          return (m) => !child(m);
        }
        if (k === "HEADER") {
          next();
          next();
          return (m) => m.attachment;
        }
        if (k === "ALL") return () => true;
        if (k === "UNDELETED") return (m) => !m.flags.has("\\Deleted");
        if (k === "UNSEEN") return (m) => !m.flags.has("\\Seen");
        if (k === "FLAGGED") return (m) => m.flags.has("\\Flagged");
        if (["SINCE", "SENTSINCE", "BEFORE", "SENTBEFORE"].includes(k)) {
          const at = Date.parse(next() + " UTC");
          return (m) => (k.endsWith("SINCE") ? m.date >= at : m.date < at);
        }
        if (k === "UID") {
          const set = next();
          return (m) => inSet(set, m.uid);
        }
        if (k === "TEXT") {
          const v = next();
          return (m) =>
            ["from", "to", "subject", "body"].some((x) =>
              text(m, x).includes(v),
            );
        }
        if (["FROM", "TO", "SUBJECT", "BODY"].includes(k)) {
          const v = next();
          return (m) => text(m, k.toLowerCase()).includes(v);
        }
        if (k === "OR") {
          const a = one(),
            b = one();
          return (m) => a(m) || b(m);
        }
        throw Error("search " + k);
      }
      const tests = [];
      while (i < t.length) tests.push(one());
      return selected.messages.filter((m) => tests.every((f) => f(m)));
    }
    const people = (s) => {
      if (!s) return "NIL";
      const [, name, address = s] = /^(.*) <(.+)>$/.exec(s) ?? [];
      const [box, host] = address.split("@");
      return "((" + [q(name ?? box), "NIL", q(box), q(host)].join(" ") + "))";
    };
    function item(m, i, want) {
      const out = ["UID " + m.uid];
      if (gmail && /X-GM-LABELS/i.test(want))
        out.push("X-GM-LABELS (" + (m.labels ?? []).map(q).join(" ") + ")");
      if (/FLAGS/i.test(want))
        out.push("FLAGS (" + [...m.flags].join(" ") + ")");
      if (/ENVELOPE/i.test(want)) {
        const p = people(m.from);
        out.push(
          "ENVELOPE (" +
            [
              q(new Date(m.date).toUTCString()),
              q(m.subject),
              p,
              p,
              p,
              people(m.to),
              people(m.cc),
              people(m.bcc),
              "NIL",
              q(m.messageId || "<" + m.uid + "." + m.date + "@example.test>"),
            ].join(" ") +
            ")",
        );
      }
      if (/BODYSTRUCTURE/i.test(want) && m.eml)
        out.push(
          'BODYSTRUCTURE (("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" 45 1)("APPLICATION" "OCTET-STREAM" ("NAME" "original.eml") NIL NIL "8BIT" ' +
            Buffer.byteLength(m.eml) +
            ' NIL ("ATTACHMENT" ("FILENAME" "original.eml"))) "MIXED")',
        );
      else if (/BODYSTRUCTURE/i.test(want) && m.invite)
        out.push(
          'BODYSTRUCTURE (("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" 45 1)("TEXT" "CALENDAR" ("CHARSET" "utf-8" "METHOD" "REQUEST") NIL NIL "8BIT" ' +
            Buffer.byteLength(m.invite) +
            ' 1) "ALTERNATIVE")',
        );
      else if (/BODYSTRUCTURE/i.test(want) && m.attachment)
        out.push(
          'BODYSTRUCTURE (("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" 45 1)("APPLICATION" "PDF" ("NAME" "detail.pdf") NIL NIL "BASE64" 240 NIL ("ATTACHMENT" ("FILENAME" "detail.pdf"))) "MIXED")',
        );
      else if (/BODYSTRUCTURE/i.test(want))
        out.push(
          'BODYSTRUCTURE ("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" ' +
            Buffer.byteLength(m.body) +
            " 1)",
        );
      for (const [, part, range] of want.matchAll(
        /BODY(?:\.PEEK)?\[([^\]]*)\](<[\d.]+>)?/gi,
      )) {
        const value =
          m.pdf && part === "2.MIME"
            ? "Content-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            : m.pdf && part === "2"
              ? Buffer.from(m.pdf).toString("base64")
              : m.eml && part === "2.MIME"
                ? "Content-Type: application/octet-stream\r\n\r\n"
                : m.invite && part === "2.MIME"
                  ? "Content-Type: text/calendar; charset=utf-8\r\n\r\n"
                  : m.invite && part === "2"
                    ? m.invite
                    : m.eml && part === "2"
                      ? m.eml
                      : /HEADER/i.test(part)
                        ? (m.references
                            ? "References: " + m.references + "\r\n"
                            : "") + "\r\n"
                        : /MIME/i.test(part)
                          ? "Content-Type: text/plain; charset=utf-8\r\n\r\n"
                          : range && !range.startsWith("<0")
                            ? ""
                            : m.body;
        out.push(
          "BODY[" +
            part +
            "]" +
            (range ? "<" + parseInt(range.slice(1)) + ">" : "") +
            " {" +
            Buffer.byteLength(value) +
            "}\r\n" +
            value,
        );
      }
      return "* " + (i + 1) + " FETCH (" + out.join(" ") + ")";
    }
    function remove(list) {
      for (const m of list) {
        const i = selected.messages.indexOf(m);
        selected.messages.splice(i, 1);
        say("* " + (i + 1) + " EXPUNGE");
      }
    }
    function copy(list, target) {
      const ids = list.map((m) => {
        const uid = target.next++;
        target.messages.push({ ...m, flags: new Set(m.flags), uid });
        return uid;
      });
      return (
        "[COPYUID " +
        target.validity +
        " " +
        list.map((m) => m.uid).join(",") +
        " " +
        ids.join(",") +
        "]"
      );
    }
    function run(line) {
      const [, tag, rest] = line.match(/^(\S+) (.*)$/);
      let [, cmd, args = ""] = rest.match(/^((?:UID )?\S+) ?(.*)$/i);
      cmd = cmd.toUpperCase();
      log.push(cmd === "LOGIN" ? "LOGIN" : rest);
      const ok = (s = "done") => say(tag + " OK " + s);
      const no = (s) => say(tag + " NO " + s);
      const t = tokens(args);
      const uid = cmd.startsWith("UID ");
      switch (cmd) {
        case "CAPABILITY":
          say("* CAPABILITY " + caps());
          return ok();
        case "LOGIN":
          logins++;
          return ok("[CAPABILITY " + caps() + "] in");
        case "NAMESPACE":
          say("* NAMESPACE ((" + q(prefix) + " " + q(delimiter) + ")) NIL NIL");
          return ok();
        case "LIST":
        case "LSUB":
          if (t[1] === "") {
            say('* LIST (\\Noselect) "/" ""');
            return ok();
          }
          for (const [path, b] of boxes)
            if (t[1] !== "INBOX" || path === "INBOX")
              say(
                "* " +
                  cmd +
                  " (" +
                  [b.use, b.noselect && "\\Noselect"]
                    .filter(Boolean)
                    .join(" ") +
                  ") " +
                  q(delimiter) +
                  " " +
                  q(path),
              );
          return ok();
        case "STATUS": {
          const b = boxes.get(t[0]);
          if (!b || b.noselect) return no("missing");
          say(
            "* STATUS " +
              q(t[0]) +
              " (MESSAGES " +
              b.messages.length +
              " UIDNEXT " +
              b.next +
              " UIDVALIDITY " +
              b.validity +
              " UNSEEN " +
              b.messages.filter((m) => !m.flags.has("\\Seen")).length +
              ")",
          );
          return ok();
        }
        case "SELECT":
        case "EXAMINE": {
          const b = boxes.get(t[0]);
          if (!b || b.noselect) return no("[NONEXISTENT] missing");
          selected = b;
          readOnly = cmd === "EXAMINE";
          say("* FLAGS (\\Seen \\Flagged \\Deleted)");
          say("* OK [PERMANENTFLAGS (\\Seen \\Flagged \\Deleted \\*)] ok");
          say("* " + b.messages.length + " EXISTS");
          say("* OK [UIDVALIDITY " + b.validity + "] ok");
          say("* OK [UIDNEXT " + b.next + "] ok");
          return ok(cmd === "SELECT" ? "[READ-WRITE]" : "[READ-ONLY]");
        }
        case "UID SEARCH":
          say(
            "* SEARCH " +
              search(args)
                .map((m) => m.uid)
                .join(" "),
          );
          return ok();
        case "FETCH":
        case "UID FETCH": {
          const want = args.slice(args.indexOf(" ") + 1);
          if (rejectPeek && /BODY\.PEEK\[\d/.test(want))
            return no("unsupported");
          for (const m of pick(t[0], uid)) {
            // Like a real server: reading without PEEK marks as read.
            if (!readOnly && /BODY\[/i.test(want)) m.flags.add("\\Seen");
            say(item(m, selected.messages.indexOf(m), want));
          }
          return ok();
        }
        case "UID STORE": {
          const flags = args.match(/\(([^)]*)\)/)[1].split(" ");
          for (const m of pick(t[0], true))
            for (const f of flags)
              m.flags[t[1].startsWith("+") ? "add" : "delete"](f);
          return ok();
        }
        case "UID COPY":
        case "UID MOVE": {
          if (cmd === "UID MOVE" && !move) return say(tag + " BAD unknown");
          const target = boxes.get(t[1]);
          if (!target) return no("[TRYCREATE] missing");
          const list = pick(t[0], true);
          const code = copy(list, target);
          if (cmd === "UID MOVE") remove(list);
          if (++moves === disconnectMove) return socket.destroy();
          return ok(uidplus ? code : "done");
        }
        case "UID EXPUNGE":
          remove(pick(t[0], true).filter((m) => m.flags.has("\\Deleted")));
          return ok();
        case "CREATE":
          if (boxes.has(t[0])) return no("[ALREADYEXISTS] exists");
          add(t[0]);
          return ok();
        case "RENAME": {
          const from = t[0],
            to = t[1],
            prefix = delimiter ? from + delimiter : "";
          for (const [key, box] of [...boxes])
            if (key === from || (prefix && key.startsWith(prefix))) {
              boxes.set(to + key.slice(from.length), box);
              boxes.delete(key);
            }
          return ok();
        }
        case "DELETE":
          boxes.delete(t[0]);
          return ok();
        case "LOGOUT":
          say("* BYE");
          ok();
          return socket.end();
        case "ID":
        case "NOOP":
        case "ENABLE":
        case "SUBSCRIBE":
        case "UNSUBSCRIBE":
          return ok();
        default:
          return say(tag + " BAD unsupported " + cmd);
      }
    }
    socket.on("data", (d) => {
      buffer += d.toString();
      let i;
      while ((i = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        try {
          run(line);
        } catch (e) {
          log.push("ERROR " + e.message);
          say(line.split(" ")[0] + " BAD " + e.message);
        }
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    port: server.address().port,
    boxes,
    log,
    add,
    logins: () => logins,
    cut: () => sockets.forEach((s) => s.destroy()),
    close: () => {
      sockets.forEach((s) => s.destroy());
      server.close();
    },
  };
}
