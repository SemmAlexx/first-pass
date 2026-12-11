import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Store } from "../server/store.mjs";
const map = {
  external_id: "external_id",
  full_name: "full_name",
  email: "email",
  company: "company",
};
const source = readFileSync("fixtures/contacts.csv");
const reason = {
  note: "Reviewed synthetic source and target ownership",
  acceptQuarantine: true,
};
async function fresh(fn) {
  const s = new Store("rp_test_" + randomUUID().replaceAll("-", ""));
  await s.init();
  try {
    await fn(s);
  } finally {
    await s.query("DROP SCHEMA " + s.schema + " CASCADE");
    await s.close();
  }
}
async function planned(s, bytes = source) {
  const b = await s.upload("fixture.csv", bytes);
  return s.plan(b.id, map);
}
async function applied(s, bytes) {
  const b = await planned(s, bytes);
  return s.apply(b.id, { ...reason, planHash: b.plan_hash });
}
const logical = (rows) => rows.map(({ rev, ...r }) => r);
test("database is actual PostgreSQL and upload/preview never write target", () =>
  fresh(async (s) => {
    assert.match(
      (await s.query("SELECT version()")).rows[0].version,
      /PostgreSQL 19/,
    );
    const before = await s.contacts();
    const b = await planned(s);
    assert.deepEqual(await s.contacts(), before);
    assert.equal(await s.revision(), 1);
    assert.deepEqual(b.plan.counts, {
      create: 2,
      update: 1,
      unchanged: 1,
      quarantine: 4,
    });
    assert.ok(b.plan.targetFingerprint);
    assert.equal(b.events.length, 2);
  }));
test("review reason, exact hash and quarantine acknowledgement independently gate writes", () =>
  fresh(async (s) => {
    const b = await planned(s);
    for (const input of [
      { planHash: b.plan_hash, note: "x", acceptQuarantine: true },
      { ...reason, planHash: "wrong" },
      { note: reason.note, planHash: b.plan_hash, acceptQuarantine: false },
    ])
      await assert.rejects(s.apply(b.id, input));
    assert.equal((await s.contacts()).length, 3);
    assert.equal((await s.batch(b.id)).status, "planned");
    assert.equal(await s.revision(), 1);
  }));
test("apply commits exactly three changes and retains reconciliation/evidence", () =>
  fresh(async (s) => {
    const b = await applied(s);
    assert.equal(b.status, "applied");
    assert.equal(b.receipt.sourceRows, 8);
    assert.equal(b.receipt.writes, 3);
    assert.equal((await s.contacts()).length, 5);
    assert.equal((await s.query("SELECT * FROM changes")).rowCount, 3);
    assert.equal(
      (await s.contacts()).find((x) => x.external_id === "C-100").company,
      "Northstar Labs",
    );
    assert.equal(b.csv.rows.length, 8);
  }));
test("concurrent requests on independent connections produce one application event", () =>
  fresh(async (s) => {
    const b = await planned(s),
      other = new Store(s.schema);
    try {
      const results = await Promise.all([
        s.apply(b.id, { ...reason, planHash: b.plan_hash }),
        other.apply(b.id, { ...reason, planHash: b.plan_hash }),
      ]);
      assert.ok(results.every((x) => x.status === "applied"));
      assert.equal((await s.contacts()).length, 5);
      assert.equal(await s.revision(), 2);
      assert.equal(
        (await s.batch(b.id)).events.filter((e) => e.kind === "applied").length,
        1,
      );
    } finally {
      await other.close();
    }
  }));
test("an intervening edit makes an earlier preview stale without any import writes", () =>
  fresh(async (s) => {
    const b = await planned(s),
      c = (await s.contacts())[0];
    await s.edit(c.id, {
      ...c,
      company: "Later edit",
      note: "Keep a later operator edit",
    });
    await assert.rejects(
      s.apply(b.id, { ...reason, planHash: b.plan_hash }),
      /Target data changed/,
    );
    assert.equal((await s.contacts()).length, 3);
    assert.equal((await s.query("SELECT * FROM changes")).rowCount, 0);
    const newer = await s.plan(b.id, map);
    assert.notEqual(newer.plan_hash, b.plan_hash);
  }));
test("out-of-band SQL edits are caught by target fingerprint even without revision bump", () =>
  fresh(async (s) => {
    const b = await planned(s);
    await s.query(
      "UPDATE contacts SET company='Direct database edit' WHERE external_id='C-100'",
    );
    assert.equal(await s.revision(), 1);
    await assert.rejects(
      s.apply(b.id, { ...reason, planHash: b.plan_hash }),
      /snapshot changed/,
    );
    assert.equal((await s.contacts()).length, 3);
  }));
test("rollback restores logical values while advancing versions and preserving history", () =>
  fresh(async (s) => {
    const before = await s.contacts(),
      b = await applied(s);
    const out = await s.rollback(b.id, {
      note: "Restore the original synthetic directory",
    });
    const after = await s.contacts();
    assert.equal(out.status, "rolled_back");
    assert.deepEqual(logical(after), logical(before));
    assert.equal(after[0].rev, 3);
    assert.equal(after[1].rev, 1);
    assert.equal((await s.query("SELECT * FROM changes")).rowCount, 3);
    assert.equal(out.events.at(-1).kind, "rolled_back");
    await s.rollback(b.id, { note: "Duplicate rollback request" });
    assert.equal(await s.revision(), 3);
    await assert.rejects(
      s.apply(b.id, { ...reason, planHash: b.plan_hash }),
      /fresh preview/,
    );
    await assert.rejects(s.plan(b.id, map), /immutable/);
  }));
test("later edit of an affected contact refuses the entire rollback", () =>
  fresh(async (s) => {
    const b = await applied(s),
      c = (await s.contacts()).find((x) => x.external_id === "C-102");
    await s.edit(c.id, {
      ...c,
      company: "Protected later change",
      note: "A new operator change",
    });
    const before = await s.contacts(),
      revision = await s.revision();
    await assert.rejects(
      s.rollback(b.id, { note: "Attempt a conflicting rollback" }),
      /affected contact changed/,
    );
    assert.deepEqual(await s.contacts(), before);
    assert.equal(await s.revision(), revision);
    assert.equal((await s.batch(b.id)).status, "applied");
  }));
test("unrelated target edits survive a successful rollback", () =>
  fresh(async (s) => {
    const b = await applied(s),
      c = (await s.contacts()).find((x) => x.external_id === "C-101");
    await s.edit(c.id, {
      ...c,
      company: "Unrelated later work",
      note: "Change a contact outside this import",
    });
    await s.rollback(b.id, { note: "Revert this batch only" });
    const after = await s.contacts();
    assert.equal(after.length, 3);
    assert.equal(
      after.find((x) => x.id === c.id).company,
      "Unrelated later work",
    );
  }));
test("reuse of an earlier email blocks rollback atomically", () =>
  fresh(async (s) => {
    const b = await applied(
      s,
      Buffer.from(
        "external_id,full_name,email,company\nC-100,Morgan Lee,new@example.invalid,Northstar",
      ),
    );
    const other = (await s.contacts()).find((x) => x.external_id === "C-101");
    await s.edit(other.id, {
      ...other,
      email: "morgan@example.invalid",
      note: "Use a now available email",
    });
    const before = await s.contacts();
    await assert.rejects(
      s.rollback(b.id, { note: "Restore the previous email ownership" }),
      /earlier email/,
    );
    assert.deepEqual(await s.contacts(), before);
  }));
test("stale contact versions and email ownership conflicts retain all original values", () =>
  fresh(async (s) => {
    const c = (await s.contacts())[0],
      before = await s.contacts();
    await assert.rejects(
      s.edit(c.id, { ...c, rev: 99, note: "Use an outdated version" }),
      /Contact changed/,
    );
    await assert.rejects(
      s.edit(c.id, {
        ...c,
        email: "avery@example.invalid",
        note: "Try a conflicting email",
      }),
      /already belongs/,
    );
    assert.deepEqual(await s.contacts(), before);
  }));
test("transaction failure leaves no partial contacts, changes or completion receipt", () =>
  fresh(async (s) => {
    const b = await planned(s);
    await s.query(
      "ALTER TABLE contacts ADD CONSTRAINT deliberate_test_failure CHECK (external_id<>'C-107')",
    );
    await assert.rejects(s.apply(b.id, { ...reason, planHash: b.plan_hash }));
    assert.equal((await s.contacts()).length, 3);
    assert.equal((await s.contacts())[0].company, "Northstar");
    assert.equal((await s.query("SELECT * FROM changes")).rowCount, 0);
    assert.equal(await s.revision(), 1);
    assert.equal((await s.batch(b.id)).receipt, null);
  }));
test("separate schemas never share contacts or batches", () =>
  fresh(async (a) =>
    fresh(async (b) => {
      await applied(a);
      assert.equal((await b.contacts()).length, 3);
      assert.equal((await b.list()).length, 0);
    }),
  ));
