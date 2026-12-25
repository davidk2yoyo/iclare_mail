# Delivery stages

0. Foundation research and license screening recorded. Obtain official standalone logos. Complete dependency and security due diligence on any candidate before reuse.
1. Shell, themes, iClare UI primitives and provisional icons delivered. Add screenshot baselines, automated contrast checks and keyboard/screen-reader review.
2. First mock slice, multi-account selection, personalization, basic threads, draft templates, local rule editor and contact lookup delivered. Phase 2.5 adds typed rich drafts, local attachments and signatures, account contact suggestions, linked replies, simulated sending and receipts, custom folders and tags, and persistent incremental demo arrivals. Remaining work includes remote edit conflicts, saved searches, virtualization, snooze, collaboration, Agent Hub, advanced account setup and notification preferences.
3. The first local read-only window now supports IMAP, POP3, Gmail and Microsoft 365. Version 8 adds opt-in SMTP after review, bounded body and file reads, foreground synchronization, encrypted app-password sessions and portable Tauri launchers. Next validate against authorized test tenants, then implement provider-native history and delta tokens, additional folders, retry backoff, native keychain storage, submission reconciliation and signed installers. Keep live data separate from AI pending additional consent controls. Plan PostgreSQL migration and restore drills. Verify Supabase plan, legal region, budget, retention and RPO.
4. Personal API providers and bounded writing and transcription are implemented. Version 9 adds per-account authorization, an optional model interpreter and reviewed local follow-ups. Next validate with approved test accounts and keys. Add durable signed approval receipts before cloud operation.
5. Version 9 includes a session-scoped subject rule with manual approval, pause, resume, stop, expiry and history. Durable scheduling, retry control and cross-device workers remain open.
6. Calendar export creates a local .ics reminder. Remote calendar writes, connected MCP and CRM access require official contracts and authorization.
7. Complete security review, load, accessibility, localization, packaging, incident response and release gates. No production access or deployment included.

Device assistance now has a browser API adapter and an explicit deterministic fallback. Next validate speech packs and model inference across supported machines. Evaluate a portable offline Whisper adapter and an authenticated, read-only remote MCP pilot. Confirm supported hosts, explicit tenant scopes, OAuth and revocation before exposing any inbox tools.

## Desktop 0.10.0

Windows x64 has a per-user installer with a private Node runtime. Signing, reputation checks, interactive native acceptance, and simplifying provider setup remain open. The macOS and Linux previews still require external Node. Account provisioning and automated provider registration remain out of scope.

First-run setup is available. Next validate the native UI on Pop!_OS and Windows, package runtime dependencies, sign installers and simplify the prerequisites for connecting existing mailboxes. Account provisioning and automated provider registration remain out of scope.

Product site follow-up includes final brand approval, the selected hosting domain and public source and download links once actual releases are authorized.

Website follow-up — replace the Health preview symbol with the approved source from iClare Salud once available.

## Desktop connection setup

Manual IMAP, POP3 and SMTP setup ships in the native app. Validate with authorized provider test accounts before release. IPv6-only servers, custom OAuth registrations in the UI, OS-managed persistence and production signing are pending.

## SMTP onboarding

Manual SMTP pairing is available for IMAP and POP3 during onboarding. Provider-specific automatic outgoing discovery and OAuth sending remain pending.

## Inbox colors and optional sending

The inbox color preview and optional SMTP setup are available during and after onboarding. Cross-device color synchronization remains out of scope.

## Manual mail setup

Available in the Windows test build are paired setup, optional outgoing mail, independent retry and opt-in encrypted sessions for seven days. Pending work includes native secret stores on macOS and Linux and acceptance with authorized providers.
