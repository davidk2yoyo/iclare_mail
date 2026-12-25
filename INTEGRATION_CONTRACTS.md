# Contracts

- Provider in src/provider.ts exposes capability flags, paged mock changes and lazy attachment lookup. Before live adoption add asynchronous typed account, cursor, revision, folder/label, thread, draft, mutation and rate-limit contracts. Providers own message truth.
- Future inference adapters for OpenAI, Anthropic, Gemini, OpenRouter, Ollama and compatible endpoints must advertise streaming, tools, structured response, region, pricing and limits. Pass scoped, authorized context only. Bring-your-own API access is separate from a consumer subscription. No implicit fallback. Verify Hermes and MCP capabilities before adding adapters.
- iClare 360 remains independent proprietary SaaS. Proposed lookup accepts authorized workspace and contact reference and returns a minimal contact summary or typed no-match/denial. Lead creation, association and follow-up require separate grants and approval receipts. No API routes, authentication claims, live integration or CRM dependencies assumed. Add a fictional adapter before any real connection.
- Keep connectors behind capabilities, explicit scopes, structured errors and idempotency contracts. Record correlation IDs without content. Only explicitly authorized inference and transcription may contact a provider. Email and CRM stay simulated.

Phase 2 Integrations shows an in-memory contact directory labeled iClare 360 demo. Its three contacts are fictional and filtered locally by name or company. No endpoint or external account is contacted. The dedicated CRM transport adapter is still future work.

## Protocol boundary

server/mail is a local Node module only. Socket fixtures in tests/protocols.mjs and tests/live-readers.mjs use ephemeral IPv4 loopback ports. Nothing routes user drafts or files into these processes.

| Protocol | Exercised in tests | Still required |
| --- | --- | --- |
| IMAP via ImapFlow | PREAUTH fixture, read-only EXAMINE, UIDVALIDITY, bounded UID FETCH of flags | live TLS validation, OAuth for IMAP, capabilities, folder mapping and reconnect |
| POP3 via node-pop3 | Synthetic sign-in, UIDL deduplication and TOP 0 for headers | More live TLS validation and explicit retrieval. UIDL and TOP are required. Never delete on read. POP3 cannot synchronize folders and read flags. |
| SMTP via Nodemailer | Local envelope and message receipt, Bcc absent from delivered headers | Authenticated submission, idempotent outbox, ambiguous delivery reconciliation and approved MIME generation |

Mail connections are restricted to the explicitly configured local runtime. The preferred path for a corporate account is IMAP plus SMTP where supported. Offer POP3 only as a limited compatibility option.

## Personal AI contract

GET /api/ai/profile returns key presence, settings, usage, viewer tag and revision. POST /api/ai/save changes a single credential and preferences with optimistic concurrency. POST /api/ai/test, /write and /transcribe each need explicit approval and a matching viewer and revision. Tests send a short prompt only. Writing accepts a fixed task, language, scoped text up to 6,000 characters and an optional first name. Audio is a bounded blob with an explicit language. See src/ai-contract.ts and server/api.ts. The daily counter includes failed provider attempts and resets on the first use of a new UTC day.

| Adapter | API | Handling |
| --- | --- | --- |
| OpenAI | [Responses](https://developers.openai.com/api/docs/guides/text/) | store disabled, output text only |
| Claude | [Messages](https://platform.claude.com/docs/en/api/messages/create) | Anthropic key and API version, text blocks only |
| Gemini | [generateContent](https://ai.google.dev/api/generate-content) | exclude thought parts |
| OpenRouter | [Chat completions](https://openrouter.ai/docs/api-reference/chat-completion) | request no collection and disable fallback routes |
| OpenAI voice | [Transcriptions](https://developers.openai.com/api/docs/guides/speech-to-text/) | multipart file, model and language only |

These are implemented adapters. CI substitutes only the external transport for gateway checks. Model access, billing and retention depend on the user's provider. The [local plugin package](plugins/README.md) uses a [portable manifest](https://developers.openai.com/plugins/build/plugins) and a [Claude Code manifest](https://code.claude.com/docs/en/plugins-reference). It handles deliberately pasted text only. Client installation remains unverified. No chat login, subscription tokens, remote MCP server or public listing.

## New AI and mail adapters

- [Ollama Cloud](https://docs.ollama.com/cloud/api) sends bearer-authenticated, non-streamed chat to ollama.com/api/chat. Local Ollama uses the fixed loopback port, first checks /api/show, then calls [/api/chat](https://docs.ollama.com/api/chat) without a key. Both read message.content only. Existing encrypted profiles get missing model defaults at read time.
- [Nebius Token Factory](https://docs.tokenfactory.nebius.com/quickstart) accepts slash-qualified catalog model IDs, a bearer key and OpenAI-compatible chat completions at api.tokenfactory.nebius.com/v1/chat/completions. Model availability varies by account.
- Local GET /api/mail/status returns sanitized session metadata. POST /api/mail/authorize starts OAuth. GET /api/mail/callback accepts a single-use state and code. POST /api/mail/sync uses a configured host plus app credential, or an opaque session reference. POST /api/mail/disconnect clears one session and checkpoint. SMTP verification never calls sendMail.
- [Gmail](https://developers.google.com/workspace/gmail/api/guides/sync) and [Microsoft Graph](https://learn.microsoft.com/en-us/graph/api/message-delta?view=graph-rest-1.0) distinguish the initial window from full delta tracking. Current adapters only implement a rolling window. HTTP 429 is surfaced for a later manual retry. An expired session needs a new login.

## Local version 8 routes

All paths below are relative to /api/mail. Responses are no-store. POST requires JSON, the loopback Origin, x-iclare and x-iclare-approve. These endpoints are absent on the hosted Worker.

| Route | Contract |
|---|---|
| POST authorize | Optional full flag requests gmail.readonly or delegated Mail.Read with User.Read instead of metadata-only permissions. No send scope. |
| POST sync | Optional remember for password-based sessions on an encrypted installation. SMTP requires enable to keep a verified session. |
| GET inbox | Session descriptors and last bounded windows keyed by account. No passwords, tokens or content returned. |
| POST open | Account id, epoch and message. POP requires retrieve true. Returns reply address, safe runs and file descriptors. |
| POST file | Same binding plus part. Returns a safe filename and base64 file data. Only Graph file attachments in the first 100 entries are supported. |
| POST prepare | Active SMTP id, comma-delimited addresses, subject and text. Up to 25 unique plain addresses and 32,000 text characters. Returns normalized draft, from, ticket and expiry. |
| POST deliver | Only id and ticket. Consumed once, within 120 seconds. Returns accepted and rejected addresses or an uncertain status. No automated resend. |

### Version 9 contracts

- POST /api/mail/agent accepts an account id and a discriminated action. See AgentCall and AgentView in src/inbox-agent.ts. Server state supplies headers, account, expiry and current mailbox epoch. The web preview never calls this endpoint.
- POST /api/ai/write with task plan uses the configured provider and quota. Interpret the response as a single JSON command object. Reject additional fields, unsupported verbs and malformed results before display. No automatic execution or model retry.
- Calendar export is a local iCalendar VEVENT for tomorrow at 09:00 in the current device time zone, serialized as UTC, with a 15-minute duration and generic summary. It does not invite anyone or connect to a calendar provider.

## Local account lifetime · 0.11.0

In native mode, API requests require the launch header except for the OAuth callback. Status exposes canSave. A password connection with remember=true is stored only if encrypted storage is available. With remember=false it ends on shutdown. POST /api/mail/keep accepts an active password connection ID and keep=true to upgrade a previous session. OAuth deadlines are provider-bound. POST /api/mail/disconnect forgets one protocol, cached headers and pending approvals. No password is returned by these routes.
