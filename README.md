# First Pass

**Current release: [First Pass 1.2.0](https://github.com/SemmAlexx/first-pass/releases/tag/v1.2.0).** Import worksheet: source mapping, row reconciliation, guarded apply and versioned rollback. [Current product captures](https://semmalexx.github.io/first-pass/) · [Design checks](design-qa.md) · [Name and compatibility](docs/NAME_CHANGE.md).

The full application runs locally. Public pages contain actual captures and a clearly labelled historical 1.0 recording. One local operator and a fixed contact schema. No CRM connector, fuzzy matching, production sign-in or arbitrary schema migration. Sensitive input remains in the private local workspace.


**Local product release 1.2** · [Watch the real product](https://semmalexx.github.io/first-pass/) · [Download release](https://github.com/SemmAlexx/first-pass/releases/tag/v1.2.0) · [User guide](docs/USER_GUIDE.md) · [Released scope](docs/RELEASE_SCOPE.md)

The public walkthrough contains actual screens and a real local recording. Install the full application on your own machine with the prerequisite check, installer and launcher in the user guide.

**A clear plan for every row.** A CSV import and reconciliation reference that writes to actual PostgreSQL, explains rejected records and refuses to roll back over later work.

[![Verify First Pass](https://github.com/SemmAlexx/first-pass/actions/workflows/verify.yml/badge.svg)](https://github.com/SemmAlexx/first-pass/actions/workflows/verify.yml)

[Recorded walkthrough](docs/demo.webm) · [Acceptance evidence](docs/ACCEPTANCE.md) · [Architecture](docs/ARCHITECTURE.md) · [Security boundaries](SECURITY.md)

![Actual local First Pass preview with mapped columns, four decision classes and synthetic source rows](docs/preview.png)

## What it demonstrates

- Upload UTF-8 CSV and explicitly map source columns to a fixed contact schema.
- Preserve original source bytes separately from normalized values; fingerprint the source and sealed preview with SHA-256.
- Classify every record as create, update, unchanged or quarantine. Invalid fields, repeated source IDs/emails and target email ownership conflicts receive reasons.
- Inspect a dry run before any contact is written. Quarantined records require acknowledgement, and application requires a review reason and the current plan hash.
- Lock and recheck the PostgreSQL target before committing all accepted changes in one transaction. Intervening edits invalidate a preview, including direct SQL changes that did not bump the app revision.
- Return one receipt for repeated or concurrent application of the same plan. Export reconciliation evidence, rejected rows and target CSV.
- Revert only a batch's writes after checking every affected row and earlier email ownership. A conflict refuses the entire rollback. Restored contacts receive new versions; source and history remain available.

This is original portfolio reference work with synthetic contacts, not a claimed customer deployment. It is a local, single-operator application. No Salesforce, HubSpot, external CRM connector, production sign-in, arbitrary schema migration or accounting migration is implemented.

## Run locally

Requirements: Node.js **26.7+**, npm **11+**, PostgreSQL **19**. Use a dedicated local database for this reference.

```sh
npm ci
npm run setup
npm run build
```

`setup` generates a random database password in an ignored, private `.env`. Do not commit it.

Choose one database route:

**Docker Compose database**

```sh
docker compose up -d --wait database
ROWPORT_EXTERNAL_DB=1 npm start
```

The supplied Compose file exposes PostgreSQL only on `127.0.0.1:8813` and persists it in a named volume. This Mac was verified with native PostgreSQL; the Compose route is supplied as configuration. GitHub Actions independently uses an actual PostgreSQL 19 service.

**Installed native PostgreSQL binaries**

```sh
ROWPORT_PG_BIN=/path/to/PostgreSQL/bin npm start
```

The launcher creates and owns a separate cluster under `.artifacts/native`, binds it to `127.0.0.1:8813`, and stops that cluster when the app exits. It refuses occupied app/database ports. It does not modify an existing database service or install PostgreSQL.

Open **http://127.0.0.1:8811**, load the synthetic sample, inspect its mapping and build a preview. The application starts with three synthetic contacts in its own `rp_rowport` schema. For an already-running dedicated loopback database, set `ROWPORT_EXTERNAL_DB=1`, `ROWPORT_DB_PORT`, `ROWPORT_DB_USER`, `ROWPORT_DB_NAME` and `ROWPORT_DB_PASSWORD` before starting. The database role must be able to create the application's schema.

## Reproduce the example

| Step                                              | Observed result                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------- |
| Upload and preview the included 8-record sample   | 2 create, 1 update, 1 unchanged, 4 quarantined; target remains 3 contacts |
| Acknowledge quarantine and apply the current plan | 3 writes in one transaction; target becomes 5 contacts                    |
| Repeat the same application                       | Same completed batch; no extra writes or application event                |
| Roll back with no later changes to affected rows  | Original 3 logical contacts restored; updated contact version advances    |
| Edit an affected contact, then attempt rollback   | Entire rollback refused; later values preserved                           |

The sample contains an invalid email, two repeated source emails, one target email ownership conflict and a spreadsheet formula prefix. All addresses use the reserved `example.invalid` domain.

## Verify

With the dedicated PostgreSQL database running:

```sh
npm test
npm run build
npx playwright install chromium
ROWPORT_EXTERNAL_DB=1 npm run test:e2e
npm audit --audit-level=low
```

Stop the application on port 8811 before the browser suite: Playwright starts its own server and fresh private schema. With native binaries and no running database, use `ROWPORT_PG_BIN=/path/to/PostgreSQL/bin npm run test:e2e` instead. The Node suite needs PostgreSQL already running; it creates and drops only its own randomly named `rp_test_…` schemas. Browser schemas are retained in the dedicated reference database for inspection.

Local acceptance: **22 Node tests and 16 Chromium tests**. The browser suite covers the complete flow, real downloads, conflicting rollback, stale plans, concurrent HTTP requests, source escaping and layouts at 1440, 768, 390 and 320 pixels. See [the recorded conditions and limits](docs/ACCEPTANCE.md).

## Data policy and limits

A batch accepts 1–1,000 data records, 3–20 unique headers, at most 2 MiB of UTF-8 comma-separated CSV, and records up to 8,192 characters. The reference workspace permits up to 100 stored batches. These are intentional reference limits, not scale benchmarks.

External IDs are immutable ASCII letters/digits/underscore/hyphen, up to 50 characters. Names are 2–120 characters; companies up to 120; email syntax is a documented simplified check up to 200 characters, not mailbox verification. Text is NFC-normalized, trimmed and whitespace collapsed; emails are lowercased. This policy may need adaptation for a client's source data. An unmapped company preserves an existing company or uses blank for a new contact; a mapped blank explicitly clears it. Source record numbers count parsed records, not physical lines in quoted multiline CSV.

All source rows with a repeated normalized ID or email are quarantined. No first-row-wins merge, fuzzy entity resolution or automatic email reassignment occurs. CSV downloads quote every value and prefix spreadsheet formula markers with an apostrophe; original source values remain in JSON evidence. A plan hash is a consistency check, not a cryptographic signature or tamper-proof audit ledger.

The source CSV and evidence can contain sensitive values supplied by an operator. This public repository includes synthetic fixtures only. Read [SECURITY.md](SECURITY.md) before adapting the reference to real data.

## Stack and license

React / TypeScript, Node.js HTTP, `csv-parse`, `node-postgres`, PostgreSQL 19, Playwright. System fonts and original CSS; no external analytics or runtime API calls.

Application source is [MIT licensed](LICENSE). Dependencies retain their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md) and the complete locked-package inventory.
