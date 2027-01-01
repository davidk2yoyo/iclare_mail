import { DatabaseSync } from "node:sqlite";
import {
  createHash,
  hkdfSync,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { dirname, join } from "node:path";
import { limit } from "./readers.mjs";
import { mailStore } from "./store.mjs";
export function identity(a) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        a.manual
          ? [a.kind, a.host, a.address, a.port, a.login]
          : [a.kind, a.host ?? "", a.address],
      ),
    )
    .digest("hex");
}
// The optional on-disk cache needs an operator-managed key independent of the AI vault.
export function checkpoints(path, secret) {
  const key = secret ? Buffer.from(secret, "base64") : randomBytes(32);
  if (key.length !== 32 || Boolean(path) !== Boolean(secret))
    throw Error(
      "Set both ICLARE_CACHE_PATH and ICLARE_CACHE_KEY (base64, 32 bytes)",
    );
  const db = new DatabaseSync(path || ":memory:");
  db.exec(
    "CREATE TABLE IF NOT EXISTS inbox_window_v1 (id TEXT PRIMARY KEY, payload BLOB NOT NULL, expires INTEGER NOT NULL)",
  );
  // Zero is reserved for an explicitly saved connection with no local expiry.
  db.exec(
    "CREATE INDEX IF NOT EXISTS inbox_expiry ON inbox_window_v1(expires) WHERE expires <> 0",
  );
  const expire = db.prepare(
    "DELETE FROM inbox_window_v1 WHERE expires <> 0 AND expires<=?",
  );
  const purge = () => expire.run(Date.now());
  const fetchRow = db.prepare("SELECT payload FROM inbox_window_v1 WHERE id=?");
  const featureKey = (id) =>
    id.startsWith("v2:")
      ? hkdfSync("sha256", key, "iClare", id.split(":")[1], 32)
      : key;
  function save(id, snapshot, expires) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", featureKey(id), iv);
    cipher.setAAD(Buffer.from(id));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(snapshot)),
      cipher.final(),
    ]);
    db.prepare(
      "INSERT OR REPLACE INTO inbox_window_v1 (id,payload,expires) VALUES (?,?,?)",
    ).run(id, Buffer.concat([iv, cipher.getAuthTag(), data]), expires);
  }
  purge();
  let kept;
  return {
    /** Mail saved on this device. Opened on first use, in a separate file. */
    mail: () =>
      (kept ??= mailStore(
        path && path !== ":memory:"
          ? join(dirname(path), "mail-copy.sqlite")
          : ":memory:",
        key,
      )),
    writeFeature(feature, id, value, ttl = 0) {
      save("v2:" + feature + ":" + id, value, ttl ? Date.now() + ttl : 0);
    },
    feature(feature, id) {
      return this.load("v2:" + feature + ":" + id);
    },
    /** All of it is written, or none. */
    together(job) {
      db.exec("BEGIN");
      try {
        const value = job();
        db.exec("COMMIT");
        return value;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    dropFeature(feature, id) {
      db.prepare("DELETE FROM inbox_window_v1 WHERE id=?").run(
        "v2:" + feature + ":" + id,
      );
    },
    clearFeatures(id) {
      db.prepare("DELETE FROM inbox_window_v1 WHERE id LIKE 'v2:%:'||?").run(
        id,
      );
    },
    persistent: !!path && path !== ":memory:",
    saveRules: (id, data, until) => save("rules:" + id, data, until ?? 0),
    journal(id) {
      const name = "agent:" + id;
      return {
        read: () => this.load(name),
        write: (value) => save(name, value, Date.now() + 86400000),
      };
    },
    remember(id, a) {
      if (!path || (!a.password && !a.refresh) || !a.remember)
        throw Error("config");
      save("session:" + id, a, a.until ?? 0);
    },
    forget(id) {
      this.drop("session:" + id);
    },
    sessions() {
      purge();
      return db
        .prepare("SELECT id FROM inbox_window_v1 WHERE id LIKE 'session:%'")
        .all()
        .map(({ id }) => [id.slice(8), this.load(id)]);
    },
    close() {
      kept?.close();
      db.close();
    },
    drop: (id) => db.prepare("DELETE FROM inbox_window_v1 WHERE id=?").run(id),
    load(id) {
      purge();
      const row = fetchRow.get(id);
      if (!row) return;
      const data = Buffer.from(row.payload);
      const cipher = createDecipheriv(
        "aes-256-gcm",
        featureKey(id),
        data.subarray(0, 12),
      );
      cipher.setAAD(Buffer.from(id));
      cipher.setAuthTag(data.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([
          cipher.update(data.subarray(28)),
          cipher.final(),
        ]).toString(),
      );
    },
    // Restoring a saved list is not a new provider sync.
    commit(id, before, next, at = Date.now()) {
      if (
        next.rows.length > limit ||
        new Set(next.rows.map((r) => r.id)).size !== next.rows.length
      )
        throw Error("window");
      const known = new Set(
        before?.epoch === next.epoch ? before.rows.map((r) => r.id) : [],
      );
      const delta = next.rows.filter((r) => !known.has(r.id)).length;
      const snapshot = { ...next, delta, at };
      save(id, snapshot, Date.now() + 86400000);
      return snapshot;
    },
  };
}
