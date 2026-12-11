# Acceptance record — 11 December 2026

## Local verification

The source was run on macOS arm64 with Node.js 26.7.0, npm 11.19.0 and a separate native **PostgreSQL 19.0** cluster on loopback. Chromium used Playwright 1.64.1. No production database, external CRM or customer dataset was used.

- **22 Node tests passed:** 9 parser/domain tests and 13 tests against actual PostgreSQL, using new isolated schemas.
- **16 Chromium tests passed:** a complete UI flow plus upload/mapping changes, rollback conflict, stale preview, CSRF/origin refusal, malformed/oversized CSV, concurrent HTTP application, evidence contents, source escaping, keyboard navigation and 4 viewport sizes.
- TypeScript checking and the Vite production build passed.
- The full installed/locked dependency audit returned zero reported vulnerabilities at this check. This is a point-in-time advisory result, not proof of absence of vulnerabilities.

## Observable scenario

The included 8-row synthetic fixture produces exactly **2 create + 1 update + 1 unchanged + 4 quarantine = 8**. Preview does not change the 3-row PostgreSQL target. Application commits 3 changes and yields 5 target contacts; rollback restores the original 3 logical contacts. Restored rows have higher versions. The unchanged and quarantined source records never become writes.

`demo-evidence.json` records these browser-asserted counts. `demo.webm` records that actual interaction, including inspection of rejected rows, application, the target directory and rollback. `workspace.png`, `preview.png`, `target.png` and `mobile.png` are actual screenshots of synthetic reference data, not UI mockups. The browser suite regenerates these files in a fresh schema.

## Failure and concurrency evidence

- Two independent PostgreSQL clients apply the same plan concurrently: one target effect and one application event. Concurrent HTTP requests are also exercised.
- Operator edits invalidate a prior preview through revision checks. A direct SQL edit with no revision bump is independently rejected by the target fingerprint.
- A later change to an affected contact blocks every rollback write. A change to an unrelated contact survives a successful rollback. Reuse of the old email by another contact blocks rollback atomically.
- A deliberately introduced PostgreSQL check constraint fails during application after earlier writes in the loop: the transaction leaves no partial target changes, change snapshots or completion receipt.
- Exports include four rejected source records plus reasons, quote CSV cells and neutralize formula prefixes. JSON evidence excludes the per-process CSRF token and database connection configuration.
- Browser document width remains within 1440, 768, 390 and 320 pixel viewports in all three views. Wide tables scroll within their own container. This is not a full accessibility certification.

## Scope of evidence

No throughput, large-dataset, production multi-user, third-party CRM, accounting correctness or universal CSV compatibility claim is made. The supplied Docker Compose database route was not run on this Mac. GitHub Actions uses its own real PostgreSQL 19 service and runs the Node suite, build, browser suite and advisory audit; the workflow badge links to the actual run status.

## Current 1.2 release

**First Pass 1.2.0** uses a distinct working interface: Import worksheet: source mapping, row reconciliation, guarded apply and versioned rollback. Current captures come from the actual local application. [Paired design QA](../design-qa.md) and [implementation CI](https://github.com/SemmAlexx/first-pass/actions/runs/48807591309) record the observations; the original verification below remains historical evidence. The retained 1.0 video shows the earlier name/interface.

22 domain/contract checks and 16 browser scenarios passed on the implementation commit. One local operator and a fixed contact schema. No CRM connector, fuzzy matching, production sign-in or arbitrary schema migration. Sensitive input remains in the private local workspace.
