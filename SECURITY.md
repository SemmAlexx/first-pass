# Security and deployment boundaries

First Pass is an unauthenticated local reference for one operator and synthetic data. It binds HTTP and the supplied database configuration to loopback. Do not expose it to a public network or connect its privileged database role to a production database.

## Controls implemented

- Fixed Host, local-origin/Fetch-Site checks and a per-process CSRF token for mutations. Strict same-origin content policy and no-store responses. These controls do not provide user identity, authorization or protection from a compromised local machine.
- Parameterized data queries. Schema names are internal configuration with a strict ASCII allowlist and maximum PostgreSQL identifier length; the browser cannot choose schemas.
- Strict CSV decoding, bounded upload/body/record sizes, explicit mappings and fixed target columns. React renders source text as text. CSV exports quote values and prefix formula markers; JSON evidence retains original text and must be treated as data by downstream consumers.
- A transaction locks the metadata row, contacts table and batch before target mutation. Planning locks the target too. Application checks the exact stored plan hash, target revision and ordered row fingerprint before writing. Direct SQL writers are blocked by the table lock during that transaction and detected if they changed the captured target beforehand.
- Retries of an applied plan reuse completion state. Rollback preflights every affected row's version and values, plus the old email's ownership, before any change. A failure rolls back the complete operation.
- Generated local credentials and cluster files live in ignored private files/directories; no credentials, databases, native binaries, node_modules or compiled bundles are published.

## Limitations

There is no multi-user sign-in, role policy, tenant isolation contract, encryption-at-rest management, remote database support, deletion/retention scheduler, backup/restore service, migration checkpointing or production deployment package. Table-level write locks deliberately favor understandable correctness over concurrency and scale. SHA-256 hashes are not signatures. Events and before/after snapshots live in the same writable database; its administrator can alter them.

Rollback is a guarded compensating transaction, not a database point-in-time restore. It can be refused after later work, including reuse of an old email. It does not reverse exports or downstream side effects. Out-of-band changes that are made and restored exactly before the next snapshot check cannot be distinguished from no change. Target reads in the general workspace are separate queries, not one cross-query snapshot; the commit decision uses the locked transaction.

Original uploads, parsed source rows and rejected records remain in the dedicated local database. Evidence downloads include source values. Use synthetic data; decide access, retention, encryption, recovery and deletion policies before any real-data adaptation. The included native launcher manages only its own cluster. Browser and Node test schema prefixes are distinct; Node tests drop only their generated schemas. CI's trust authentication is limited to its ephemeral PostgreSQL service and is not the local Compose configuration.

For a suspected vulnerability, avoid placing secrets or personal data in public issues. Describe a synthetic reproduction in an issue, or use GitHub private vulnerability reporting if enabled by the repository owner. No private reporting channel is claimed to be configured.
