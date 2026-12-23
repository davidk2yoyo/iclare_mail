import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { desktop } from "../db/desktop.mjs";
import { provider } from "../src/provider.ts";
test("SQLite bounded delta, recovery, expiry and notes", () => {
  const { db, sync } = desktop();
  assert.equal(sync("a", provider), 5);
  assert.throws(() =>
    sync("a", {
      changes: () => {
        throw Error();
      },
    }),
  );
  assert.equal(sync("a", provider), 10);
  db.exec("INSERT INTO notes VALUES ('a','1','ok')");
  sync("a", provider, 7, 5, Date.now() + 1e10);
  assert.equal(db.prepare("select count(*) n from headers").get().n, 0);
  assert.equal(db.prepare("select count(*) n from notes").get().n, 1);
  db.close();
});
test("PostgreSQL migration, isolation, full text, embeddings, revocation and quota", async () => {
  const db = await PGlite.create({ extensions: { vector } });
  try {
    await db.exec(readFileSync("db/001.sql", "utf8"));
    await db.exec(readFileSync("db/002.sql", "utf8"));
    const id = "'00000000-0000-4000-8000-000000000001'",
      other = id.replace("1'", "2'"),
      keys = [id, id, id].join(",");
    const runtime = "SET ROLE iclare_runtime; SET search_path=iclare,public;";
    await db.exec(`SET search_path=iclare,public;
 INSERT INTO accounts(tenant_id,owner_id,id,provider) VALUES (${keys},'demo');
 INSERT INTO messages(tenant_id,owner_id,account_id,external_id,revision,subject,sender,received_at,expires_at) VALUES (${keys},'m','1','unpaid invoice','mock',now(),now()+interval '1 day');
 ${runtime}`);
    const count = async (table) =>
      (await db.query("select * from " + table)).rows.length;
    assert.equal(await count("accounts"), 0);
    await db.exec(`SET app.tenant=${id};SET app.principal=${id}`);
    assert.equal(
      await count(
        "messages where document @@ plainto_tsquery('simple','invoice')",
      ),
      1,
    );
    await assert.rejects(count("credentials"));
    assert.equal(await count("embeddings"), 0);
    await db.exec(
      "RESET ROLE;UPDATE accounts SET mode='cloud',cloud_until=now()+interval '1 day',semantic_until=now()+interval '1 hour';" +
        runtime,
    );
    const canRead = async (op) =>
      (await db.query(`select may_read(${id},${id},'m','${op}') as ok`)).rows[0]
        .ok;
    assert.equal(await canRead("get_email"), false);
    await db.exec(`RESET ROLE;
    INSERT INTO agents VALUES (${keys},'read');
    INSERT INTO permissions VALUES (${keys},${id},'m','get_email',now()+interval '1 hour');
     INSERT INTO embeddings VALUES (${keys},'m','test',array_fill(1::real,ARRAY[384])::vector,now()+interval '1 day');
 ${runtime}`);
    assert.equal(await canRead("get_email"), true);
    assert.equal(await canRead("summarize_email"), false);
    assert.equal(await count("embeddings"), 1);
    await db.exec(
      "RESET ROLE;UPDATE accounts SET semantic_until=null;" + runtime,
    );
    assert.equal(await count("embeddings"), 0);
    await db.exec("SET app.tenant=" + other);
    assert.equal(await count("messages"), 0);
    await assert.rejects(
      db.exec(`INSERT INTO comments VALUES (${keys},${id},'m','x')`),
    );
    await db.exec(`SET app.tenant=${id};SET app.principal=${other}`);
    assert.equal(await count("messages"), 0);
    await db.exec("RESET ROLE");
    assert.equal(await count("embeddings"), 0);
    await assert.rejects(
      db.exec("UPDATE accounts SET used_bytes=quota_bytes+1"),
    );
  } finally {
    await db.close();
  }
});
