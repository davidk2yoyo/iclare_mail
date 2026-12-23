import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
export function desktop(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL("desktop.sql", import.meta.url), "utf8"));
  return {
    db,
    sync(account, provider, days = 7, limit = 5, now = Date.now()) {
      if (
        !Number.isInteger(days) ||
        days < 1 ||
        days > 365 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100
      )
        throw Error("invalid window");
      db.exec("BEGIN IMMEDIATE");
      try {
        const cursor =
          db.prepare("SELECT cursor FROM sync WHERE account=?").get(account)
            ?.cursor ?? 0;
        const { items, next } = provider.changes(cursor, limit);
        db.prepare("DELETE FROM headers WHERE account=? AND expires<=?").run(
          account,
          now,
        );
        for (const m of items) {
          const expires = m.date + days * 86400000;
          if (expires > now)
            db.prepare("INSERT OR REPLACE INTO headers VALUES (?,?,?,?,?)").run(
              account,
              m.id,
              m.subject,
              m.from,
              expires,
            );
        }
        db.prepare("INSERT OR REPLACE INTO sync VALUES (?,?)").run(
          account,
          next,
        );
        db.exec("COMMIT");
        return next;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
