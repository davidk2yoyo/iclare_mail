# Agent contract

## Mail ready to send and outside tools

`find_people` (read) returns people by name or address, with whether the user has written to them. `create_draft` (draft) accepts `ready`, which shows the message with a Send button, and `draft`, which replaces one the same assistant wrote and the person has not touched. `draft_status` (draft) tells whether it waits, was edited, scheduled, sent or discarded. No tool sends.

Clara's answer may include `write` (to, cc, subject, text) for a new message and `tool` (name, input as JSON text) for a connected service. The window resolves names to addresses, asks when several people fit, and asks before each tool unless the person allowed that reading tool. An unknown tool name returns an error to the model and calls nothing.

## Desktop 0.34 · Agent grants

New AI grants bind the mailbox workflow to the current profile revision, provider, model and daily budget. The runtime rechecks before invoking the provider. A stale grant stops the AI step and needs explicit editing and authorization. Legacy grants without revisions only work on the shared profile until a scope change. Returning to the shared profile does not revive them. Pending mail operations retain their original target checks.

## 0.32 desktop changes

Clara includes `scope` alongside `tool` and `args` on the local tools route. For a filter, preview the planned destination and creation flag, then supply the returned one-use ticket with unchanged terms and destination. A changed preview requires a fresh review. The separate workflow route supports enable, disable, update and acknowledge in addition to the previous operations. Acknowledgement only records human verification of an uncertain result.

## Original fictional mailbox

A user-entered command matches a finite English or Spanish grammar in src/core.ts. Unknown requests ask for a supported command. No generated HTML, code, SQL or model instructions. Matching uses fictional inbox fields. “Summaries” extract the first sentence. Agent presets change shortcuts and attribution, with identical local permissions.

| Tool family | Inputs and output | Authority and risk | Replay and failure |
| --- | --- | --- | --- |
| Search / summarize | Supported scope → typed message list rendered by React | Local fixture read, low | Repeatable. No matches returns empty. No read audit in demo. |
| Archive, trash, restore to inbox | Operation plus 1–100 unique id/version pairs → updated box | Folder write, elevated for trash or bulk | Preview all agent mutations, bulk and trash. Stale or foreign targets reject the whole operation. |
| Star/unstar, read/unread | Same plan → updated box | Flag write, low | Clicks apply directly. Agent proposals require confirmation. |
| Undo | Event ID → updated box and compensating event | Same write scope | Allowed once if every affected version still matches. |

Plan IDs prevent repeat commits in one snapshot. The activity history includes actor, selected targets, timestamp, operation, previous values and undo. Production must minimize stored before-images and bind canonical operation, versions, grant, tenant, actor, expiry and exact approved subset on the server. Current TypeScript registry has no authenticated transport. Notes and drafts are local editor features outside this registry.

Next tools include thread lookup, classification, folders, labels, comments, assignments, drafts, replies, forward, send, filters, schedules, CRM, approvals and execution status. Each needs runtime input/output validation, permissions, risk, audit, retries and reversibility. Assistant reads, Copilot proposes, authorized agents act within bounded low-risk grants and autonomous workflows require explicit persistence consent. Only the first two are simulated. Never elevate through prompt text.

The action target now includes the account. A scoped view rejects changes and undo outside that account. Automation Studio builds a local draft from a small English/Spanish grammar or editable fields. It filters one inbox by label and optional sender text. Only archive, star and mark-read rules exist. Save, pause, resume and remove modify browser preferences. Preview uses the same scoped approval and audit path as direct actions. No scheduler or autonomous calls run.

Organize and simulated send are currently manual UI actions. No agent or rule can invoke them. The send review displays one immutable choice of recipients, account, body, signature and files. Navigating back to edit discards the pending choice. Each successful confirmation creates one local receipt with no send undo. Folder and tag assignments are reversible within the affected account while the message version matches.

## Unified mail · version 9

The TypeScript registry and reducer in src/inbox-agent.ts run inside the single-user Node service for connected mail and inside the tab for the fictional preview. The service chooses the live account and snapshot. The planner has no transport for body reads, attachments, mail mutation, external messaging, SQL or code. The user can still open a result in the regular reader. That action follows the reader's independent consent path.

| Tool | Input and output | Permission and effect | Validation and lifetime |
|---|---|---|---|
| search | Bilingual command to a list of header projections | Read or Copilot. Local read only. | One account and mailbox epoch. Sender, subject, today, all or unread. Reject unsupported flags. |
| follow | Approved message IDs to one batch of follow-ups | Copilot. Local, reversible tasks. | One active ticket per account for two minutes. Require exact header equality, unique subset and current grant. Reject the batch on a stale target. |
| watch | Reviewed subject substring to one session rule | Copilot plus explicit rule activation. Creates local tasks only. | Excludes the existing window. Stops at five tasks, grant expiry, epoch change, disconnect or stop. Paused syncs skip new IDs. |
| undo | Batch event ID to updated tasks | Copilot. Local removal only. | Same session account. Replaying an undone batch fails. Exported calendar events are independent. |

A grant is scoped to one account for at most 15 minutes. Revocation clears the pending capability and automation. The local journal retains the latest 100 events and up to 100 outstanding tasks. Tasks outside the latest window remain removable. Approving a changed scope requires a fresh review. Unsupported, mixed or unsafe requests fail closed. The optional model suggestion is a single JSON command string parsed with the same grammar. It only fills the editable input. Execution always requires another user action.

## Connected automation contract

POST /api/mail/automations requires the existing local review headers, account id and op. The connected Watch path opens the editor. The original temporary watch reducer remains available for examples.

- list returns persistence, rules, sync health and events. preview accepts from and subject substrings combined with AND, at least one required, plus action and target. Actions are follow, label, read, star and move. Only label and move need a target.
- activate consumes the account-bound two-minute ticket for the reviewed input and epoch. No backfill. pause, resume and remove take the rule identifier. Resume establishes a fresh baseline.
- apply consumes an individual pending event for the authorized rule, account, epoch, UID and stored target. The server checks window membership and provider identity again. dismiss resolves a local marker or pending review. Applied changes require manual compensation.

## IMAP history and local models

The earlier-message reader is user-driven. It does not expand agent scope or automation inputs beyond the recent window. Listing installed Ollama names never grants inference consent. Local generation follows the same single permission as any provider, granted when it is saved in Settings, AI, even though it does not consume the API quota.

## Dictated instructions

Speech populates an editable instruction. A dictated rule uses the configured automation engine after review. The existing schema, account permissions and activation ticket still apply. Transcribing or generating a draft never activates rules or sends mail.

## Model diagnostics

An explicit model check uses a fixed prompt and the exact selected provider and model. It grants no consent for mail processing, account changes or delivery. Unsaved credentials are scoped to catalog and test calls. Writing and automation continue to use saved credentials.
