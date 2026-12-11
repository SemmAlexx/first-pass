# First Pass 1.0 — released scope

## Delivered product

A local CSV import and reconciliation tool with explicit mapping, dry runs, real PostgreSQL writes and conflict-aware rollback.

This release completes the documented local workflow below. Version 1.0 identifies this declared scope, not unlimited features or production certification.

- Load the original synthetic CSV and explicitly map its columns.
- Inspect create/update/unchanged/quarantine decisions before changing contacts.
- Acknowledge quarantine and apply the current sealed plan once.
- Download the receipt and evidence; roll back only when affected contacts have not changed.

## Installation and delivery

- Original application and backend, committed dependency locks, readable source and MIT application license.
- Prerequisite check, explicit installation/production build and local launch through `node scripts/product.mjs`.
- [User guide](USER_GUIDE.md), persistence/recovery notes, security boundary and architecture.
- Public release walkthrough using actual screenshots and a real local recording. No hosted backend is implied by that page.
- Source release archive with generated credentials, private workspaces, models, SDKs, node_modules, database files and build caches excluded.

## Acceptance and limits

The verification record documents 22 Node/PostgreSQL checks and 16 browser/HTTP scenarios. Read [the actual record](ACCEPTANCE.md) for native/CI differences, bounded fixtures and retained limitations. Automated checks are not an independent audit or a guarantee for all possible inputs.

One local operator and a fixed contact schema. No CRM connector, fuzzy matching, production sign-in or arbitrary schema migration. Sensitive input remains in the private local workspace.

Original self-initiated portfolio work developed with AI assistance. All public example data is synthetic; customer contracts, revenue and external deployment are not fabricated.

## Current 1.2 release

**First Pass 1.2.0** uses a distinct working interface: Import worksheet: source mapping, row reconciliation, guarded apply and versioned rollback. Current captures come from the actual local application. [Paired design QA](../design-qa.md) and [implementation CI](https://github.com/SemmAlexx/first-pass/actions/runs/48807591309) record the observations; the original verification below remains historical evidence. The retained 1.0 video shows the earlier name/interface.

22 domain/contract checks and 16 browser scenarios passed on the implementation commit. One local operator and a fixed contact schema. No CRM connector, fuzzy matching, production sign-in or arbitrary schema migration. Sensitive input remains in the private local workspace.
