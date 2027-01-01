// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
const assert = (x, reason = "invalid") => {
  if (!x) throw Error(reason);
};
const fields = ["from", "to", "subject", "contains", "excludes"];
const strings = [...fields, "label", "move", "name"];
function validate(o) {
  assert(o && typeof o === "object" && ["all", "any"].includes(o.mode));
  const v = { mode: o.mode };
  for (const [k, x] of Object.entries(o)) {
    if (k === "mode") continue;
    if (strings.includes(k)) {
      assert(
        typeof x === "string" &&
          x.length <= (k === "move" ? 512 : 160) &&
          !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(x),
      );
      if (x.trim()) v[k] = x.trim();
    } else {
      assert(
        ["read", "star", "file", "trash", "archive"].includes(k) &&
          typeof x === "boolean",
      );
      if (x) v[k] = true;
    }
  }
  assert(fields.some((k) => v[k]) || v.file);
  assert([v.move, v.trash, v.archive].filter(Boolean).length <= 1);
  return v;
}
// Search only on the provider. Keep the preview bound to a fixed UID set and epoch.
export async function matching(client, box, op, hasAttachment) {
  const input = op.input;
  const epoch = String(box.uidValidity),
    high = Math.min(Number(box.uidNext) - 1, op.through ?? Infinity);
  assert(Number.isSafeInteger(high) && high >= 0, "changed");
  const uid = String((op.after ?? 0) + 1) + ":" + high;
  async function search(test) {
    if (!box.exists || high <= (op.after ?? 0)) return [];
    const ids = await client.search(
      { deleted: false, uid, ...test },
      { uid: true },
    );
    assert(
      Array.isArray(ids) &&
        ids.every(
          (i) => Number.isSafeInteger(i) && i > (op.after ?? 0) && i <= high,
        ),
      "changed",
    );
    return ids;
  }
  const sets = [];
  for (const key of fields)
    if (input[key]) {
      const term =
        key === "excludes"
          ? { not: { text: input[key] } }
          : { [key === "contains" ? "text" : key]: input[key] };
      sets.push(new Set(await search(term)));
    }
  if (input.file) {
    const ids = await search({ header: { "Content-Type": "multipart/" } }),
      files = new Set();
    for (let i = 0; i < ids.length; i += 100) {
      const rows = await client.fetchAll(
        ids.slice(i, i + 100).join(","),
        { uid: true, bodyStructure: true },
        { uid: true },
      );
      for (const row of rows)
        if (hasAttachment(row.bodyStructure)) files.add(row.uid);
    }
    sets.push(files);
  }
  const ids = [...new Set(sets.flatMap((s) => [...s]))]
    .filter((i) => input.mode === "any" || sets.every((s) => s.has(i)))
    .sort((a, b) => b - a);
  const rows = ids.length
    ? await client.fetchAll(
        ids.slice(0, 100).join(","),
        { uid: true, envelope: true },
        { uid: true },
      )
    : [];
  return {
    epoch,
    high,
    ids: ids.map(String),
    rows: rows.reverse().map((m) => ({
      id: String(m.uid),
      subject: String(m.envelope?.subject || "").slice(0, 200),
      from: m.envelope?.from?.[0]?.address || "",
    })),
  };
}
export function mailFilters(store, accounts, cache, socket) {
  const memory = new Map(),
    plans = new Map();
  const durable = (id) => !!(accounts.get(id)?.remember && store.persistent);
  const get = (id) =>
    (durable(id) ? store.feature("filters", id) : memory.get(id)) ?? {
      rules: [],
      events: [],
    };
  function save(id, state) {
    if (!accounts.has(id)) throw Error("expired");
    if (durable(id)) store.writeFeature("filters", id, state);
    else memory.set(id, state);
  }
  const call = (id, op) =>
    socket(accounts.get(id), null, { folderOp: true, folder: "INBOX", ...op });
  async function destination(id, v) {
    if (!v.move && !v.trash && !v.archive) return;
    const all = await call(id, { kind: "folders" });
    const f =
      all.find(
        (x) =>
          !x.closed &&
          (v.move
            ? x.path === v.move
            : x.role === (v.trash ? "trash" : "archive")),
      ) ??
      (v.archive && all.find((x) => !x.closed && x.role === "all"));
    assert(
      f &&
        f.path !== "INBOX" &&
        (!v.move ||
          !["trash", "junk", "all", "flagged", "sent", "drafts"].includes(
            f.role,
          )),
      "scope",
    );
    const { epoch } = await call(id, { kind: "identity", folder: f.path });
    return { path: f.path, epoch };
  }
  function changed(id, path) {
    const state = get(id);
    plans.delete(id);
    let affected = 0;
    for (const r of state.rules)
      if (
        r.target &&
        (r.target.path === path ||
          r.target.path.startsWith(path + "/") ||
          r.target.path.startsWith(path + "."))
      ) {
        affected++;
        r.paused = true;
        r.error = "destination";
      }
    if (affected) save(id, state);
    return affected;
  }
  function trim(id, epoch, ids, action) {
    const snap = cache.load(id);
    if (!snap || snap.epoch !== epoch) return;
    const set = new Set(ids);
    if (action === "move") snap.rows = snap.rows.filter((m) => !set.has(m.id));
    else
      for (const row of snap.rows) {
        if (!set.has(row.id)) continue;
        if (action === "read") row.unread = false;
        if (action === "star") row.flagged = true;
      }
    cache.commit(id, snap, snap);
  }
  async function apply(id, s, r, batch) {
    const v = r.input;
    // A crash or a lost receipt leaves the rule paused and cannot replay a write.
    r.paused = true;
    r.error = "interrupted";
    save(id, s);
    const subjects = new Map(batch.rows.map((m) => [m.id, m.subject]));
    for (let i = 0; i < batch.ids.length; i += 50) {
      if (!accounts.has(id)) throw Error("expired");
      const ids = batch.ids.slice(i, i + 50);
      const group = ids.map((uid) => ({
        key: randomUUID(),
        rule: r.id,
        epoch: r.epoch,
        message: uid,
        subject: subjects.get(uid),
        label: v.label,
        at: Date.now(),
        status: "uncertain",
        undo: [],
      }));
      s.events = [...group, ...s.events].slice(0, 1250);
      save(id, s);
      try {
        for (const action of [
          v.read && "read",
          v.star && "star",
          r.target && "move",
        ].filter(Boolean)) {
          const target = action === "move" ? r.target.path : undefined;
          const receipt = await call(id, {
            kind: "edit",
            ids,
            epoch: r.epoch,
            action,
            target,
            strict: true,
            targetEpoch: r.target?.epoch,
          });
          if (target)
            assert(receipt && receipt.ids.length === ids.length, "uncertain");
          for (const [i, e] of group.entries()) {
            if (target) {
              e.undo = e.undo.map((u) => ({ ...u, ids: [e.message] }));
              e.undo.push({ ...receipt, ids: [receipt.ids[i]] });
              e.moved = receipt.ids[i];
              e.folder = target;
              e.destEpoch = receipt.epoch;
            } else if (receipt?.ids.includes(e.message))
              e.undo.push({ ...receipt, ids: [e.message] });
          }
          trim(id, r.epoch, ids, action);
        }
        for (const e of group) e.status = "done";
        save(id, s);
      } catch {
        r.error = "uncertain";
        save(id, s);
        return;
      }
    }
    r.paused = false;
    delete r.error;
    r.high = batch.high;
    save(id, s);
  }
  async function sync(id, reservation) {
    const s = get(id);
    for (const r of s.rules) {
      if (r.paused) continue;
      try {
        const target = await destination(id, r.input);
        assert(JSON.stringify(target) === JSON.stringify(r.target), "scope");
        const guard = r.target && reservation;
        if (guard) assert(guard.epoch === r.epoch, "changed");
        // Recheck held messages against the server. Only these exact UIDs
        // may precede the watermark, so peers are never applied twice.
        const waiting = new Set(r.waiting ?? []);
        const batch = await call(id, {
          kind: "match",
          epoch: r.epoch,
          input: r.input,
          after: Math.min(
            r.high,
            ...Array.from(waiting, (uid) => Number(uid) - 1),
          ),
          through:
            guard?.through === undefined
              ? undefined
              : Math.max(r.high, guard.through),
        });
        assert(batch.epoch === r.epoch, "changed");
        const held = [];
        batch.ids = batch.ids.filter((uid) => {
          if (
            (Number(uid) <= r.high && !waiting.has(uid)) ||
            s.restored?.includes(r.epoch + ":" + uid)
          )
            return false;
          if (!guard?.held.has(uid)) return true;
          held.push(uid);
          return false;
        });
        if (held.length) r.waiting = held;
        else delete r.waiting;
        batch.high = Math.max(r.high, batch.high);
        if (batch.ids.length) await apply(id, s, r, batch);
        else if (batch.high > r.high || held.length !== waiting.size) {
          r.high = batch.high;
          save(id, s);
        }
      } catch (e) {
        r.paused = true;
        r.error = e.message === "scope" ? "destination" : "changed";
        save(id, s);
      }
    }
  }
  async function run(b, inspect, source) {
    const { id, op } = b,
      s = get(id);
    if (op === "list" && s.rules.some((r) => r.target && !r.paused)) {
      const all = await call(id, { kind: "folders" }).catch(() => undefined);
      for (const r of all ? s.rules : [])
        if (
          !r.paused &&
          r.target &&
          !all?.some((f) => f.path === r.target.path && !f.closed)
        ) {
          r.paused = true;
          r.error = "destination";
          save(id, s);
        }
    }
    const rule = s.rules.find((r) => r.id === b.rule);
    function record(action, r) {
      s.changes = [
        {
          id: randomUUID(),
          at: Date.now(),
          rule: r.id,
          action,
          name:
            r.input.name ||
            r.input.move ||
            r.input.from ||
            r.input.subject ||
            "",
        },
        ...(s.changes ?? []),
      ].slice(0, 150);
    }
    if (op === "preview") {
      const input = validate(b.input);
      const target = await destination(id, input);
      const batch = await call(id, { kind: "match", input });
      inspect?.(batch);
      const ticket = randomUUID();
      plans.set(id, {
        input,
        target,
        batch,
        ticket,
        until: Date.now() + 300000,
        rule: b.rule,
      });
      return {
        rows: batch.rows,
        count: batch.ids.length,
        ticket,
        target: target?.path,
      };
    }
    if (op === "activate") {
      const p = plans.get(id);
      assert(
        b.confirm === true &&
          p &&
          p.ticket === b.ticket &&
          p.until > Date.now() &&
          p.rule === b.rule &&
          (!b.rule || rule),
        "stale",
      );
      plans.delete(id);
      const { input, target, batch } = p;
      assert(input.label || input.read || input.star || target);
      assert(
        JSON.stringify(await destination(id, input)) === JSON.stringify(target),
        "scope",
      );
      const current = await call(id, {
        kind: "match",
        input,
        epoch: batch.epoch,
      });
      assert(
        current.epoch === batch.epoch &&
          (!b.apply || current.ids.join() === batch.ids.join()),
        "stale",
      );
      const r = {
        id: rule?.id ?? randomUUID(),
        source: rule ? rule.source : source,
        created: rule?.created ?? Date.now(),
        input,
        target,
        epoch: batch.epoch,
        high: current.high,
        paused: false,
      };
      if (rule) s.rules[s.rules.indexOf(rule)] = r;
      else {
        assert(s.rules.length < 100, "quota");
        s.rules.push(r);
      }
      record(rule ? "updated" : "created", r);
      if (b.apply === true && batch.ids.length) await apply(id, s, r, batch);
    } else if (op === "undo") {
      const e = s.events.find((e) => e.key === b.key);
      assert(e?.status === "done", "stale");
      e.status = "uncertain";
      save(id, s);
      const ops = [...e.undo].reverse();
      let restored;
      for (const u of ops) {
        const receipt = await call(id, {
          ...u,
          ids: restored ?? u.ids,
          kind: "edit",
          strict: true,
          targetEpoch: u.target ? e.epoch : undefined,
        });
        if (u.target) {
          assert(receipt?.ids.length === 1, "uncertain");
          restored = receipt.ids;
        }
      }
      // Restoring a message to INBOX allocates a new UID. Exclude that exact copy.
      if (restored)
        s.restored = [
          ...restored.map((uid) => e.epoch + ":" + uid),
          ...(s.restored ?? []),
        ].slice(0, 1250);
      e.status = "undone";
      delete e.label;
    } else if (op !== "list" && op !== "history") {
      assert(rule);
      plans.delete(id);
      if (op === "pause") rule.paused = true;
      else if (op === "remove") s.rules = s.rules.filter((v) => v !== rule);
      else if (op === "order") {
        const i = s.rules.indexOf(rule);
        const j = i + b.step;
        assert([1, -1].includes(b.step) && s.rules[j]);
        [s.rules[i], s.rules[j]] = [s.rules[j], s.rules[i]];
      } else throw Error("invalid");
      record(op, rule);
    }
    if (op !== "list" && op !== "history") save(id, s);
    return registry(id, s);
  }
  function registry(id, s = get(id)) {
    return {
      persistent: durable(id),
      rules: s.rules,
      changes: s.changes ?? [],
      events: s.events.map(({ undo, ...e }) => e),
    };
  }
  const decorate = (id, folder, page) => {
    const s = get(id);
    for (const row of page.rows) {
      const labels = s.events
        .filter(
          (e) =>
            e.label &&
            e.status === "done" &&
            (e.folder ?? "INBOX") === folder &&
            (e.destEpoch ?? e.epoch) === page.epoch &&
            (e.moved ?? e.message) === row.id,
        )
        .map((e) => e.label);
      if (labels.length)
        row.automationLabels = [
          ...new Set([...(row.automationLabels || []), ...labels]),
        ];
    }
  };
  /**
   * One way back for everything a rule has just moved, or nothing when the
   * list is not complete or each message needs several steps.
   */
  function way(id, ruleId, count) {
    const mine = get(id).events.filter(
      (e) => e.rule === ruleId && e.status === "done",
    );
    if (
      !count ||
      mine.length !== count ||
      mine.some((e) => e.undo.length !== 1)
    )
      return [];
    const groups = new Map();
    for (const { undo } of mine) {
      const { ids, ...rest } = undo[0];
      const key = JSON.stringify(rest);
      if (!groups.has(key)) groups.set(key, { ...rest, ids: [] });
      groups.get(key).ids.push(...ids);
    }
    // The server takes them back in small batches.
    return [...groups.values()].flatMap((g) =>
      Array.from({ length: Math.ceil(g.ids.length / 50) }, (_, i) => ({
        ...g,
        ids: g.ids.slice(i * 50, i * 50 + 50),
      })),
    );
  }
  /** What was moved up to that moment has returned. */
  function reverted(id, ruleId, until) {
    const s = get(id);
    for (const e of s.events)
      if (e.rule === ruleId && e.status === "done" && e.at <= until) {
        e.status = "undone";
        delete e.label;
      }
    save(id, s);
  }
  /** Messages a person put back are not sorted again. */
  function restored(id, epoch, uids) {
    const s = get(id);
    s.restored = [
      ...uids.map((uid) => epoch + ":" + uid),
      ...(s.restored ?? []),
    ].slice(0, 1250);
    save(id, s);
  }
  return {
    run,
    registry,
    sync,
    restored,
    way,
    reverted,
    isRestored: (id, epoch, uid) =>
      !!get(id).restored?.includes(epoch + ":" + uid),
    decorate,
    changed,
    moves: (id) => get(id).rules.some((r) => !r.paused && r.target),
    active: (id) => get(id).rules.some((r) => !r.paused),
    drop: (id) => {
      plans.delete(id);
      memory.delete(id);
    },
  };
}
