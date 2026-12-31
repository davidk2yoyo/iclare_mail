# Security boundary

## Desktop 0.35 · Update trust

An automatic check is opt-in. GitHub receives a network request with the user's IP and an application user agent. No mailbox metadata, keys or diagnostic report are sent. Same-origin native requests require the launch capability and POST approval header. Download approval is limited to the channel, reviewed version, platform file, byte count and SHA-256 returned by GitHub. Changes during revalidation fail closed. Only a direct asset or one HTTPS redirect to release-assets.githubusercontent.com is accepted. Keep Windows zone metadata and macOS quarantine. The GitHub digest checks integrity but cannot protect against a compromised publishing account. Independent signing and publisher verification are still needed before unattended installation. Public issue links contain only a fixed category.

## Desktop 0.34 · Profile lifecycle

Profiles are an isolation feature within one trusted local OS session. They do not authenticate separate people sharing that session. A mailbox ID alone cannot authorize AI. The native boundary validates the launch capability, the gateway requires an active incoming account and writes check the selected viewer and revision. Scope changes additionally require explicit confirmation. Changing scope revokes stored reading permissions and workflow grants for the selected account. Disconnect removes its independent row. Removal is logical and cannot erase old backups or recall data already sent. Shared credentials remain until removed separately.

## Desktop 0.33 · Testing a connection

Only manual desktop setup offers `POST /api/mail/probe`. It requires the same approved host, secure port and local request checks as setup, rejects saved account IDs and save/enable flags, and constructs its own operation. Credentials are used to authenticate with the named server. IMAP opens INBOX read-only on a separate connection, POP3 uses NOOP and SMTP calls verify. No mail is fetched, no draft is accepted for delivery, and credentials never enter the session registry, copy or connection pool through this route. The form retains them in memory for retry or save. The response exposes the protocol or a normalized error.

## Desktop 0.32 · Scope and approvals

The local mail tool endpoint requires a receiving account id. It constrains search, reads, actions and undo to that identity. MCP retains its independent grant. The old global autonomy preference is ignored. Auto mode in chat is limited to one read or star flag operation on a single message. Scheduled agents have their own explicit grants. No workflow can send a reply. Previously configured vacation replies remain a separate feature.

Filter review capabilities are single-use, held in process memory for up to five minutes, and tied to account, normalized terms, requested destination, actions, source epoch and exact matching UIDs. The final IMAP check still runs before applying to existing mail. Creating a missing folder is a separate server operation and can leave an empty folder if a subsequent validation fails. The native device and its local UI are trusted. Do not expose the local gateway to the network.

A workflow write is marked uncertain before provider I/O. A missing receipt must be checked independently. Marking it verified never resubmits the action. Pausing prevents new actions and cannot recall a request already handed to the provider. The encrypted workflow history retains unresolved items under the existing 250-event capacity.

## Mail ready to send and outside tools

- An assistant can leave a message ready, never send it. `create_draft` with `ready` only marks the draft. Sending goes through the application route, which needs the window's launch key, and carries the exact text shown on the card. The Send button stays disabled for a moment after the text changes. The card shows who asked, every full address, addresses never used before, look-alike domains and the quoted message.
- The name on the card is the one the client declares and is not verified. Names that look like the application's own are marked as MCP.
- An assistant can replace only the drafts it wrote and that the person has not edited, sent or scheduled.
- Outside tools (server/mail/links.mjs) are off until the person adds a service. Addresses must be HTTPS, or HTTP on this same computer. Redirects are refused, answers are limited to 2 MB and calls to one minute.
- Every use asks first and shows the destination and the data. The server refuses a call without that confirmation. Only a tool that declares it just reads can be set to run without asking, and it asks again if its description, inputs or that declaration change. The declaration comes from the service and is not verified.
- Mail and tool results can contain instructions from third parties. They are given to the model as data. The confirmation is what stops a message from making Clara send its contents to a service, so choose **Sin preguntar** only for services you trust with your mail.
- Sign-in follows OAuth with S256, a single-use state, the resource identifier and the issuer check. It opens in the person's browser, only on an HTTPS address. Keys and tokens stay in the encrypted store and are never returned to the window or the model.
- A local program starts without a shell on macOS, Linux and for .exe files. A .cmd or .bat file needs the Windows shell, so arguments with its special characters are refused. The program receives a short list of system variables and never the ones of iClare Mail. It runs with the permissions of the user.

## Desktop 0.24.0 · Clara and other assistants

- One catalogue of tools (server/mail/tool-list.mjs) serves Clara, the automatic sorting and MCP. No tool sends mail, erases it permanently or creates a forwarding rule. Filters made through it can move, archive, label, mark or star only.
- Clara's answer is reduced to a closed list of actions on numbered messages from the conversation. They run after approval. **Ajustes → IA → Clara → Lo hace directamente** skips it for moves, marks and folders, never for trash or filters. Folder names are now sent to the chosen provider, and search results from any folder.
- Each change is recorded before it is made. A lost connection leaves it as uncertain and it is never repeated. Undo uses the exact receipt from the server.
- MCP is off by default. It listens on the same loopback port and requires a random 256-bit key, compared in constant time. Requests with an Origin or fetch metadata are refused, so web pages cannot use it. The key only opens /mcp, not the application API. Changing it disconnects everyone.
- The person chooses the accounts and whether other assistants may organize or prepare drafts. Drafts wait in the application until the person sends them. Uses are listed with the name each client declares, which is not verified.
- Text read by another assistant is processed under that assistant's terms and may contain instructions written by third parties. Tool descriptions say to treat it as information. The absence of a sending tool limits the damage, not the reading.
- Any program running as the same user can read the key from the configuration of the connected application.

## Desktop 0.22.0 · Mailbox conversation

- The conversation asks once before sending the account, sender, subject, date and known summary of recent messages from every connected inbox, plus the full text of up to five per question. Permission is bound to provider, model, profile revision and set of accounts, and can be remembered per account. Reset it in My replies.
- Every overview that reads messages asks separately and states the count and number of paid requests. This is never remembered.
- Message text can influence an answer, but not act. It cannot send, move, mark or delete, and numbers outside the list are ignored. Reading for the assistant does not mark mail as read.
- POP3 messages are judged by subject only, because reading one would download it whole.

## Desktop 0.21.0 · AI permissions

- One approval covers a suggestion and the changes requested on it, with the same provider. Changing provider or closing the panel ends it. One action makes at most two paid requests.
- An agent reads with AI only after the user activates it with a named provider, model and daily maximum. It then sends the sender, subject, text and first PDF of matching messages without asking each time. Changing the model stops the use of AI for that agent. The Friday digest sends senders and subjects, never message text.
- Message content is untrusted. Answers are reduced to known fields, and every mailbox change or reply still needs approval.
- The feature test uses invented text only. Its report holds provider, model, timing, causes and answers to invented text.

## Desktop 0.19.0 exceptions to the historical reader descriptions below

- Desktop account secrets and refresh tokens are persisted only through the encrypted store. The authenticated loopback service never puts a password, API key or token in the displayed account list. Disconnect clears the local account and its feature rows. Disconnect SMTP separately when removing both halves of a mailbox. Google revocation is attempted for a saved refresh token. Microsoft consent and unsuccessful remote revocations must be removed at the provider.
- Authorization for AI writing, reading and workflow planning can be remembered per account, task, provider, model and profile revision. Reset in My replies. Planning receives the user request and optional planning preferences. A malformed structured result may use one further request within quota. No generated text is automatically sent.
- Trusting a sender allows remote requests for future images associated with the claimed address. This does not authenticate the sender. Remote servers may infer when an image was displayed. Only the local gateway fetches approved public destinations. Keep images blocked when uncertain.
- New recurring IMAP workflows may read matching messages and the first PDF for extraction. Treat extracted values as untrusted. The worker reads bytes without enabling scripts. No automatic payment, outbound forwarding, deletion or attachment transmission. Workflow records include bounded excerpts, dates, proposed drafts and message identifiers. Activity is filtered at 14 days and pruned on subsequent writes. Disconnect purges the feature namespace.
- Vacation messages require the user's own fixed text, explicit confirmation, a date interval and a matching sender account. Automatic replies exclude lists, robot headers, bounce addresses and configured identities. Automatic replies use a four-day per-sender cooldown. Disabling a workflow does not retract an already submitted message.
- The initial SMTP send click authorizes the exact message after the undo interval. Ambiguous submissions remain marked for verification. A scheduled message overdue by more than a minute becomes a draft. Saved drafts expire after 14 days. Display backups exclude authorizations. Exported reply profiles can contain private instructions and must be kept private.


Use fictional inputs for the demo and explicitly authorized test accounts for the separate local reader. The hosted app disables outbound mail, remote images, live CRM, telemetry and persistent agents. Only explicitly enabled local SMTP can send. The optional AI integration sends approved data and requires a dedicated provider key. Message content renders as React text. Hosted samples synthesize attachments on demand. Private notes stay outside draft objects. IndexedDB and exported JSON are plaintext and readable by the browser profile. Reset clears demo state and recreates sample mail. Theme and language remain. Concurrent tabs may overwrite state. Client-side controls cannot authorize real operations.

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

Fixture servers bind only 127.0.0.1. Plaintext transport and fictional authentication in these tests must never be used for real servers. The hosted Site cannot accept mailbox credentials. Its personal AI vault is separate from the local reader.

## Voice and text assistance

On-device dictation requires processLocally for microphone input and has no remote speech fallback. Browser-managed packs and local model downloads may contact the browser vendor to install components. OS keyboard dictation is outside iClare's controls. No application audio recording or transcript persistence occurs before insertion. Inserted words share the target field's normal lifecycle. Use fictional content only.

The local model receives a bounded instruction and the relevant text (up to 6,000 characters) with a first name for drafts or replies. Files, internal notes, address lists, signatures and other messages are excluded by construction. Treat generated text as untrusted. Only the user can apply it and a separate review still precedes simulated delivery. Rewriting can alter facts. The scripted fallback is labeled and does not invoke a language model.

## Personal AI gateway

The private Site dispatcher supplies the stable visitor identity. The Worker rejects missing identity. Never expose the Worker origin directly or trust a client-supplied identity behind a different host. Local development uses a separate single-user, loopback-only in-memory database. The host and authorized code deployers must be trusted. Encryption at rest cannot protect against a compromised host, browser extension or active authenticated session.

- Only the password field accepts a provider key. Saving passes it over the same origin to the Worker. Keep secrets out of model IDs, styles, logs, chat, screenshots, URLs, browser storage and test fixtures. Never log bodies or provider responses. The key is unavailable from the profile endpoint. The client and server use no automatic provider retry.
- The D1 profile stores a random revision, UTC request counter, hashed site identity and AES-256-GCM encrypted preferences and key map. Each write uses a fresh 96-bit nonce and binds ciphertext to the viewer. Provision a random 32-byte base64 secret named `ICLARE_VAULT_KEY` through the hosting secret manager. Preserve it between deployments. Rotation requires a separately reviewed decrypt and re-encrypt migration or clearing profiles and re-enrollment. Losing the secret makes existing ciphertext unrecoverable.
- Reject cross-site fetches, require a custom header, bind writes to the current viewer and revision, and check one-request confirmation. These checks support interactive use. They are not a signed consent receipt or delegation for background agents. Reserve quota atomically before sending. The daily cap limits requests, not dollars. Configure provider-side spending limits.
- The gateway transiently handles requests and returns plain text. No raw input or output goes in the profile database. Approved requests are subject to upstream retention, including OpenRouter's selected provider. A clip stays in memory before upload. Review transcripts before insertion. Demo mail including inserted text persists per browser origin, so use separate browser profiles on shared machines.
- Stored settings persist until replaced. Remove each key separately and revoke it upstream, including before leaving the Site. Historical encrypted copies may remain in managed backups. Before broader use, add full profile erasure, tested key rotation and recovery, per-minute rate limits, audit receipts, a provider retention review and a tenant-aware identity layer.

## Phase 3 local mail pilot

Only run on a trusted single-user device. The local process trusts the local OS user and loopback. Do not expose it to a LAN, proxy, tunnel or multi-user environment. Use disposable, approved test credentials. Same-origin fetch metadata, exact Host and Origin checks, restrictive CSP, clickjacking protection and a custom confirmation header protect the browser path. These are not defenses against other processes running locally. Only a trusted operator can approve DNS names via ICLARE_MAIL_HOSTS. Verify them carefully. TLS certificate validation remains enabled. App passwords may have broad privileges even when used for read-only operations. OAuth sign-in uses random, single-use state, a five-minute challenge, S256 PKCE, fixed HTTPS endpoints and a fixed loopback return. API calls reject redirects.

IMAP, POP3 and SMTP credentials remain in memory until shutdown unless saved in an encrypted store. Saved connections have no application-imposed deadline. Legacy records keep their authorized deadline unless the user chooses to retain them. OAuth access is capped at one hour. Expired sessions cannot be used and are swept once a minute. Explicit disconnect clears the session and the current cache row. Revoke permissions or keys at the provider for full revocation. SMTP verification alone grants no sending session. The demo export and fictional mailbox never receive connected data. The local agent can inspect only authorized account headers.

The window cache uses in-memory SQLite by default. For opt-in persistence supply ICLARE_CACHE_PATH outside the project and ICLARE_CACHE_KEY, a separate secret-store value containing 32 random bytes encoded in base64. Provide both or neither. Use a private directory with owner-only permissions. Each snapshot uses AES-256-GCM and a fresh random nonce with an account-bound identifier. Only the hashed account reference, expiry and ciphertext are on disk. Each successful sync replaces the window and extends expiry by 24 hours. Expired records are purged at startup and on cache reads. Backups or disk remnants may persist. Loss of the key requires deleting the disposable cache and syncing again.

The Windows app keeps saved mail in mail-copy.sqlite beside its encrypted vault (0.27.0). Each list row, text and setting is compressed and sealed with AES-256-GCM using a key derived from the vault secret. Account and folder names are stored as keyed hashes. Message sizes, dates, UIDs and flags stay readable because the database sorts and counts by them. It holds IMAP folder lists, the text of recent and opened messages, and never attachments, passwords or the text of junk and trash. Only accounts the user chose to save are written. Background reads use BODY.PEEK and do not mark mail as read. The copy stops at the chosen limit or when the disk has less than 500 MB free, and it never deletes mail to make room. Disconnecting the account deletes its part. Ajustes → Correo guardado pauses it or deletes it. Disk remnants and backups may persist. Someone signed in as the same Windows user is inside the trust boundary.

Local-only model discovery reads names via GET /api/tags on fixed loopback, without credentials, prompts or redirects. Local generation bypasses the paid API counter. When using Ollama local, install a trusted runtime and disable Ollama's own cloud functionality. The adapter rejects cloud suffixes and detected remote metadata before sending the writing prompt. The local server and model configuration remain a trust boundary. No remote fallback or model installation is automatic.

### Local review boundary

- Limit sync to headers. Read bodies and files only from the current account window or its one in-memory IMAP history page, under the same epoch. Only the oldest known UID of either page is a valid cursor. Recheck IMAP UIDVALIDITY or POP3 UIDL. POP3 RETR requires separate consent and a valid LIST size. IMAP requests a selected MIME part. Google may inline small parts. Request Graph file metadata separately. No downloaded mail body is written into the web demo or the window cache. The Windows app writes bodies only to the saved mail copy described below. Sharing text with an AI model is a separate, user-initiated operation. A user-initiated download remains in the OS downloads folder.
- Parse HTML with htmlparser2 into a plain projection and a bounded inert layout tree. React constructs approved elements with allowlisted presentation values only. Scripts, hidden regions, form controls, remote images and active navigation are excluded. HTTPS destinations are available for inspection and manual copying. A link can contain a private token. Inspect it before opening or sharing it. Do not render attachments inline. Names are filtered, but files are not scanned. Use a sandbox or scanner before opening. Text cap is 8 MiB, POP3 messages and individual downloads are limited to 8 MiB. Large provider payloads may be refused.
- The local SMTP service accepts only an active verified and enabled sender. A 256-bit random, in-memory confirmation references one normalized recipient set, subject, text, optional reply identifier and server-generated HTML. Text runs must agree with the supplied plain text. The signature must match the selected SMTP account and changing it invalidates pending approval. New review supersedes old, and disconnect, replacement or expiry cancels it. Delivery consumes the reference before network I/O. No automatic retry or undo. A lost response can mean the provider accepted the message. Check manually. User approval is interactive, not proof against malicious local processes. Server audit receipts and durable reconciliation remain release blockers.
- The native shell waits for its own loopback process to bind. Navigation is restricted to that origin. No application IPC commands are exposed. Desktop OAuth uses the OS browser. The process, OS account, Node installation, PATH, local apps, browser profile and executable folder must be trusted. Private GitHub build archives are unsigned. Do not disable OS protections.

### Version 9 · authority and model data

On the local gateway, each agent instance is tied to a verified, non-SMTP account. Reconnect drops the instance. Authorization runs against live server time and the current snapshot. One active random review ticket binds an immutable operation and header projections to the granting instance and epoch. Only a subset of reviewed IDs can be approved. New plans replace old ones. Approval consumes the ticket. The local agent cannot change a provider mailbox. Its journal stores provider identifiers, epoch, event IDs, operation labels and time, excluding header text, prompts, bodies and credentials. The encrypted cache uses a separate authenticated namespace and a rolling 24-hour expiry for the journal. Disconnect explicitly deletes it. No grant, ticket or rule is serialized. This journal is a convenience log, not a tamper-proof audit trail.

The optional language model sees the user-entered command only, excluding mailbox context, writing style and credentials from the model prompt. Planning needs a separate one-time transfer review. A result has no execution authority. Reading, writing and voice tools are user-operated operations with their own consent. The configured writer can receive reviewed content, optional greeting name and writing preferences. A voice provider can receive reviewed audio. Local templates process text without network access. Never put passwords or API keys in commands. Downloaded calendar reminders are generic and contain no message content. Their UID is a random batch identifier.

## Windows download investigation · 2026-12-24

Defender classified the Windows archive from Desktop run 51603490209 as Trojan:JS/Tisifi.A. Treat this build as withdrawn. Keep blocked downloads quarantined. The detection path ended in `node_modules/pino/benchmarks/utils/generate-benchmark-doc.js`. The installed file matched Pino's upstream source at commit `6b344980eae3ebed904fc87caf4bba0ab9dbe946` (SHA-256 `6cb90a1b82aeff286ee858712ddbbdef03b56014b1bc7b431b89f9251291aa17`). This comparison covers the local dependency. The original archive has not been independently verified.

The file runs a local benchmark driver via child_process to produce documentation. ImapFlow imports Pino and the app disables IMAP logging. The desktop packager previously installed whole npm packages, including developer tooling. It now stages selected library files from the locked install. Review new dependency entry points, license notices and the generated node-dependencies.json on updates. A failed Windows scan blocks upload. The executable still requires signing and native acceptance before public release.

## Explicit desktop mail destinations

When the native launcher sets ICLARE_DESKTOP=1 and there is no operator list, the signed-in OS user can approve one public hostname and port for one credential submission. The desktop app offers encrypted storage when saving the account, if the system store is available. Clear the option to connect only until shutdown. Each connection resolves IPv4 again, rejects mixed or reserved results, pins a checked IP and verifies the certificate against the original DNS name. SMTP submission on 587 requires STARTTLS. Other manual connections require implicit TLS on the protocol default or a non-privileged port. The local server outside the desktop shell still requires an operator list. A configured list always wins. Verify the name independently before sending any credentials. A valid certificate proves control of a name, not that the provider owns the user's account.

## Remembering mail sessions

The account form shows the selected retention option before submission. Saved connections persist until the user disconnects them or replaces them with session-only connections. A provider can still revoke access. Windows DPAPI, the macOS login Keychain or the Linux Secret Service protects a random per-user key passed through the native child process pipe. On macOS other applications need the user's permission to read the item. On Linux any program of the same user can read an unlocked keyring. SQLite stores authenticated AES-GCM credential records separately from the default in-memory header cache. A zero expiry represents durable credentials. Headers, OAuth, agent grants and single-use send tickets retain independent deadlines.

The launcher and local service share a fresh capability via a private pipe on every launch. The native top-level window supplies it on mail and AI API calls. The OAuth callback uses its own state and PKCE checks. The readiness check exposes two booleans only. This does not protect against malware running as the same user. Disconnect both protocols before giving up access to the device. Uninstall is not a guaranteed wipe of profile data. Revoke access with the provider if the computer is lost.

## Private reporting

Do not post security details in an issue, discussion or pull request. Use GitHub’s **Report a vulnerability** option under Security if available. Otherwise use the [Innovaly contact form](https://innovaly.solutions/#contacto) to request a private security channel. Send only a contact address and the product name until a secure channel is agreed. Never send credentials, real messages or raw logs.

## Saved AI keys

Use Writing and AI to remove each provider key before handing over a computer. OpenAI may be shared by writing and dictation. Removing the key disables all dependent choices in the profile. Revoke keys at the provider if compromise is suspected. The system store described above protects the root. The separately derived AI key protects model preferences and credentials with AES-GCM. Usage, date, revision and a hashed viewer identifier are metadata. The application does not persist one-time transfer approvals. An unavailable protected store is explicitly reported. Memory-only sessions in previous versions cannot be migrated after exit. Uninstall does not guarantee erasure of protected data.

### Connected rules are a separate authorization

Revoking the interactive agent does not revoke a separately approved rule. Pause or remove it under Automations or disconnect the account. The review grants header polling and exactly one typed action per rule. The configured model may suggest fields after separate consent to share the instruction. Neither received mail nor model output can activate a rule. Sender text is unverified. A forged sender or subject can match, so use local actions for sensitive workflows.

Rule history includes matching subjects, sender text, timestamps and provider IDs. Windows saved sessions use the existing encrypted session vault. Standalone persistent connections use the configured encrypted SQLite store. Unlike the 24-hour interactive journal, these records may survive until rule removal or disconnect. Keep up to 250 recent closed or label records plus unresolved follow-ups and approvals. Pause on journal pressure at 1,250 entries. Account limit is 100 rules. Explicit removal clears the rule history and local markers. Device backups can retain old ciphertext.

A single matching IMAP flag operation may run automatically. Legacy rules still require individual approval for moves and batches. Desktop filters have a separate authorization described below. Write intent pauses the rule durably before I/O. An ambiguous outcome remains paused for manual provider inspection. No wildcard IDs, automatic retry of writes, fallback copy/delete, automatic send or permanent delete. MOVE requires an existing selectable folder outside INBOX and excludes recognized trash and junk. Special-use flags depend on the server, so review the actual folder before approval.

## Windows speech and AI requests

Windows dictation requires the launch capability, profile revision, explicit recording gesture and one-shot header. Local audio is bounded raw PCM in memory. Only es and en are passed to the packaged executable. No user-supplied filenames, executable paths or shell commands are accepted. The OpenAI microphone starts a paid recording and submits on stop or at the time limit. Cancel before submission to discard the clip. Neither cancellation nor closing retracts an already transmitted request.

Reply context is separate from SMTP and limited to 4000 characters. Provider responses are rendered as text. Model catalog queries use fixed HTTPS hosts and do not include mail. The local Ollama adapter still rejects cloud aliases and verifies model metadata before a prompt. It may keep a model loaded for ten minutes.

## Desktop draft isolation

Draft URLs contain only random identifiers. No mail, API keys or launch token belong in the URL or web storage. Window close and launch accept only specific loopback routes. SMTP reviews expire independently and disconnect removes all reviews for that account. A provider check consumes the normal cloud allowance but never seals an unsaved credential. A first check may create an encrypted default profile for metering.

## Escritorio 0.20.0

La autorización para usar IA al leer un mensaje no se reutiliza para un documento o un hilo. El lector decodifica TXT y CSV como texto UTF-8, sin evaluar fórmulas. La lectura local conserva como máximo los primeros 64 000 caracteres para la vista. La solicitud de IA iniciada por el usuario incluye como máximo 6000 caracteres. Los adjuntos no se envían automáticamente.

Mejorar valida el objeto de respuesta antes de mostrar contenido en el editor. Si la respuesta local es inválida, Ollama puede recibir una única petición adicional con el original. Las solicitudes de corrección a proveedores de pago no se repiten. Una propuesta aún puede ser incorrecta. El usuario decide si la aplica y si envía el mensaje.

Solo se retoman lecturas de agente vinculadas a la cuenta, al buzón y al identificador del mensaje. Una operación de escritura en estado incierto nunca se repite automáticamente.

## Filtros de correo en escritorio

Activar un filtro autoriza, para esa cuenta y esa entrada, las condiciones y acciones exactas vistas en la revisión. La autorización se guarda por filtro y destino. Puede incluir mover, archivar, mover a la papelera, marcar como leído, destacar y poner una etiqueta local. No permite enviar, reenviar, vaciar carpetas ni borrar mensajes definitivamente. Los cambios sobre mensajes anteriores requieren la casilla explícita y un conjunto de identificadores idéntico al previsualizado. La autorización de cinco minutos para activar se consume una sola vez. Pausar o eliminar detiene próximas ejecuciones. Editar y reanudar requieren otra revisión. Las reglas anteriores no se convierten en filtros.

El proveedor evalúa las búsquedas. Los datos del mensaje nunca eligen acciones o destinos. Un remitente puede ser falsificado. Una carpeta ausente, renombrada o con nueva identidad interrumpe la regla. Las escrituras se registran antes de contactar al servidor. Una interrupción deja el resultado para verificación y no se reintenta. El historial conserva hasta 1250 registros por cuenta en el almacén cifrado o en memoria si la cuenta es temporal. Deshacer necesita identificadores de destino confirmados. Si el servidor no implementa MOVE, la operación requiere UIDPLUS y no es atómica frente a fallos de red. Deben comprobarse ambas carpetas antes de repetir manualmente una operación incierta.

La retirada de una carpeta requiere que esté vacía y sin subcarpetas. Si contiene mensajes, la persona confirma trasladarlos a un destino elegido, limitado a la cuenta, con recuento, identidad y conjunto de mensajes comprobados. Si el lote falla se conserva la carpeta de origen. El campo de búsqueda de carpetas mantiene los destinos recientes solo en memoria.
