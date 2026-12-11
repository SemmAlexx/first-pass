import pg from "pg";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  Refusal,
  readCsv,
  makePlan,
  normalize,
  sha,
  fields,
  csvExport,
} from "./domain.mjs";
if (existsSync(".env")) process.loadEnvFile(".env");
export const databaseConfig = () => ({
  host: "127.0.0.1",
  port: Number(process.env.ROWPORT_DB_PORT ?? 8813),
  user: process.env.ROWPORT_DB_USER ?? "rowport",
  database: process.env.ROWPORT_DB_NAME ?? "rowport",
  password: process.env.ROWPORT_DB_PASSWORD ?? "",
  max: 6,
  connectionTimeoutMillis: 5000,
  application_name: "rowport_reference",
});
export class Store {
  constructor(schema = process.env.ROWPORT_SCHEMA ?? "rp_rowport") {
    if (!/^rp_[a-z0-9_]{3,60}$/.test(schema))
      throw new Refusal("Invalid private reference schema.");
    this.schema = schema;
    this.pool = new pg.Pool(databaseConfig());
  }
  async client() {
    const c = await this.pool.connect();
    await c.query("SET search_path TO " + this.schema + ",pg_catalog");
    return c;
  }
  async tx(fn) {
    const c = await this.client();
    try {
      await c.query("BEGIN");
      const x = await fn(c);
      await c.query("COMMIT");
      return x;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async query(sql, params = []) {
    const c = await this.client();
    try {
      return await c.query(sql, params);
    } finally {
      c.release();
    }
  }
  async init() {
    await this.tx(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        this.schema,
      ]);
      await c.query("CREATE SCHEMA IF NOT EXISTS " + this.schema);
      await c.query(
        `CREATE TABLE IF NOT EXISTS meta(id integer PRIMARY KEY CHECK(id=1),revision integer NOT NULL);CREATE TABLE IF NOT EXISTS contacts(id uuid PRIMARY KEY,external_id text UNIQUE NOT NULL,email text UNIQUE NOT NULL,full_name text NOT NULL,company text NOT NULL,rev integer NOT NULL);CREATE TABLE IF NOT EXISTS batches(id uuid PRIMARY KEY,name text NOT NULL,source bytea NOT NULL,sha text NOT NULL,status text NOT NULL,mapping jsonb,plan jsonb,plan_hash text,base_rev integer,receipt jsonb,created timestamptz NOT NULL DEFAULT now());CREATE TABLE IF NOT EXISTS changes(batch uuid REFERENCES batches(id),contact uuid NOT NULL,before_row jsonb,after_row jsonb NOT NULL,PRIMARY KEY(batch,contact));CREATE TABLE IF NOT EXISTS events(id bigserial PRIMARY KEY,batch uuid REFERENCES batches(id),kind text NOT NULL,note text NOT NULL,detail jsonb NOT NULL,created timestamptz NOT NULL DEFAULT now());`,
      );
      const seeded = await c.query(
        "INSERT INTO meta VALUES(1,1) ON CONFLICT DO NOTHING RETURNING id",
      );
      if (seeded.rowCount)
        for (const x of [
          {
            external_id: "C-100",
            email: "morgan@example.invalid",
            full_name: "Morgan Lee",
            company: "Northstar",
          },
          {
            external_id: "C-101",
            email: "avery@example.invalid",
            full_name: "Avery Stone",
            company: "Seabrook",
          },
          {
            external_id: "C-199",
            email: "blair@example.invalid",
            full_name: "Blair Reed",
            company: "Bluebridge",
          },
        ])
          await c.query("INSERT INTO contacts VALUES($1,$2,$3,$4,$5,1)", [
            randomUUID(),
            x.external_id,
            x.email,
            x.full_name,
            x.company,
          ]);
    });
  }
  async event(c, batch, kind, note, detail) {
    await c.query(
      "INSERT INTO events(batch,kind,note,detail) VALUES($1,$2,$3,$4)",
      [batch, kind, note, detail],
    );
  }
  async contacts() {
    return (await this.query("SELECT * FROM contacts ORDER BY external_id"))
      .rows;
  }
  async revision() {
    return (await this.query("SELECT revision FROM meta WHERE id=1")).rows[0]
      .revision;
  }
  async list() {
    return (
      await this.query(
        "SELECT id,name,sha,status,plan_hash,base_rev,receipt,created FROM batches ORDER BY created DESC",
      )
    ).rows;
  }
  async batch(id) {
    const r = (await this.query("SELECT * FROM batches WHERE id=$1", [id]))
      .rows[0];
    if (!r) throw new Refusal("Batch not found.", 404);
    const { source, ...safe } = r;
    return {
      ...safe,
      csv: readCsv(source),
      events: (
        await this.query(
          "SELECT kind,note,detail,created FROM events WHERE batch=$1 ORDER BY id",
          [id],
        )
      ).rows,
    };
  }
  async upload(name, bytes) {
    const csv = readCsv(bytes);
    const id = randomUUID();
    await this.tx(async (c) => {
      if (
        (await c.query("SELECT count(*)::int AS n FROM batches")).rows[0].n >=
        100
      )
        throw new Refusal(
          "The reference workspace allows at most 100 batches.",
        );
      await c.query(
        "INSERT INTO batches(id,name,source,sha,status) VALUES($1,$2,$3,$4,$5)",
        [id, name, bytes, sha(bytes), "uploaded"],
      );
      await this.event(c, id, "uploaded", "Source CSV stored", {
        rows: csv.rows.length,
        sha256: sha(bytes),
      });
    });
    return this.batch(id);
  }
  async plan(id, mapping) {
    await this.tx(async (c) => {
      const revision = (
        await c.query("SELECT revision FROM meta WHERE id=1 FOR UPDATE")
      ).rows[0].revision;
      await c.query("LOCK TABLE contacts IN SHARE ROW EXCLUSIVE MODE");
      const b = (
        await c.query("SELECT * FROM batches WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!b) throw new Refusal("Batch not found.", 404);
      if (!["uploaded", "planned"].includes(b.status))
        throw new Refusal(
          "Completed batches are immutable. Upload a new source for another run.",
          409,
        );
      const target = (
        await c.query("SELECT * FROM contacts ORDER BY external_id")
      ).rows;
      const plan = {
        ...makePlan(readCsv(b.source), mapping, target, revision),
        targetFingerprint: sha(Buffer.from(JSON.stringify(target))),
      };
      const digest = sha(Buffer.from(JSON.stringify({ source: b.sha, plan })));
      await c.query(
        "UPDATE batches SET status='planned',mapping=$2,plan=$3,plan_hash=$4,base_rev=$5 WHERE id=$1",
        [id, plan.mapping, plan, digest, revision],
      );
      await this.event(c, id, "planned", "Dry-run plan built", {
        counts: plan.counts,
        baseRevision: revision,
        planHash: digest,
      });
    });
    return this.batch(id);
  }
  reason(input) {
    if (
      !input ||
      typeof input.note !== "string" ||
      input.note.trim().length < 5 ||
      input.note.length > 500
    )
      throw new Refusal("Add a review reason of 5–500 characters.");
    return input.note.trim();
  }
  async apply(id, input) {
    const note = this.reason(input);
    await this.tx(async (c) => {
      const revision = (
        await c.query("SELECT revision FROM meta WHERE id=1 FOR UPDATE")
      ).rows[0].revision;
      await c.query("LOCK TABLE contacts IN SHARE ROW EXCLUSIVE MODE");
      const b = (
        await c.query("SELECT * FROM batches WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!b) throw new Refusal("Batch not found.", 404);
      if (input.planHash !== b.plan_hash)
        throw new Refusal("The preview changed. Reload the current plan.", 409);
      if (b.status === "applied") return;
      if (b.status !== "planned")
        throw new Refusal("Build a fresh preview before applying.", 409);
      if (revision !== b.base_rev)
        throw new Refusal(
          "Target data changed. Rebuild the preview before applying.",
          409,
        );
      const current = (
        await c.query("SELECT * FROM contacts ORDER BY external_id")
      ).rows;
      if (
        sha(Buffer.from(JSON.stringify(current))) !== b.plan.targetFingerprint
      )
        throw new Refusal(
          "The target snapshot changed outside this preview. Rebuild before applying.",
          409,
        );
      if (b.plan.counts.quarantine && input.acceptQuarantine !== true)
        throw new Refusal(
          "Explicitly acknowledge the quarantined rows before applying.",
        );
      let writes = 0;
      for (const row of b.plan.rows) {
        if (!["create", "update"].includes(row.kind)) continue;
        const after = {
          ...row.after,
          id: row.before?.id ?? randomUUID(),
          rev: (row.before?.rev ?? 0) + 1,
        };
        await c.query(
          "INSERT INTO contacts(id,external_id,email,full_name,company,rev) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email,full_name=EXCLUDED.full_name,company=EXCLUDED.company,rev=EXCLUDED.rev",
          [
            after.id,
            after.external_id,
            after.email,
            after.full_name,
            after.company,
            after.rev,
          ],
        );
        await c.query("INSERT INTO changes VALUES($1,$2,$3,$4)", [
          id,
          after.id,
          row.before,
          after,
        ]);
        writes++;
      }
      await c.query("UPDATE meta SET revision=revision+1 WHERE id=1");
      const receipt = {
        sourceRows: b.plan.total,
        counts: b.plan.counts,
        writes,
        revision: revision + 1,
        planHash: b.plan_hash,
      };
      await c.query(
        "UPDATE batches SET status='applied',receipt=$2 WHERE id=$1",
        [id, receipt],
      );
      await this.event(c, id, "applied", note, receipt);
    });
    return this.batch(id);
  }
  async rollback(id, input) {
    const note = this.reason(input);
    await this.tx(async (c) => {
      await c.query("SELECT revision FROM meta WHERE id=1 FOR UPDATE");
      await c.query("LOCK TABLE contacts IN SHARE ROW EXCLUSIVE MODE");
      const b = (
        await c.query("SELECT * FROM batches WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!b) throw new Refusal("Batch not found.", 404);
      if (b.status === "rolled_back") return;
      if (b.status !== "applied")
        throw new Refusal("Only an applied batch can be rolled back.", 409);
      const changes = (
        await c.query("SELECT * FROM changes WHERE batch=$1 ORDER BY contact", [
          id,
        ])
      ).rows;
      for (const x of changes) {
        const current = (
          await c.query("SELECT * FROM contacts WHERE id=$1 FOR UPDATE", [
            x.contact,
          ])
        ).rows[0];
        const old = x.after_row;
        if (
          !current ||
          current.rev !== old.rev ||
          fields.some((f) => current[f] !== old[f])
        )
          throw new Refusal(
            "Rollback blocked: an affected contact changed after this import. No rows were reverted.",
            409,
          );
      }
      for (const x of changes) {
        if (x.before_row) {
          const other = await c.query(
            "SELECT id FROM contacts WHERE email=$1 AND id<>$2",
            [x.before_row.email, x.contact],
          );
          if (other.rowCount)
            throw new Refusal(
              "Rollback blocked: an earlier email is now used by another contact.",
              409,
            );
        }
      }
      for (const x of changes) {
        if (x.before_row) {
          const r = x.before_row;
          await c.query(
            "UPDATE contacts SET email=$2,full_name=$3,company=$4,rev=rev+1 WHERE id=$1",
            [x.contact, r.email, r.full_name, r.company],
          );
        } else await c.query("DELETE FROM contacts WHERE id=$1", [x.contact]);
      }
      await c.query("UPDATE meta SET revision=revision+1 WHERE id=1");
      await c.query("UPDATE batches SET status='rolled_back' WHERE id=$1", [
        id,
      ]);
      await this.event(c, id, "rolled_back", note, {
        reverted: changes.length,
        versions:
          "Restored contacts receive new versions; history is not rewound.",
      });
    });
    return this.batch(id);
  }
  async edit(id, input) {
    const { value, reasons } = normalize(input);
    if (reasons.length) throw new Refusal(reasons.join("; "));
    return this.tx(async (c) => {
      await c.query("SELECT revision FROM meta WHERE id=1 FOR UPDATE");
      await c.query("LOCK TABLE contacts IN SHARE ROW EXCLUSIVE MODE");
      const old = (
        await c.query("SELECT * FROM contacts WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!old || old.rev !== input.rev)
        throw new Refusal("Contact changed. Reload before editing.", 409);
      if (value.external_id !== old.external_id)
        throw new Refusal("External ID is immutable in this reference.");
      try {
        await c.query(
          "UPDATE contacts SET email=$2,full_name=$3,company=$4,rev=rev+1 WHERE id=$1",
          [id, value.email, value.full_name, value.company ?? old.company],
        );
      } catch (e) {
        if (e.code === "23505")
          throw new Refusal(
            "That email already belongs to another contact.",
            409,
          );
        throw e;
      }
      await c.query("UPDATE meta SET revision=revision+1 WHERE id=1");
      await this.event(c, null, "contact_edited", this.reason(input), {
        contact: id,
        previousVersion: old.rev,
      });
    });
  }
  async exportContacts() {
    const rows = await this.contacts();
    return csvExport([fields, ...rows.map((r) => fields.map((f) => r[f]))]);
  }
  async close() {
    await this.pool.end();
  }
}
