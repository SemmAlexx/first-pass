# First Pass 1.0 — user guide

A local CSV import and reconciliation tool with explicit mapping, dry runs, real PostgreSQL writes and conflict-aware rollback.

## Install and start

Requirements: Node.js 26.7+ and npm 11+, PostgreSQL 19 tools. Use the source ZIP from the release, or clone the repository. Open a terminal in that project directory.

```sh
node scripts/product.mjs check --pg-bin /path/to/PostgreSQL/bin
node scripts/product.mjs install --pg-bin /path/to/PostgreSQL/bin
node scripts/product.mjs start --pg-bin /path/to/PostgreSQL/bin
```

Open **http://127.0.0.1:8811**. The installer restores the committed dependency locks and builds the original frontend/backend; it does not replace the backend with a browser simulation. First installation needs internet access. No paid provider account or runtime API key is required for the included synthetic examples. The launcher does not install or modify system-wide PostgreSQL/.NET services. Existing occupied ports are refused by the owned stack.

Use an existing PostgreSQL 19 bin directory in place of the placeholder. It can also be supplied with PRODUCT_PG_BIN; standard Homebrew/Postgres.app/Linux PostgreSQL 19 locations are detected when present. The original detailed setup route remains in the root README. Supported/verified operating-system conditions are described in [ACCEPTANCE.md](ACCEPTANCE.md).

## Access

No sign-in is needed for the loopback workspace. Do not expose this single-operator service on a network.

## Complete the workflow

1. Load the original synthetic CSV and explicitly map its columns.
2. Inspect create/update/unchanged/quarantine decisions before changing contacts.
3. Acknowledge quarantine and apply the current sealed plan once.
4. Download the receipt and evidence; roll back only when affected contacts have not changed.

## Stop, keep and recover work

Use Ctrl-C in the terminal that owns the app. Keep .env with the private .artifacts/native PostgreSQL workspace. Stop the owned database before copying its files; use PostgreSQL backup tools for database exports.

Retain private state outside Git and public releases. Do not delete or replace it to fix a startup error. Read the visible error, confirm required versions and free ports, then retry. The launcher never automatically resets a working database. After a crash, follow the existing recovery semantics in the root README and architecture record.

## Release boundary

One local operator and a fixed contact schema. No CRM connector, fuzzy matching, production sign-in or arbitrary schema migration. Sensitive input remains in the private local workspace.

This is an original self-initiated product developed with AI assistance. Public examples are synthetic. No customer deployment, paid contract, customer usage or commercial outcome is claimed.

## Evidence and handover

[22 Node/PostgreSQL checks and 16 browser/HTTP scenarios](ACCEPTANCE.md) are described with their actual conditions and limits. The public release walkthrough presents actual captures and a real local recording. It is separate from the locally installed application.

Read [release scope](RELEASE_SCOPE.md), [architecture](ARCHITECTURE.md), the root README and SECURITY.md before adapting the product to other environments. Application code and original synthetic examples use MIT; third-party packages keep their upstream licenses and notices.

## Current 1.2 release

**First Pass 1.2.0** uses a distinct working interface: Import worksheet: source mapping, row reconciliation, guarded apply and versioned rollback. Current captures come from the actual local application. [Paired design QA](../design-qa.md) and [implementation CI](https://github.com/SemmAlexx/first-pass/actions/runs/48807591309) record the observations; the original verification below remains historical evidence. The retained 1.0 video shows the earlier name/interface.

22 domain/contract checks and 16 browser scenarios passed on the implementation commit. One local operator and a fixed contact schema. No CRM connector, fuzzy matching, production sign-in or arbitrary schema migration. Sensitive input remains in the private local workspace.
