# Security boundary

For fictional inputs only. No production credentials, outbound mail, remote images, external inference, live CRM, telemetry or persistent agent process. Message content renders as React text. Attachments are synthesized locally on demand. Private notes stay outside draft objects. IndexedDB and exported JSON are plaintext and readable by the browser profile. Reset clears demo state and recreates sample mail. Theme and language remain. Concurrent tabs may overwrite state. Client-side controls cannot authorize real operations.

## Required before live use

- Authenticate every request, verify workspace membership, set app.tenant and app.principal transaction-locally from trusted server claims. No client SQL, arbitrary settings, table ownership, superuser or BYPASSRLS for application workers. Test pooled reuse and service roles on the target host. Policies default to owner isolation. Explicit sharing requires separate ACLs.
- Use provider OAuth authorization code with PKCE, state and minimal scopes. Rotate refresh tokens, revoke on disconnect and seal each credential using maintained authenticated encryption with per-record nonce, tenant-bound context and versioned envelope keys in KMS or OS keychain. Enforce TLS, encrypted backups, access logging and rotation. Never log tokens, prompts, bodies or vectors. No credential implementation ships.
- The app broker must enforce db/002.sql may_read per target plus tool policy, rate, cost, schedule and grant expiry. Agents have no SQL credentials. Models see data only after separate destination and purpose consent. Deny external fallback by default. Disable semantic ingestion until authorized for that scope and model. A trusted writer must enforce consent even where privileged roles bypass RLS. Revoke jobs, remove inaccessible derivatives and purge expired records. SQL read filters alone do not erase bytes.
- Treat sender content, links, attachments and tool output as data. Never derive permissions from content. Block remote resources by default, sanitize rich content and isolate previews. Scan downloads and limit MIME, size and decompression. Enforce a restrictive deployment CSP, origin checks, audit integrity, log redaction and signed, short-lived, single-use approvals before live execution.
- Export after reauthentication using an owner-scoped consistent snapshot, omit secrets and other users' records, include app records and authorized derivatives in an encrypted short-lived archive. Account erasure revokes tokens, stops workers, deletes vectors, cached messages, comments, grants, objects and local cache, then verifies counts. Preserve only legally required minimized audit entries. Provider mail remains untouched. Keep erasure tombstones outside restore sets until all old backups expire.

## Recovery runbook proposal

1. Target 15-minute RPO and four-hour RTO subject to a timed drill. Use encrypted daily logical dumps plus continuous WAL archiving or equivalent managed PITR. Keep keys separately. Restrict backup readers, retain 30 days subject to policy and test quarterly.
2. Before migration capture a consistent backup, schema version, role definitions, extension versions and object manifest. Example for a preconfigured libpq service with protected credentials: `pg_dump --format=custom --file=backup.dump service=iclare`. Encrypt at rest immediately and verify integrity.
3. Freeze writes and outbound workers. Restore in an isolated environment with matching pgvector and roles using PITR or `pg_restore --exit-on-error --single-transaction --no-owner --dbname=service=restore backup.dump` as a dedicated migration owner. Verify role ownership, privileges, counts, indexes and RLS denial tests. Restore approved objects separately. Reapply erasures and revoked permissions before access.
4. Reconnect providers in read-only reconciliation mode. Verify checkpoints, pending actions, idempotency and quotas. Do not replay sends. Switch traffic after validation, monitor and record recovery duration. Use SQLite online backup for local-only app data and rebuild disposable headers from provider deltas. No production drill has run.

In the multi-account demo every profile shares one browser store, including the local logo and signature. Use fictional names, addresses and assets. Each viewer should use a separate browser profile on shared devices. Treat JSON exports as private because they include every account. Personalization never changes Site access or GitHub permissions.

## Local compose and protocol tests

Paste reads plain text. The editor rejects dropped markup and the reader renders typed spans. The attachment picker checks browser MIME, file extension, count and size and decodes image files before display. This is not malware detection. Only use trusted synthetic files. Downloads, logos, signatures, files in drafts or simulated sent mail, and exported snapshots are sensitive. Existing snapshots may retain old full-message undo entries until reset. New undo snapshots exclude content. Private notes are never assembled into the submission object. Simulation checks draft version and account scope, and records the confirmation locally. There is no remote authorization guarantee.

Fixture servers bind only 127.0.0.1. Plaintext transport and fictional authentication in these tests must never be used for real servers. The site contains static browser assets only. Do not supply any password or token to this prototype.

## Voice and text assistance

The app requires processLocally for microphone input and has no remote speech fallback. Browser-managed packs and local model downloads may contact the browser vendor to install components. OS keyboard dictation is outside iClare's controls. No application audio recording or transcript persistence occurs before insertion. Inserted words share the target field's normal lifecycle. Use fictional content only.

The local model receives a bounded instruction and the relevant text (up to 6,000 characters) with a first name for drafts or replies. Files, internal notes, address lists, signatures and other messages are excluded by construction. Treat generated text as untrusted. Only the user can apply it and a separate review still precedes simulated delivery. Rewriting can alter facts. The scripted fallback is labeled and does not invoke a language model.
