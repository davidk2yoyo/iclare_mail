# Agent contract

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
