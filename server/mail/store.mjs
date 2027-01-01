// SPDX-License-Identifier: Apache-2.0
// Mail kept on this device. Its own file, so its size never touches saved sessions.
// Addresses, folder names, headers and text are encrypted. Only numbers stay readable.
import { DatabaseSync } from "node:sqlite";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { media } from "./media.mjs";
export const UNREAD = 1,
  STARRED = 2,
  ANSWERED = 4;
const schema = `
  CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, payload BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS box (id INTEGER PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, payload BLOB NOT NULL, UNIQUE(account,name));
  CREATE TABLE IF NOT EXISTS mail (box INTEGER NOT NULL, uid INTEGER NOT NULL, flags INTEGER NOT NULL, want INTEGER NOT NULL, size INTEGER NOT NULL, head BLOB NOT NULL, PRIMARY KEY(box,uid)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS body (id INTEGER PRIMARY KEY, box INTEGER NOT NULL, uid INTEGER NOT NULL, size INTEGER NOT NULL, words BLOB NOT NULL, content BLOB NOT NULL, UNIQUE(box,uid));
  CREATE INDEX IF NOT EXISTS mail_size ON mail(box,want,size);
  CREATE INDEX IF NOT EXISTS body_size ON body(box,uid,size);
`;
// Texts saved before this one had lost the design of the message.
const shape = 2;
export function mailStore(path, secret) {
  const derive = (use) =>
    Buffer.from(hkdfSync("sha256", secret, "iClare", "mail-copy:" + use, 32));
  const key = derive("content"),
    names = derive("names");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA auto_vacuum=INCREMENTAL");
  db.exec("PRAGMA journal_mode=WAL");
  db.exec("PRAGMA synchronous=NORMAL");
  db.exec(schema);
  if (
    !db
      .prepare("PRAGMA table_info(body)")
      .all()
      .some((c) => c.name === "shape")
  )
    db.exec("ALTER TABLE body ADD COLUMN shape INTEGER NOT NULL DEFAULT 1");
  const prepared = new Map();
  const sql = (text) => {
    if (!prepared.has(text)) prepared.set(text, db.prepare(text));
    return prepared.get(text);
  };
  function seal(place, value) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(place));
    const data = Buffer.concat([
      c.update(deflateRawSync(Buffer.from(JSON.stringify(value)))),
      c.final(),
    ]);
    return Buffer.concat([iv, c.getAuthTag(), data]);
  }
  function unseal(place, blob) {
    const data = Buffer.from(blob);
    const d = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    d.setAAD(Buffer.from(place));
    d.setAuthTag(data.subarray(12, 28));
    return JSON.parse(
      inflateRawSync(
        Buffer.concat([d.update(data.subarray(28)), d.final()]),
      ).toString(),
    );
  }
  function batch(work) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      db.exec("COMMIT");
      return value;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function wipe() {
    batch(() => {
      for (const t of ["meta", "box", "mail", "body"])
        db.exec("DELETE FROM " + t);
    });
    db.exec("PRAGMA incremental_vacuum");
  }
  // This is only a copy. If the key changed, start over instead of failing.
  try {
    const row = sql("SELECT payload FROM meta WHERE name='check'").get();
    if (row) unseal("check", row.payload);
    else throw Error("new");
  } catch {
    wipe();
    sql("INSERT INTO meta (name,payload) VALUES ('check',?)").run(
      seal("check", 1),
    );
  }
  const hashed = (value) =>
    createHmac("sha256", names).update(value).digest("hex").slice(0, 32);
  const owner = (account) => hashed("account:" + account);
  const named = (account, folder) => hashed(account + "\n" + folder);
  const place = (kind, box, uid) => [kind, box, uid].join(":");
  const slot = (account, folder) =>
    sql("SELECT id,payload FROM box WHERE account=? AND name=?").get(
      owner(account),
      named(account, folder),
    );
  function box(account, folder) {
    const row = slot(account, folder);
    return row && { ...unseal("box:" + row.id, row.payload), box: row.id };
  }
  function saveBox(account, folder, { box: _, ...state }) {
    let row = slot(account, folder);
    row ??= {
      id: Number(
        sql("INSERT INTO box (account,name,payload) VALUES (?,?,?)").run(
          owner(account),
          named(account, folder),
          Buffer.alloc(0),
        ).lastInsertRowid,
      ),
    };
    sql("UPDATE box SET payload=? WHERE id=?").run(
      seal("box:" + row.id, { ...state, folder }),
      row.id,
    );
    return row.id;
  }
  const boxes = (account) =>
    sql("SELECT id,payload FROM box WHERE account=?")
      .all(owner(account))
      .filter((r) => r.payload.length)
      .map((r) => ({ ...unseal("box:" + r.id, r.payload), box: r.id }));
  function empty(id) {
    sql("DELETE FROM mail WHERE box=?").run(id);
    sql("DELETE FROM body WHERE box=?").run(id);
  }
  function dropBox(account, folder) {
    const row = slot(account, folder);
    if (!row) return;
    batch(() => {
      empty(row.id);
      sql("DELETE FROM box WHERE id=?").run(row.id);
    });
  }
  function renameBox(account, from, to) {
    const state = box(account, from);
    if (!state) return;
    dropBox(account, to);
    sql("UPDATE box SET name=?, payload=? WHERE id=?").run(
      named(account, to),
      seal("box:" + state.box, { ...state, box: undefined, folder: to }),
      state.box,
    );
  }
  function drop(account) {
    batch(() => {
      for (const { id } of sql("SELECT id FROM box WHERE account=?").all(
        owner(account),
      ))
        empty(id);
      sql("DELETE FROM box WHERE account=?").run(owner(account));
    });
    db.exec("PRAGMA incremental_vacuum");
  }
  function remove(id, uids) {
    for (const uid of uids) {
      sql("DELETE FROM mail WHERE box=? AND uid=?").run(id, uid);
      sql("DELETE FROM body WHERE box=? AND uid=?").run(id, uid);
    }
  }
  function insert(id, { uid, flags, want, head }) {
    const blob = seal(place("mail", id, uid), head);
    sql(
      "INSERT OR REPLACE INTO mail (box,uid,flags,want,size,head) VALUES (?,?,?,?,?,?)",
    ).run(id, uid, flags, want, blob.length, blob);
  }
  const settled = (id, uid) =>
    sql("UPDATE body SET shape=? WHERE box=? AND uid=?").run(shape, id, uid);
  function setBody(id, uid, content, words) {
    const urls = content[media];
    const a = seal(place("words", id, uid), words),
      b = seal(place("body", id, uid), { content, ...(urls && { urls }) });
    sql(
      "INSERT OR REPLACE INTO body (box,uid,size,words,content,shape) VALUES (?,?,?,?,?,?)",
    ).run(id, uid, a.length + b.length, a, b, content.tree ? 1 : shape);
  }
  const has = (id, uid) =>
    !!sql("SELECT 1 FROM mail WHERE box=? AND uid=?").get(id, uid);
  function body(id, uid) {
    const row = sql("SELECT content FROM body WHERE box=? AND uid=?").get(
      id,
      uid,
    );
    if (!row) return;
    const { content, urls } = unseal(place("body", id, uid), row.content);
    if (urls)
      Object.defineProperty(content, media, { value: urls, enumerable: true });
    return content;
  }
  const words = (id, uid) => {
    const row = sql("SELECT words FROM body WHERE box=? AND uid=?").get(
      id,
      uid,
    );
    return row ? unseal(place("words", id, uid), row.words) : "";
  };
  const open = (id, r) => ({
    ...unseal(place("mail", id, r.uid), r.head),
    id: String(r.uid),
    unread: !!(r.flags & UNREAD),
    flagged: !!(r.flags & STARRED),
    ...(r.flags & ANSWERED ? { answered: true } : {}),
  });
  return {
    path,
    batch,
    box,
    boxes,
    saveBox,
    dropBox,
    renameBox,
    drop,
    remove,
    insert,
    has,
    body,
    words,
    setBody,
    wipe() {
      wipe();
      sql("INSERT INTO meta (name,payload) VALUES ('check',?)").run(
        seal("check", 1),
      );
    },
    /** Newest first. */
    rows(id, { before = Infinity, limit = 100 } = {}) {
      const top = Number.isFinite(before) ? before : 4294967296;
      return sql(
        "SELECT uid,flags,head FROM mail WHERE box=? AND uid<? ORDER BY uid DESC LIMIT ?",
      )
        .all(id, top, limit)
        .map((r) => open(id, r));
    },
    flags: (id) =>
      new Map(
        sql("SELECT uid,flags,want FROM mail WHERE box=?")
          .all(id)
          .map((r) => [r.uid, r]),
      ),
    mark(id, uid, flags, want) {
      sql("UPDATE mail SET flags=?, want=? WHERE box=? AND uid=?").run(
        flags,
        want,
        id,
        uid,
      );
    },
    patch(id, uids, on, off) {
      const text = "UPDATE mail SET flags=(flags|?)&~? WHERE box=?";
      if (!uids) sql(text).run(on, off, id);
      else
        for (const uid of uids) sql(text + " AND uid=?").run(on, off, id, uid);
    },
    skip(id, uid) {
      sql("UPDATE mail SET want=0 WHERE box=? AND uid=?").run(id, uid);
    },
    pending: (id, limit) =>
      sql(
        "SELECT m.uid FROM mail m LEFT JOIN body b ON b.box=m.box AND b.uid=m.uid WHERE m.box=? AND m.want=1 AND b.id IS NULL ORDER BY m.uid DESC LIMIT ?",
      )
        .all(id, limit)
        .map((r) => r.uid),
    /** Saved without its design. The old text stays until the new one arrives. */
    outdated(id, limit) {
      const found = [];
      let next = 4294967296;
      for (;;) {
        const part = sql(
          "SELECT b.uid FROM body b JOIN mail m ON m.box=b.box AND m.uid=b.uid WHERE b.box=? AND b.shape<? AND m.want=1 AND b.uid<? ORDER BY b.uid DESC LIMIT 100",
        ).all(id, shape, next);
        for (const { uid } of part) {
          // Plain text lost nothing.
          if (!body(id, uid)?.tree) settled(id, uid);
          else if (found.push(uid) === limit) return found;
        }
        if (part.length < 100) return found;
        next = part.at(-1).uid;
      }
    },
    settled,
    /** A moved message keeps what was already downloaded. */
    move(from, uids, to, next) {
      uids.forEach((uid, i) => {
        const r = sql(
          "SELECT uid,flags,want,head FROM mail WHERE box=? AND uid=?",
        ).get(from, uid);
        if (!r) return;
        const head = unseal(place("mail", from, uid), r.head);
        const kept = body(from, uid),
          text = kept && words(from, uid);
        remove(from, [uid]);
        insert(to, { uid: next[i], flags: r.flags, want: r.want, head });
        if (kept) setBody(to, next[i], kept, text);
      });
    },
    usage(account) {
      const own = account
        ? " WHERE box IN (SELECT id FROM box WHERE account=?)"
        : "";
      const args = account ? [owner(account)] : [];
      const m = sql(
        "SELECT COUNT(*) n, COALESCE(SUM(size),0) s, COALESCE(SUM(want),0) w FROM mail" +
          own,
      ).get(...args);
      const b = sql(
        "SELECT COUNT(*) n, COALESCE(SUM(size),0) s FROM body" + own,
      ).get(...args);
      return { messages: m.n, wanted: m.w, texts: b.n, bytes: m.s + b.s };
    },
    waiting(account) {
      return sql(
        "SELECT COUNT(*) n FROM mail m JOIN box x ON x.id=m.box LEFT JOIN body b ON b.box=m.box AND b.uid=m.uid WHERE x.account=? AND m.want=1 AND b.id IS NULL",
      ).get(owner(account)).n;
    },
    close: () => db.close(),
  };
}
