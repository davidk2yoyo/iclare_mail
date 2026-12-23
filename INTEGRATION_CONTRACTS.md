# Contracts

- Provider in src/provider.ts exposes capability flags, paged mock changes and lazy attachment lookup. Before live adoption add asynchronous typed account, cursor, revision, folder/label, thread, draft, mutation and rate-limit contracts. Providers own message truth.
- Future inference adapters for OpenAI, Anthropic, Gemini, OpenRouter, Ollama and compatible endpoints must advertise streaming, tools, structured response, region, pricing and limits. Pass scoped, authorized context only. Bring-your-own API access is separate from a consumer subscription. No implicit fallback. Verify Hermes and MCP capabilities before adding adapters.
- iClare 360 remains independent proprietary SaaS. Proposed lookup accepts authorized workspace and contact reference and returns a minimal contact summary or typed no-match/denial. Lead creation, association and follow-up require separate grants and approval receipts. No API routes, authentication claims, live integration or CRM dependencies assumed. Add a fictional adapter before any real connection.
- Keep connectors behind capabilities, explicit scopes, structured errors and idempotency contracts. Record correlation IDs without content. No third-party model, email or CRM traffic in this release.

Phase 2 Integrations shows an in-memory contact directory labeled iClare 360 demo. Its three contacts are fictional and filtered locally by name or company. No endpoint or external account is contacted. The dedicated CRM transport adapter is still future work.

## Protocol boundary

The only socket clients are in tests/protocols.mjs. Each test creates its own scripted server on an ephemeral IPv4 loopback port. Nothing routes user drafts or files into these processes.

| Protocol | Exercised in tests | Still required |
| --- | --- | --- |
| IMAP via ImapFlow | PREAUTH fixture, read-only EXAMINE, UIDVALIDITY, bounded UID FETCH of flags | TLS, OAuth, capabilities, folder mapping, UID epoch reset and reconnect |
| POP3 via node-pop3 | Synthetic sign-in, UIDL deduplication and TOP 0 for headers | TLS, optional TOP detection, explicit retrieval and durable UIDL journal. Never delete on read. POP3 cannot synchronize folders and read flags. |
| SMTP via Nodemailer | Local envelope and message receipt, Bcc absent from delivered headers | Authenticated submission, idempotent outbox, ambiguous delivery reconciliation and approved MIME generation |

Keep real endpoints disabled until authorization and server-side security gates are in place. The preferred path for a corporate account is IMAP plus SMTP where supported. Offer POP3 only as a limited compatibility option.
