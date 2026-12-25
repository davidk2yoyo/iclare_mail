// Isolate AI profiles from mailbox sessions. Only native Windows supplies a protected root.
import { DatabaseSync } from "node:sqlite";
import { hkdfSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

export function localAi(path, root) {
  if ((path || root) && (!path || !Buffer.isBuffer(root) || root.length !== 32))
    throw Error("Incomplete AI vault configuration");
  const material = root
    ? Buffer.from(hkdfSync("sha256", root, "", "iclare-mail/ai-profile/v1", 32))
    : randomBytes(32);
  let db;
  try {
    db = new DatabaseSync(path ?? ":memory:");
    db.exec(readFileSync(new URL("./0001_ai.sql", import.meta.url), "utf8"));
    return {
      close: () => db.close(),
      env: {
        localRuntime: true,
        protectedAi: !!path,
        ICLARE_VAULT_KEY: material.toString("base64"),
        DB: {
          prepare: (sql) => ({
            bind: (...args) => ({
              first: () => db.prepare(sql).get(...args),
              run: () => ({ meta: db.prepare(sql).run(...args) }),
            }),
          }),
        },
      },
    };
  } catch (error) {
    db?.close();
    if (!path) throw error;
    // Preserve an unreadable file. Mail remains usable and the UI reports session-only AI.
    return localAi();
  } finally {
    material.fill(0);
  }
}
