# Architecture and storage decision

## Desktop 0.43.1 · Linux package

The Linux desktop uses the bundled Node.js executable next to the local gateway. The Debian package is built on Ubuntu 22.04 for compatibility with Jammy-based distributions. It declares the host GTK, WebKitGTK and Secret Service libraries.

## Desktop 0.43 · Local reads during navigation

The desktop gateway restores sessions and the encrypted IMAP copy at startup. Each window then keeps its last desktop status, recent headers, public AI profiles, settings already read, folder trees and up to eight unfiltered first pages in memory. Folder pages are marked local until confirmed. Keys include mailbox identity and folder path. The window never persists this snapshot to browser storage. The existing copy service handles saved bodies and attachments remain on demand.

Navigating back paints the snapshot and rechecks the local service. Account removal, replacement or expiry evicts the affected entries. Reads from a previous session cannot repopulate them. Only concurrent status reads and syncs of the same mailbox are shared. Writes, approvals, sends and credentials stay on the existing validated paths. Leaving the mailbox aborts outstanding IMAP watch requests. Reconnection refreshes the visible folder and resumes enabled IMAP inbox sync.

## Desktop 0.42 · Arrivals, signatures and address books

The local gateway captures unread IMAP arrivals before filters move them. It compares UIDs within the same UID validity and keeps notices only for the running process. Saved IMAP accounts can sync in small parallel batches behind mailbox locks. The desktop webview checks the notices and requests system popups when permissions allow. Windows can hide the main window while leaving its service running.

Signature HTML is projected onto an allowlist of elements, attributes and CSS properties that keeps its typography, spacing and borders. The preview uses the same markup that is sent. PNG logos are attached by content ID, with a plain-text alternative and an exact signature revision checked during review. Contacts for saved accounts use the protected feature store and temporary accounts use memory. A sending identity uses the inbox's address book when the address matches one inbox.

## Desktop 0.36.1 · Reading and destructive actions

The conversation list follows message identifiers and references within the active account and loaded result set. Prefix stripping only changes display text. Snippets are plain text and respect list privacy. HTML mail keeps the sender's design. `server/mail/html.mjs` cleans it and replaces every remote address of a picture with a number, DOMPurify cleans it again in the window, and `public/mail-frame.html` draws it in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, so it has an opaque origin. Its policy allows one script of the app, inline styles, `data:` pictures and the bundled fonts. The sheet and the window exchange only messages: design and pictures in, height, keys and pressed links out. Stored bodies carry a `shape` number, and the copy fetches again those saved without their design. Clara uses the same account-scoped reply and approval path.

Spam and Trash distinguish selected UIDs from emptying the folder. Selected UIDs must still be present in the same account, folder and UID validity epoch. A read flag change may replace the local page without invalidating these targets. Emptying requires the original server view and count. The server bounds that operation by the newest UID in the reviewed view.

## Desktop 0.36 · Startup

The authenticated inbox response includes accounts and headers, so the main window hands that response to the first mailbox mount once. Leaving the mailbox releases its snapshot. A provider sync is independent of this first render. The selected stale account goes first and its results are shown before waiting on another account. Saved recent headers retain their provider sync time. A list reconstructed from the offline copy uses a zero timestamp and remains excluded from automation baselines.

IMAP, POP3, SMTP and message parsers are imported on demand. The encrypted checkpoint store reuses its lookup statements and indexes nonzero expirations. The native readiness probe accepts a successful authorized inbox load. On macOS the Mach-O binary is the bundle entry point, with the local service under Contents/Resources. The optional local signing path checks two matching Developer ID identities and requires successful notarization, stapling and Gatekeeper assessment before exporting the package.

## Desktop inbox transitions and enclosed messages

The live mail screen keeps its latest inbox snapshot in memory across account changes. A new account view derives its rows from its own account ID before refreshing from the local gateway. Selected messages, searches and conversations are reset with the keyed child. A snapshot with an expired session is skipped. Leaving the screen discards the snapshot. No extra message cache is written.

A preview reuses the existing authorized file or folder request with the exact message, mailbox, epoch, part and folder view. PostalMime projects the attachment on demand into bounded headers, text and the inert mail layout. Embedded attachments are counted only. The preview receives no image permissions, original markup or executable code. The original download remains available.

## Desktop 0.35 · Release checks

The main window owns one update session across mailbox switches. Language and display choices remain local. The optional daily check starts after startup and uses a per-channel timestamp. No mail sync, AI or MCP tool triggers a download. The native server reads up to 50 GitHub releases and returns ten recent notes as text. Beta accepts both channels. Stable only accepts published vX.Y.Z tags. Semantic version comparison rejects downgrades and same-number replacements. A missing asset on one platform does not block another. The local service streams one package at a time to a private temporary name, checks size and SHA-256, then renames it. The UI receives a folder name only. No installer runs automatically. The diagnostics endpoint only counts local session state and recent sync activity.

## Desktop 0.34 · Continuity and message display

Each incoming account has its own in-memory conversation list. For remembered accounts with the Windows vault, the manual gateway accepts list, save and remove through POST /api/mail/chats. Each conversation is its own encrypted record (`chat:` plus its key) and a light index (`chats`) holds name, date, length and pin, so there is no limit to how many are kept. Listing never opens a conversation. A save sends only the turns that changed, in parts of up to 64 turns and 120 kB. Parts wait in a separate record that expires in an hour, and the stored text and the index change in one transaction with the last one. Every save names the version it last saw. Zero creates, and an older version or a deleted conversation is refused with `changed`, so two windows cannot overwrite each other. The window then keeps its copy, stops saving it and offers to store it as a separate conversation. The single record of versions up to 0.44 is moved over on first use. Search reads the stored text on this computer, newest first, up to 50 results. Removing the account removes every record. `src/transcript.ts` writes each turn as it was seen, up to 100,000 characters: answers, prepared messages, overviews and the result of a plan, without message identifiers, permissions or anything that can act. Draft text and generated summaries may be sensitive. Only text and speaker are restored, never approvals, tools, message objects or consent. Removing the account clears its features. A temporary connection keeps its conversations in memory.

IMAP tries the envelope date, the Date header and then INTERNALDATE, without fabricating a timestamp. On upgrade, local copies revisit up to 100 recent summaries per folder once. The renderer keeps the existing protected document model. The Windows title bar uses four fixed navigation commands per window intercepted by the native host.

## Desktop 0.34 · AI routing

The local gateway resolves the incoming account ID against live sessions. SMTP never owns a profile. The original device principal remains the default. A separate encrypted row for a mailbox opts out of sharing, including when its key list is empty. No schema migration or credential copy is needed. Unremembered profiles use a second in-memory vault. Saving that mailbox later initializes a blank profile in the protected store. The web worker keeps its existing authenticated principal.

The account workspace, unified reader, reply settings, composer, dictation and agent editor consume the scoped AI context. Detached drafts carry the incoming ID or a unique sender association. A new message without a mailbox association uses the device profile. MCP remains device-wide.

## Desktop 0.33 · Inbox coordination

Desktop sync stages a page of configured IMAP arrival jobs before local filters with a move, archive or trash destination. The page and cursors are committed before any such filter can change message identity. The slowest active arrival cursor bounds the filter search. Pending, in-flight, uncertain and retained failed items reserve their exact source UID within the account and UIDVALIDITY. Filters store a bounded list of these matching UIDs alongside the high watermark, recheck them on later sync and exclude every other UID below the watermark. After filters finish, the service drains staged reads and handles other triggers. No lock is held while waiting for a human decision.

This coordination applies to automatic local filter sync. A manually approved retrospective batch, legacy rules, remote filters, and moves from other mail clients remain separate operations. A reviewed draft is never sent by this queue.

## Desktop 0.36 · Automations as drawings

`src/flow.ts` is the one model of an automation, shared by the window and the server. A flow has a start (`when`) and a list of steps. A step is an action or a question with two lists, `yes` and `no`. A question is always the last item of its list, so the ways never join again. Each way has at most one destination. `checked` rebuilds a plan from known keys on the server, `troubles` names what is missing on screen and `upgrade` turns a job of an earlier version into blocks.

`server/mail/workflows.mjs` walks the drawing and records a `trail` with the blocks each message went through. The same trail paints the test in the editor and the path in Activity. Local changes are listed in `changes`. An approval must repeat that list exactly, and execution stops at the first uncertain write. Moving goes last because it gives the message a new number.

`src/Flows.tsx` holds the list, the proposals and the activity. `src/FlowEditor.tsx` draws and edits. `src/flow-ideas.ts` has the templates, the sentence of each flow and the reading of a request without a model. A model proposal is read tolerantly by `readProposal` and never activates anything.

## Desktop 0.45 · Own blocks and steps that send

A `Choice` is a step with a name, a prompt and up to six results, each with its own list of steps. Like a question, it is the last item of its list. `workflows.mjs` turns every result into a numbered question of the single reading of the message, so a block costs one request. The model answers with numbers only. The library lives in the `blocks` feature of every account, joined by identifier, so disconnecting an account does not lose it. `src/Blocks.tsx` holds the maker, the library and the approval.

`send`, `forward`, `mail` and `hook` leave the computer. `outgoing(flow)` lists them exactly. Creating, updating or switching on an automation that acts alone must repeat that list, as an approval of one message does. `server/mail/outbound.mjs` composes them from the plan and the headers, and hands mail to the same outgoing queue as the composer, with an identifier derived from account, event and step so that a repeat is the same message. A hook is one POST with no redirects. An answer that never came stays uncertain and is not repeated.

## Desktop 0.46 · One message for each person

`src/people.ts` reads a pasted list, CSV or the first sheet of an .xlsx without a spreadsheet library: it opens the ZIP, inflates only the sheet and its shared words, and never runs formulas. It also fills `{{fields}}`. What a list says is text and cannot add fields or formatting. `src/Letters.tsx` holds the list, the model and the review. The model provider receives the request and the names of the columns, never the rows.

`server/mail/letters.mjs` takes the final messages with one approval that must repeat their number. It composes every one before recording any, records the batch before queueing it, and derives each message identifier from the batch and the address, so a repeated request is the same batch. The messages go through the outgoing queue of the composer, 20 seconds apart, marked `batch` so that they do not use the room of personal drafts. Late messages return to Drafts and continue only after another approval.

Pictures inside the text are runs with `image` and `width`. `delivery.mjs` checks the bytes again and attaches them by content identifier.

## Desktop 0.47 · Summaries of a period

`src/periods.ts` turns "last three months" or "December" into dates without a model, and only when the request is a summary of a period and nothing narrower. `MailChat` gathers the headers from the mail server with `search_mail`, page by page, up to 1,000. Automatic mail is left out. Messages are read in the same batches and with the same results as the other overviews, 100 at a time, so going on does not read them again. One last request puts the one-line summaries together, never the whole messages.

## Desktop 0.50 · Google and Microsoft

`server/mail/oauth.mjs` signs in with the system browser and PKCE. An account that comes in this way is an IMAP and SMTP account with `provider`, so reading, organizing and sending use the same services as any other. The calendar is a second, separate consent for the same account.

`server/mail/cloud-calendar.mjs` speaks to each provider, and `cloud-agenda.mjs` keeps a bounded encrypted copy: 45 days back, 120 ahead. Identifiers that leave it start with `cloud:`. The provider stays authoritative: a change carries the version that was seen and is refused if it is no longer the current one. `calendar.mjs` joins these entries with the local ones, so the screen, Clara, free times and alerts see one calendar.

`src/ProviderSignIn.tsx` has the sign-in, the calendar consent and the registration data of this copy. Automations do not write in connected calendars.

## Desktop 0.49 · Automations with the calendar

`When.on` in `src/flow.ts` adds `before`, `after` and `due`. They start from an entry of the calendar instead of a message, once for each occurrence, and only while the app is open. `Act.do` adds `event`, `alarm` and `deadline`. `slots` and `duration` put free times in a reply or a message.

`server/mail/workflows.mjs` asks `calendar.mjs` for every change as `workflow`, without guests. It keeps what it created in `calendarUndo` and takes it back only while it has not been changed since. A missing date (`date`) or a full agenda (`slots`) stops the run with its reason. Messages keep the same approval with the exact recipients.

## Desktop 0.48 · Calendar

`src/calendar.ts` holds the terms shared by the screen, Clara, automations and connected calendars. `src/moments.ts` does the arithmetic of days, zones and repetitions. Local days stay local, and a weekly event keeps its hour when the clocks change. `server/mail/ics.mjs` reads and writes iCalendar for invitations and linked calendars, and `zones.mjs` translates Windows zone names.

`server/mail/calendar.mjs` is the only service that changes the calendar. It lives in the encrypted store with settings, alerts already told and dates waiting for an answer. Every change that only concerns the person returns an undo ticket that takes back that change and nothing that came after it. Telling others goes through the outgoing queue and needs a confirmation that repeats the exact addresses.

An invitation enters by itself only if the person has written before to its sender, and it waits for an answer. Only the address of the organizer can change or cancel it, never with an older sequence. `src/date-hints.ts` finds dates in Spanish and English without a model and proposes; it never adds. Calendars by link are downloaded from public https addresses only, without credentials, with size, time and redirect limits.

`src/agenda.tsx` has the requests and the card with a proposal, used in the message, the chat and the calendar. `AgendaMail`, `AgendaAlerts` and `AgendaSpace` are the reader, the reminders and the views over `CalendarBoard` and `EventForm`. In the chat, Clara asks for days with `agenda` and proposes with `events`, using short codes instead of identifiers. Apps connected by MCP do not see the calendar: that needs its own permission.

## Desktop 0.28–0.32 · Per-mailbox workspace

`LiveMail` selects one receiving identity from the gateway. The local preference stores an opaque identity or an explicit unified selection. Switching remounts the mailbox so folder state, reading buffers, queued replies and the Clara dock cannot be reused by the next account. The all-mail view has no agent authority. The same profile can still synchronize several accounts in the background. The desktop account picker is a context selector within an authenticated device, not an authorization boundary between different people.

`Workspace` renders the home and template gallery from the live header window. Priority counts mean starred or follow-up rows in this window. The gallery starts an editable plan. The dock and the full-page studio share `AgentDesk`, the model configuration, tool registry and IMAP service. AI selection in the home prompt gives conversational context only. A saved agent is an explicitly enabled workflow.

A job revision has a new id. New arrival workflows checkpoint the last considered UID and UIDVALIDITY with the event queue in the encrypted workflow feature. The cursor advances through nonmatches and stops before overflow. When the visible window cannot cover a gap, an IMAP UID search selects the oldest outstanding page and fetches at most 100 headers. The next refresh continues the backlog. Retry of a queued older item looks it up by the original UID. Checkpoints and per-job event keys prevent repeating finished work. The first snapshot after a UIDVALIDITY change is a new baseline. An opt-in catch-up policy permits resuming a saved cursor after cold start.

Weekly jobs use local wall time and run on the first eligible sync that day. Summaries and delay triggers still use the recent window. Provider filters run first, so messages already moved out of INBOX may never match an arrival job. Storage remains the existing encrypted desktop feature store. Chat memory lasts for the running window. No cloud scheduler, schema migration or new package is required.

## Desktop 0.22.0

`src/mail-chat.ts` holds the conversation without any network. Messages get a number that stays fixed during the conversation, and only numbers from the list that was sent lead back to a message. `src/MailChat.tsx` decides what is sent and asks first.

Two structured tasks support it. `chat` returns a brief answer, numbers to read or show, a reply target with a note, or a request for an overview. `digest` returns a group, a summary and a stated date per message. Neither has a field for an action. Replies reuse `reply`, `write` and `revise`, and open in the normal editor. Overviews run two batches of ten at a time and keep partial results. The conversation and summaries live in memory and are lost when the application closes.

## Desktop 0.21.0

`server/providers.ts` turns every provider answer into a phase (thinking or writing), text, or a cause. Output room includes reasoning tokens. A rejected `reasoning_effort` or `response_format` is dropped once per model. `server/tasks.ts` makes at most two paid requests per action, and the daily limit applies to each.

Structured answers (`plan`, `rule`, `workflow`, `agent`, `find`) are read tolerantly and rebuilt from known keys only. Unknown keys never reach the interface and unknown steps are rejected.

`automationAi` gives the mail service two calls: the current provider and model, and one write. `workflows.mjs` uses it only when the job holds a grant for that same provider and model with a daily maximum. The answer can fill summary, request, date and draft. It cannot choose recipients, steps, or folders. Failures keep their cause and can be retried. Limits leave the message queued with a time.

The mailbox question sends numbered headers first, then up to five bodies chosen from that list. Numbers outside the list are ignored.

## Desktop 0.20.0

MailFolders owns one folder tree per IMAP account, an optimistic overlay and an ordered queue of edits. server/mail/folders.mjs resolves Archive, Trash and Spam by role, keeps the last six pages per account so a queued action still binds to exact identifiers, and refuses permanent deletion outside Trash and Spam. server/mail/pool.mjs keeps at most two idle signed-in connections per account for 20 seconds and never replays an operation. Unread totals use a separate connection outside the account lock. POP3 has no folders by design and OAuth accounts remain read only.

## Desktop 0.19.0

LiveMail coordinates account windows, LiveReader renders a selected message and MailFolders manages server views. Each message is bound to an account, mailbox, epoch and provider identifier. Readers fetch at most 100 recent records or a page of older mail. The display groups related IDs in the current page. MIME data loads on demand.

The local gateway owns the mail store. Existing account records retain their encryption format. Feature rows derive different keys from the protected root. The outgoing queue freezes the approved envelope and records an uncertain result before calling SMTP. A background tick only decrypts a scheduled queue once its next item becomes due. The optional Sent copy uses the original MIME message. A failed copy never triggers SMTP again.

The workflow planner accepts only the vocabulary in src/agent-contract.ts. The server validates proposals and approval targets independently. A user can create workflows without AI. Local evidence, fixed drafts and reports run outside the account sync lock. PDF extraction operates on downloaded bytes in a worker with memory, page, size and elapsed time limits. Approval writes acquire the account lock. Rules created in earlier versions retain their original storage and consent boundaries. The previous query interface is available within the agent dialog.

Windows uses the existing DPAPI-protected vault. The optional tray setting changes only the current user's startup entry. Quitting stops synchronization, reminders and scheduled delivery. The hosted demo does not run these desktop workflows.

Start with a single React/TypeScript package and explicit provider, command, UI and persistence boundaries. Extract shared packages once a desktop host or authenticated API exists. Production topology below is a proposal. The demo mailbox stays in the browser. The optional Phase 3 local reader runs in Node.

## Authority and modes

| Mode                      | Authoritative records                                                                              | Cache, policy and limits                                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Provider-backed (default) | Gmail, Graph or IMAP owns provider messages. PostgreSQL owns app records.                          | Cursor per scope and bounded headers. Fetch bodies and attachments on demand. No server mailbox mirror.                                                                              |
| Local-first desktop       | Provider owns messages. Desktop SQLite tracks local changes and optional offline windows.          | One encrypted file per profile with key in OS keychain. Explicit offline pins only. Browser IndexedDB is a disposable cache.                                                         |
| Authorized cloud          | Provider still owns mail. PostgreSQL holds only explicitly scoped projections for persistent jobs. | Require unexpired account, agent, message and operation grants. Separate semantic and external processing grants. Recheck before reads, retries and side effects. No blanket access. |

The browser simulates all three preferences with local fixtures. The Node SQLite harness exercises a bounded, append-only mock delta, checkpoint and expiry. It is independent of the web bundle and unencrypted, for fixtures only. The browser snapshot simulates provider and app state for a small demo. Production must separate disposable cache from durable notes, grants, drafts and events.

## PostgreSQL proposal

Apply db/001.sql then db/002.sql once with an isolated migration owner on an empty PostgreSQL instance with pgvector available. Tests use ephemeral PGlite. Hosted databases may require a DBA to create the role or set the extension schema. Verify search paths and restrict CREATE privileges. Version deployments with a migration ledger, checksums, backup and upgrade rehearsal before production.

- accounts scopes ownership, mode, consent deadlines, quota and usage. credentials reserves fields for a sealed token, nonce and external key reference. No token exchange or key service exists.
- cursors records a provider scope and checkpoint. messages keys metadata by tenant, owner, account and stable provider handle. A generated simple-language search document and GIN index cover subject and sender. Use parameterized websearch_to_tsquery with the same configuration. No body or attachment column.
- embeddings relates 384-dimensional fixture vectors to cached messages and a model. Keep dimensions and model versions separate. Start with exact distance on authorized rows. Benchmark tenant partitions before adding approximate indexes. Prevent inference through counts, diagnostics, exports or shared caches.
- comments and audit survive header eviction. Agents, permissions and automations have independent records. No cross-user sharing yet. Audit uniqueness models a single final outcome per request. Production needs a separate append-only stream for intermediate steps and signed approval receipts.

## Synchronization

1. Discover provider capabilities. Start with a user-selected recent window and a bounded header page. Save mailbox identity, scope, generation and checkpoint. Do not automatically backfill.
2. Use Gmail historyId with label changes, Graph per-folder delta links with immutable IDs where supported, or IMAP UIDVALIDITY plus UID and optional MODSEQ/QRESYNC. SMTP is submission only. Push events wake the poller. Deduplicate by account, scope, stable identifier and revision.
3. Apply upserts, tombstones and checkpoint atomically. Invalidate affected vectors, previews and stale plans. On cursor expiry reconcile the authorized window. For UIDVALIDITY changes discard invalid mappings and grants. Refresh provider state before retrying a write. Never retry uncertain sends automatically.
4. Honor Retry-After, capped exponential backoff with jitter, account fairness and bounded retries. A durable outbox stores operation IDs. Require conflict review for changed items. Start with PostgreSQL row locks. Add Valkey for short-lived leases and rate limits only when contention warrants it. Durable records stay in PostgreSQL.
5. Stream attachments only on request after provider and access checks. For explicit offline or workflow needs, use tenant-scoped S3-compatible keys, encryption, scanning, short-lived downloads and lifecycle expiry. Count bytes before admission. No bucket configured.

## Supabase evaluation and portability

Supabase is a reasonable first hosted pilot for managed PostgreSQL, pgvector, backup options and optional S3-compatible Storage. Validate region, data processing terms, extension versions, pooler semantics, backup retention, restore granularity, egress and plan pricing before purchase. Keep application roles behind an authenticated API. Never expose service credentials to browsers. Use transaction-local identity with pooled connections. Avoid reliance on vendor auth SQL helpers, realtime or edge functions for correctness. Exercise a logical dump and restore on self-hosted PostgreSQL with the same extensions. Self-hosting gives control over keys and residency but needs patching, replication, on-call and recovery management.

## Cost model

Illustrative assumptions in decimal GB, not a provider quote. For 1,000 accounts × 2,000 headers × 1.5 kB, allow 3 GB raw and 6 GB with a 2× row/index allowance. If 100 accounts opt in for 500 vectors each, 50,000 × 384 × 4 bytes adds 76.8 MB before row and index overhead. Budget another 1 GB for app records. At an assumed $0.15/GB-month for 7.08 GB plus $0.03/GB-month for one equivalent backup, variable storage is about $1.27/month before minimums. A separately authorized 20 GB of objects at $0.025/GB-month adds $0.50. Default objects cost zero. Add base compute, WAL, replicas, requests, downloads, bandwidth, provider quotas and separately metered inference. Do not infer a total bill from storage alone.

In production reserve bytes transactionally, reconcile table/index/object sizes daily and report per tenant. Alert at 80%, stop optional indexing at 90% and reject new cached content at quota. Keep deletion, export and checkpoint repair available. Enforce configured maximum age at read and purge expired headers, vectors, caches and objects on a schedule. SQL currently checks counter bounds only. No production metering job exists.

## Phase 2 · browser account model

The demo stores identities, a current view, local rules and one snapshot together. Existing first-generation snapshots migrate original messages, notes, drafts and activity into personal, preserving immutable message IDs. New fictional accounts use distinct message IDs. The prototype requires globally unique internal message IDs. Add a provider mapping keyed by tenant, account and external ID before connecting providers.

The unified view is a projection. No copies are made when switching. Search, prompts and filters consume that projection. Approval checks the exact account, message ID and version against the underlying store. Cross-account events appear only in All accounts, where undo can compensate the whole selection. Rules always point to one account and need a manual review. A new draft selects a sender, a reply defaults to the source account, and a stored draft retains its owner. Notes stay separate. Reset and export cover all profiles.

This application-level scoping protects against accidental edits in a demo. It is not authentication. All profiles in the browser belong to one local demo user. Different browsers and Site viewers do not sync. Backgrounds, logos, signatures and rules persist in the same IndexedDB snapshot. Logos are locally decoded from PNG/JPEG/WebP (2 MiB input limit, 16 MP decoded limit), scaled into a 192 px square and re-encoded as PNG. No remote URL, raw markup, or OAuth token is accepted. A production upload pipeline must preflight decoded resource limits, enforce server policy and scan any shared asset.

The composer keeps recipient text, optional cc and bcc strings and plain text in local drafts. Reply creates a new object without inheriting copies or private notes. The demo has no envelope transport. A future rich provider adapter must separate Bcc envelope recipients from public message headers, validate addresses and request explicit send approval.

## Phase 2.5 implementation

The editor loads on first compose. ProseMirror owns selection, keyboard handling and edit history. A restricted document schema maps paragraphs to typed text runs with three marks and a plain body for search. The reader and confirmation dialog share MessageBody. Signatures are account snapshots and use a local PNG badge. Images and files selected explicitly by the user are browser-only data URLs. A 1 MiB selection takes roughly 1.33 MiB before JSON overhead. Files count toward quota, including in Sent. Production should separate blobs and use on-demand reads. New undo entries record only identity, revision, folder, tags, star and read state.

The outbox stores one reviewed message by account and local ID. A saved draft changes folder in place. A reply links to a root ID in the same account. The historical field named from represents the destination for local outgoing rows. A real provider mapping must separate From, To, Cc, Bcc and Reply-To, and track immutable provider identifiers. Local folders are exclusive and user tags are additive, independent of the fixture category. Collection membership checks use account, ID and version.

The mock inbox appends deterministic pages from src/delta.ts to the existing fixture set. A single IndexedDB transaction writes the next snapshot and cursor. Each scope advances independently. Replays preserve edits and never overwrite known IDs. Gaps reject and an invalid offset restarts bounded replay. The demo has no provider tombstones, remote edits, background worker, multi-tab locking or delivery reconciliation.

## Optional device inference

src/assistant.ts defines the text tasks, deterministic demo functions and the asynchronous browser model adapter. Each invocation uses a fresh session and an abort signal. Closing the panel or navigating away aborts pending work. Only text can return to the editor. No session can access mailbox mutation APIs. The built-in Prompt API avoids packaging or hosting model weights and leaves the default path usable without them. Browser support is uneven. The alternative of a local Whisper runtime remains under evaluation for desktop, with an explicit model installation and separate CPU, memory, license and language tests.

src/Dictation.tsx probes for local speech availability before enabling recognition. The browser manages language packs. The UI requires user action to install and start, keeps transcripts in component memory, and stops listening when hidden or closed. The editor, writing prompt and command bar have separate insertion callbacks. Neither microphone nor model approval authorizes a message operation.

## Personal AI gateway decision

Use one same-origin TypeScript gateway alongside the Vite client. A small database interface keeps the AI vault portable. The private Sites deployment uses a Worker and D1 for an encrypted settings record per visitor. D1 is auxiliary. The proposed PostgreSQL mail model and local demo mail cache remain independent. Credentials, usage counters and style preferences do not enter mail state. Browser and device paths work without the gateway.

Build with `npm run build:worker`. The package in site-build contains a standalone server/index.js with embedded assets and the schema migration under drizzle. Deploy behind authenticated Sites dispatch with the existing project ID, the DB binding for D1 and the secret in [SECURITY.md](SECURITY.md). Never use the local harness in shared hosting. The gateway strictly limits targets to HTTPS provider endpoints. Each operation receives the minimum context for the task and returns text only. There are no model tools or background inference jobs.

## Phase 3 local transports

The hosted Worker exposes AI endpoints only. Direct sockets and local model access require a separate installation. server/local.mjs is the composition root for the loopback-only Node pilot. OAuth, protocol readers, cache and HTTP policy live in server/mail. There is no arbitrary proxy or arbitrary executable model action. The client renders provider strings as text in a separate view. Only the selected message or attachment can be requested by the local reader. Notes and provider folder mutations are outside this contract. See the version 9 agent boundary below.

The cache key scopes the provider, server and account to the fixed INBOX window. IMAP compares UIDVALIDITY, obtains recent UIDs and flags, and requests envelopes only for unknown UIDs. POP3 uses STAT plus individual UIDL calls and TOP 0 only for new identifiers. Gmail lists up to 20 INBOX IDs and requests missing metadata only. Graph projects up to 20 headers and read flags on each sync. A complete successful window replaces the old snapshot atomically. Repeated entries are counted only once, missing entries fall out of the window, and a failed read leaves the last cache intact. This bounded refresh may miss arrivals outside the window. Future historyId, delta links and per-folder checkpoints are still required for continuous synchronization.

### Version 8 · local-first reader

Unified mail joins the latest windows by account, epoch and provider ID, ordered by date. The browser requests cached state at entry and every 30 seconds while visible. Optional per-account two-minute polling calls the existing sync service only while the view is visible. It stops on navigation or sync failure. This intentionally avoids a background mailbox clone. A fetch generation prevents late responses replacing the next message. Only an opaque account color preference persists in the browser. No provider content enters the demo index or undo records. AI processing is separate and subject to the version 9 controls below.

The provider reader translates mail to text runs, a suggested reply address and file descriptors. POP3 retrieval is all-or-nothing. Gmail may supply small embedded MIME parts. The desktop shell reuses the same local process and security boundary as the browser pilot. It requires Node 24 to avoid embedding a second copy of the runtime in each package. Tauri starts and supervises the loopback service. There is no separate native mailbox implementation.

### Version 9 · agent and automation

A shared TypeScript module supplies the constrained bilingual command grammar, registry, plan validation, follow-up batches and subject automation. The hosted demo has its own in-memory engine per sample account while Unified mail is mounted. The local gateway owns one engine per connected account and supplies only its cached snapshot. Browser state never authorizes an action against the provider. Starting, stopping or undoing tasks needs no upstream traffic. After a successful bounded sync the server offers the new snapshot to an active rule. Epoch change revokes the rule. This observes newly seen IDs in a rolling window and cannot guarantee delivery of every arrival. A failed sync does not create tasks.

The optional model translation step uses the existing provider abstraction and a strict output shape. It never receives a list of messages to select targets. The user checks the translated command, then previews matches locally. Per-message AI summaries and editable response suggestions use the separate reading assistant. SMTP, speech recognition, browser APIs and external calendars have no implicit tool access through the agent.

## First-run state

The wizard replaces the shell until exit, suppressing global mailbox shortcuts and avoiding background inbox mounts. The origin-local marker iclare.welcome.v1 stores a step (0–6) and demo/live choice, or done. Missing or invalid markers show welcome without resetting data. A live selection is only a route hint. The local status endpoint must still report a receiving account. The wizard delegates connection, identity validation and AI changes to their existing panels. Credentials, message contents and unsubmitted form fields are excluded from progress. List privacy is a display preference, not access control.

## Desktop distribution

The worker embeds the web assets. The desktop runtime packages only the local server, its shared modules and the npm dependency trees for mail protocols and parsing. npm resolves the installed graph offline. Staging admits library code, data, entry points and notices and records package locations, versions and registry integrity values. Windows CI scans the complete staging tree before bundling.

Windows setup uses the Tauri NSIS bundler. The app starts runtime/node.exe by absolute path alongside the local server. The install is per-user and the packaged Node stays private to the application. The macOS bundle carries the official Node binary with its publisher signature in Contents/Resources/runtime. Linux continues to use Node on PATH.

The launcher asks the system for the mail key before starting the service: DPAPI on Windows, the login Keychain on macOS and the Secret Service through libsecret on Linux. The key travels once through the private pipe. If the store has no key but encrypted files exist, the launcher never creates another one. That launch keeps accounts in memory and leaves the files untouched.

## Public product site

website/build.mjs emits two static HTML documents sharing a local stylesheet, script, images and fonts. The marketing demo never imports client code, mounts private endpoints or writes to browser storage. Host only the website/public tree on a separate origin. The standalone gh-pages history permits independent publication without mirroring the private app repository.

## Manual mail setup

Onboarding and Integrations share the connection form. Manual desktop approvals are scoped to a host and port, with independent IMAP, POP3 and SMTP sessions. The cache identity includes the login and port for manual sessions. The public website is the static tree at website/public on main. It has no mailbox backend.

## SMTP onboarding

The onboarding account list projects live inboxes and matches active SMTP senders by exact address, as in the composer. Outgoing setup preselects the address alone. Credentials, destination consent and send grants stay separate. The server remains the authority on session expiry.

## Inbox colors and optional sending

The setup wizard and unified inbox use the same reactive color picker keyed by mailbox ID. The existing mail.color preference remains compatible across upgrades. The connections screen offers a separate SMTP action for IMAP and POP3. It resets the destination approval, password and send permission before opening a form, and selects an existing live sender for the same address when available.

## Paired manual mail setup

One address drives the IMAP or POP3 form and an optional SMTP section. Each approved host and port uses its own validated sync call. Only an explicit request for sending submits enable=true. A rejected second request keeps the incoming session and reopens just the outgoing fields, without its secret or consent. The Windows launcher uses the existing locked windows-sys bindings to protect a per-user key with DPAPI. Windows uses a separate encrypted SQLite store for saved connections. The default cache remains in memory.

## Native application boundary · 0.11.0

The desktop build selects src/desktop.tsx before Vite resolves the entry graph. It opens Accounts or Inbox from authenticated mail status and does not initialize the browser example store. The account service works independently of the AI profile. The native WebView receives a one-launch capability from its parent. Mail and AI require this capability in desktop mode, except the PKCE callback.

A saved password account has no until field. On launch, the foreground inbox refreshes saved incoming connections without a cached window. SMTP never sends during restore. The user can opt out of persistence and disconnect either protocol. Legacy leases retain their original expiry until explicitly upgraded. Account retention does not extend agent or delivery approval.

## Distribution

GitHub Actions builds the reviewed main revision and publishes its desktop installers to this repository with a temporary GitHub token. Only the distribution job requests write access. The website reads public release metadata without credentials. See distribution/README.md.

## Native AI profile · 0.12.0

The local launcher passes a per-user DPAPI-protected root through its private pipe. The service derives an independent 32-byte key using HKDF-SHA256 with the context iclare-mail/ai-profile/v1. The profile lives alongside the mail database in ai-profiles.sqlite. It reuses the gateway's authenticated encryption, revision checks and usage counter. Initialization is idempotent. An authentication failure blocks reading and overwriting that profile. A missing native vault or failed database open is reported as session-only storage. The browser receives provider IDs and a storage capability flag, never the stored keys.

Writing and dictation share a profile, with separate choices and one OpenAI key. Save never calls a model. Explicit verification uses a fixed prompt. Approved transfers still bind to the selected revision. Desktop and the default local command use the account-first entry. Browser examples are a separate development target.

## Mail reading and composition · 0.13.0

The supplied Thunderbird comparison and the [Thunderbird header implementation](https://github.com/thunderbird/thunderbird-desktop/blob/main/mail/base/content/widgets/header-fields.js) informed the sender and reply identity display. [Roundcube message actions](https://github.com/roundcube/roundcubemail/blob/master/skins/elastic/templates/includes/mail-menu.html) and its [compose controls](https://github.com/roundcube/roundcubemail/blob/master/skins/elastic/templates/compose.html) informed the pinned action group and optional signature. The public Mobbin previews for [Front composition](https://mobbin.com/explore/screens/b3c29b26-9e7e-4dcb-9fe3-c90e1e3078c6) and [Lemni inbox](https://mobbin.com/explore/screens/68aa3af4-c84d-4a60-bffc-8e3935bc4b63) were checked against the finished desktop screens. The editor groups formatting controls and reveals Cc/Bcc next to recipients. The reader keeps a list and content pane, with recipient details collapsed to preserve space on narrow windows. The full Mobbin catalog was not connected. No third-party UI code, screenshots or assets were imported.

The reader renders an inert tree limited to 6,000 items and 48 nesting levels. Text remains available for forwarding, accessibility and approved AI operations. The service extracts message identifiers and visible recipients. Reply-all excludes connected addresses and duplicates, and is offered only when the resulting list fits the recipient cap. It cannot infer undisclosed aliases. Bcc is never derived from incoming mail.

The desktop and example editors share ProseMirror. The SMTP service derives text and HTML from validated runs. Optional signatures live in the SMTP account record, persist with its encryption and lifetime, and are excluded from the assistant input. Replacement of a signature invalidates pending reviews. A reply carries the original Message-ID as In-Reply-To and References when supported. No sender-provided CSS or arbitrary outgoing HTML is accepted.

## Connected mailbox automation

The local mail gateway owns one poll timer and per-account locks shared with sync, account replacement, delivery and manual operations. Active inboxes use a 100-header window every 120 seconds while the service runs. A manual sync also evaluates rules. The gateway refreshes the baseline before activation and resume. Only rules active before that refresh can act on those arrivals. Provider truth is fetched again on sync. No new dependency, hosted worker, mail body copy or AI job runs in the timer.

SQLite checkpoints store encrypted rules, a bounded journal and deduplication state under a separate authenticated key namespace for remembered connections. Other connections use a map in process memory. IMAP uses UIDVALIDITY and a UID high-water mark. An epoch change pauses rules and invalidates pending operations. Other providers use up to 4,000 recent IDs and newest-first overlap. A disjoint window cannot distinguish every newly revealed old message from an arrival. A gap larger than the window can miss messages. This is best effort, not a complete provider change feed. Rule storage is per local user and assumes a single gateway process.

## Desktop 0.14.0

Settings owns Accounts, Writing and AI, and Privacy. The inbox plus button requests an empty account form. Foreground IMAP refresh and explicitly approved automation schedules are separate. A failed read keeps the last usable window. Only account-busy responses trigger a delayed retry for opening, paging or sync. Delivery is never retried.

For earlier IMAP mail, validate the cursor against the last UID in a known window. Resolve its sequence position after read-only EXAMINE and matching UIDVALIDITY, then read up to 100 earlier headers. Only one such page per account is held in memory. It is separate from recent cache, agent context and rule execution. An unavailable HTML part can fall back to plain text without fetching an attachment.

The local AI adapter exposes a name-only model list via GET /api/ai/models. Discovery is independent from the approved model check. Hosted requests cannot use loopback. Local inference still validates model metadata before transmitting any text.

## AI and voice · 0.17.0

The Windows bundle includes a statically linked, CPU-only Whisper helper and local multilingual weights. The WebView AudioWorklet emits 50 ms, 16 kHz mono PCM frames. Local dictation groups speech by pause or 27 seconds, queues bounded requests and passes PCM over stdin to the helper. It has a fixed working directory, fixed model and language allowlist. Cloud transcription uses a complete WAV clip after explicit selection. Hidden views and cancellation release tracks. No cloud fallback is automatic.

Profiles support optional reading and automation assignments. The gateway validates saved keys and runtime eligibility, enforces the automation route, and supports an explicit per-draft provider. Catalog queries have fixed destinations. Ollama, OpenAI, Nebius and OpenRouter use incremental responses for interactive writing. The parser exposes only text and requires a completion event. The final payload carries quota usage. The reader retains the reply source outside the outbound draft. A selection edit is bound to its original ProseMirror document.

## Independent desktop editing · 0.18.0

A same-origin navigation with a random 128-bit draft identifier opens a separate Tauri window on a worker thread. The desktop entry mounts one composer instead of starting inbox sync. A launch-bound BroadcastChannel transfers just the draft, optional reply context and sender metadata in memory. The service stores independent short-lived SMTP reviews and consumes exact tickets once.

Local Whisper serializes speculative snapshots and final phrases, dropping stale previews on rotation. Only final text reaches the editor. OpenAI audio retains the explicit one-clip flow. Local Ollama validates model metadata, warms through an empty chat request and gives generation a separate deadline renewed on stream activity. No content retry or automatic cloud fallback.

## Tratamiento de respuestas y recuperación en 0.20.0

El servicio de redacción mantiene la lectura incremental del proveedor para detectar progreso y cancelación. El texto visible se libera después de validar la respuesta completa. El editor integrado y el servidor comparten la validación. Ollama local recibe un esquema de un solo campo para la corrección. Una respuesta sin una edición verificable conserva el original y muestra el motivo.

Los agentes reservan las lecturas antes de consultar el contenido del primer mensaje. El registro guarda hasta 250 tareas por cuenta y una lista acotada de identificadores recientes para evitar duplicados. Si todas las plazas están protegidas aparece un aviso. La recuperación depende de que el mensaje siga en la ventana sincronizada. Las escrituras se tratan por separado. El lector de facturas compara cantidades en unidades menores y remite al original cuando no puede establecer un total único.

## Filtros de correo de escritorio

MailFilters usa el selector de FolderPicker. La ruta local de filtros comparte la exclusión por cuenta de gateway, el almacén de sesiones y el cliente de correo. La vista previa usa UID SEARCH y confirma los identificadores, la carpeta y UIDVALIDITY antes de aplicar cambios. Cada lote guarda la intención y el historial permite compensar mensajes individuales. Las reglas de automations mantienen su autorización anterior. No interviene un modelo.

La búsqueda unificada lee páginas de cada bandeja IMAP. Para localizar más resultados consulta por separado las carpetas seleccionables que devuelve el servidor. Se muestran accesos por cuenta y ruta, y los mensajes se piden al abrirlos. Cada fragmento usa hasta 512 bytes de una parte text/plain, hasta 50 mensajes por solicitud y 140 caracteres visibles. Se omite ante error y se excluye de la copia de cabeceras recordada en la bóveda.

## Configuración de IA en 0.25.0

src/AiCenter.tsx con `native` es la única pantalla que cambia ajustes de IA en la aplicación. ClaraSettings.tsx guarda si Clara pregunta antes y retira los permisos recordados. ClaraConnect.tsx gestiona MCP. AgentDesk, MailChat y los asistentes solo leen esos valores y abren la pantalla con `settings`. MailAgent.tsx queda para la demo. Automations.tsx con `old` administra reglas existentes sin crear nuevas.

## Conexiones de la ventana

El navegador da seis conexiones a la ventana. watch.mjs escucha todas las cuentas con una sola petición y termina con la primera que tenga novedades. MailAlerts.tsx la cancela al salir de la bandeja. turns.ts deja tres para el trabajo de fondo (sincronizar, carpetas, contadores y confirmar una lista), de modo que siempre queda sitio para abrir un mensaje. Una petición nueva que dure segundos debe pasar por ahí.

memory.ts guarda en la ventana los últimos 80 mensajes abiertos y las respuestas de Ajustes. Se pierde al cerrar y al desconectar una cuenta. copy.mjs descarga los textos por turnos entre carpetas, de lo más nuevo a lo más antiguo, y se interrumpe cuando llega algo nuevo. Las búsquedas en la copia leen cien filas y ceden el paso.

## Correo listo y herramientas de fuera

outgoing.mjs guarda en cada borrador quién lo escribió (`by`) y si espera el clic de la persona (`ask`). La operación `waiting` los reúne desde memoria y ReadyMail.tsx la consulta cada dos segundos en cualquier pantalla. Editar o guardar desde la aplicación borra ambas marcas. `find_people` busca en los contactos de envío, la bandeja, la copia local y Enviados, y solo entonces pregunta al servidor. Las listas guardan ahora la dirección de los destinatarios (`rcpt`).

server/mail/links.mjs es el cliente MCP. Habla HTTP con las dos generaciones del protocolo, JSON o eventos, y entrada y salida estándar con programas locales. Una sola ruta, POST /api/mail/links, sirve a ClaraTools.tsx y al chat. GET /api/mail/connected recibe la vuelta del inicio de sesión con un código de un solo uso.

El chat admite seis solicitudes por turno cuando hay herramientas y cuatro cuando no. El modelo ve un nombre por herramienta (`servicio.herramienta`) y sus datos. La ventana traduce ese nombre, pide permiso y ejecuta.

## Clara y MCP en 0.24.0

server/mail/tools.mjs reúne las operaciones del buzón con un único registro de cambios. Lo llaman tres clientes: la pantalla (POST /api/mail/tools, con los permisos de la aplicación), los flujos automáticos y server/mail/mcp.mjs (POST /mcp, con clave propia y permisos elegidos). server/clara.mjs traduce la entrada y salida estándar a ese servicio y ofrece las mismas órdenes en la terminal. Cada identificador de mensaje incluye cuenta, UIDVALIDITY, UID y carpeta, por lo que uno antiguo se rechaza en lugar de afectar a otro correo.

El chat admite hasta cuatro solicitudes por turno para buscar antes de contestar. La búsqueda y las propuestas se resuelven en la aplicación. El modelo solo ve números de la conversación.

## Integración con el asistente de correo en 0.23.0

La sincronización ejecuta primero los filtros IMAP activos y las reglas anteriores. Los agentes, las respuestas de ausencia y la copia de cabeceras usan la bandeja que queda después de esos cambios. El chat recibe la lista de entradas de la aplicación. El permiso de chat no activa filtros ni autoriza envíos. La carpeta de destino y el conjunto de mensajes de una aplicación retroactiva siguen sujetos a la revisión de cada filtro.

### Attachment receipts on Windows (0.23.1)

The main WebView2 controller observes DownloadStarting and StateChanged for blob URLs from the local mail origin. It never sets a path, changes Handled or bypasses the download UI. The bridge serializes terminal events as JSON to the main view. React accepts only its own pending blob URLs, keeps paths in memory for the transient notice and expires pending entries after one minute. Only COMPLETED yields a saved notice. Other browsers only report initiation. No filesystem API is exposed. Folder visibility is a device preference. Expanding the reader leaves the message list mounted to retain its scroll position.

The Windows target directly references three already locked transitive dependencies. webview2-com 0.39.1 uses MIT. windows 0.62.2 and serde_json 1.0.157 use the Apache-2.0 alternative. The desktop inventory and notices are generated from Cargo metadata.

### Saved mail on the device (0.27.0)

server/mail/store.mjs owns a second SQLite file beside the vault, in WAL mode. Rows and texts are deflated and sealed with AES-256-GCM. server/mail/copy.mjs decides what enters it: every folder list first, then texts from newest to oldest within the chosen span, in small batches that share the account connection. It compares UIDVALIDITY, UIDNEXT and flags, so later runs only request changes, and mail that left the server leaves the copy. Junk, trash and virtual folders keep lists without text.

The window asks twice. A folder request with local: true answers from the copy without any network, and the same request without it follows to confirm. The first answer paints the list. The second replaces it in place, keeping the scroll position. If the server fails, the first answer stays with a notice. Opening a message reads the copy first. Clara, filters and MCP use the same path. A message list or body is never uploaded anywhere by this feature.

POST /api/mail/copy returns the state and a stamp per folder. The window repaints the open folder when the stamp changes. Automatic runs happen only in the packaged app. Tests and journeys enable them with ICLARE_MAIL_COPY=1. POP and OAuth accounts are not copied yet.

### Desktop window (0.27.0)

LiveMail receives the logo and the window options and draws one bar. src/shell.css loads last and scopes every rule to .nativeMail, so the web demo keeps its layout. MailRow draws a message and RowTools its pointer actions, which are hidden from assistive technology because the toolbar and the keyboard offer the same ones.

### Clara and mailbox appearance (0.26.0)

The inbox and the non-modal Clara panel share a flex container. Collapsing the panel leaves its React state mounted. Closing it unmounts the assistant and cancels pending work. On narrower desktops the folder tree moves into the existing drawer. At 760 CSS pixels or below the conversation uses a bottom panel. The same mail gateway, provider consent and approval checks apply. Opening a conversation does not grant access to a message.

ClaraAnswer renders an allowlist of text, strong emphasis, inline code, headings and lists. It never interprets raw HTML, external links or images. The plain draft and tool proposal are separate from the presentation. Inbox rows are derived once per data change, and chat range counts are reused across keystrokes within a minute.

The desktop reads the existing account color and blends it with theme surfaces. A user-selected PNG, JPEG or WebP is decoded locally and drawn proportionally into an 80 × 80 transparent canvas. Only the resulting PNG is stored in localStorage under the account ID. No remote logo service, provider change or new dependency is involved.

## Web · Beta pública

The website resolves one GitHub release for the version, notes, checksums and all desktop downloads. The beta publisher promotes selected CI artifacts by commit and digest. No GitHub credentials are sent to visitors.

## Command Center conversation

`LiveMail` mounts one `AgentDesk` per mailbox, always in the same place of the tree. In the Command Center it gets `spread` and takes the space next to the folder rail. Leaving the Center only removes that flag, so the conversation and any request in progress go on beside the mail. A question reaches `MailChat` as an object that is asked once. From the Center it starts a new conversation, and while Clara is working it waits written in the box.

The request in progress, its question and its error belong to the in-memory book of each account in `MailChat`, not to the component. Changing the message, the account or the page does not cancel them, and `ClaraStatus` shows them above with a stop. A change that needs approval waits for the person in any case. Disconnecting the account aborts the request and refuses the question. Closing the application ends it.

## Folder names and shared signatures

`folderLabel` only changes what is read on screen. Every request keeps the path of the server. Names such as `picture:0` have a meaning only inside the signature that stores them, so pasted code takes its pictures from the one account whose signature matches, and never from another by position.

## Writing, signatures and the AI permission

`src/RichBody.tsx` edits runs of text. `src/mail-format.ts` turns them into HTML and a readable plain version, and `src/paste.ts` reduces copied HTML to the same runs. `src/SignatureEditor.tsx` owns the signature. Its pictures are written as `picture:N` in the code and stored apart. Web pictures are only fetched after a click, through `/api/mail/signature-pictures`, and saving waits for that decision. `server/mail/permissions.mjs` holds one permission per AI provider. `server/api.ts` checks it before quota, before budget and at each request a provider adapter makes.
