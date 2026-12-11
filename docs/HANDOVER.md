# Handover and review guide

1. Agree the source's external-ID, email and whitespace policy with its owner before adapting this example. A preview is only as appropriate as that policy. Keep a separate source export and database backup for real work.
2. Run in a dedicated local database and load the included sample first. A preview should show 8 records and leave 3 target contacts untouched.
3. Map all required fields. Inspect update deltas, every quarantine reason and the unchanged records. Export evidence before approval. Mapping changes require rebuilding the preview.
4. Record what was checked, explicitly acknowledge quarantine and apply. Compare the receipt against the source total and the actual target directory. The sample writes 3 records and yields 5 contacts; it does not import all 8 source records.
5. Repeating application of the same completed plan is safe within this reference. A changed target requires a fresh preview. A new source is a new batch; a rolled-back batch cannot be reapplied.
6. To demonstrate rollback, provide a reason and confirm it. If affected contacts changed or an old email was reused, investigate the conflict. The application deliberately refuses to overwrite later work; it offers no force-rollback control.
7. Keep evidence downloads private when using non-synthetic sources. Original source values are retained in the database and JSON export. Decide and implement an explicit retention policy before real-data adaptation.

Stop the native launcher with Ctrl-C: it closes the application and only its owned PostgreSQL cluster. With Compose, stop the app separately and use `docker compose stop database` to stop the dedicated database while retaining its volume. Do not delete a database volume as a substitute for a reviewed retention policy.

A client-specific extension should first define authentication and operator roles, source/target credentials, schema mapping, data ownership rules, volume and downtime expectations, backup/restore verification and acceptance evidence. No production readiness, external CRM integration or successful customer migration is implied by this portfolio reference.
