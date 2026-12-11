# Architecture

```mermaid
flowchart LR
  CSV[UTF-8 CSV] --> Upload[Retain source bytes + SHA-256]
  Upload --> Plan[Explicit mapping + dry-run decisions]
  PG[(Actual PostgreSQL contacts)] --> Plan
  Plan --> Review[Review hash + reason + quarantine acknowledgement]
  Review --> Tx[Locked PostgreSQL transaction]
  Tx --> PG
  Tx --> Evidence[Receipt + before/after snapshots + events]
  Evidence --> Rollback[Check all affected versions + old email ownership]
  Rollback --> Revert[Atomic compensating transaction]
  Revert --> PG
```

The UI talks only to the loopback Node HTTP server. A `pg.Pool` supplies connections; each transaction uses one checked-out client throughout BEGIN/COMMIT/ROLLBACK. Source CSV is stored as `bytea`; mapping, preview, receipt and snapshots use `jsonb`. The fixed schema contains metadata, contacts, batches, changes and events.

The metadata row serializes application operations. A `SHARE ROW EXCLUSIVE` table lock also excludes direct contact DML while a plan, application, edit or rollback inspects the target. The ordered current target receives a fingerprint, so application catches direct writes that bypassed the application's revision. These conservative locks are appropriate to a bounded demonstration; this is not a high-throughput migration engine.

Application follows uploaded → planned → applied → rolled_back. A planned batch can be rebuilt; completed batches cannot be replanned or reapplied after rollback. Application repeats return the same completed batch. A receipt explains source-row accounting; it does not claim that all source records were imported. Quarantine is an explicit outcome, not a silent skip.

Rollback checks all changed contacts before touching any of them. It restores previous values for updated contacts and deletes contacts created by that batch, advancing versions for restored records. It retains changes and event history. Later unrelated edits remain; later edits to an affected contact refuse the entire operation. Manual target edits also use expected row versions and enforce unique email ownership.

Read the [acceptance record](ACCEPTANCE.md) for tested properties and [security boundaries](../SECURITY.md) for what this architecture does not provide.
