# iClare Mail

**The Agentic Email Platform** · INNOVALY BUSINESS

Fictional, browser-only prototype. No sign-in, API keys, real sending, external models or production services. Use a single tab and fictional inputs.

## Accounts and personalization

Use the account selector in the header or the sidebar footer. The three sample inboxes work individually or together. Select the palette next to any identity to set its background, local logo, display name and signature. All accounts has its own independent color and logo. Add demo account creates a fictional inbox, with no provider connection. Use test addresses. The logo and other preferences are local to this browser.

Choose a sender in Compose, insert a template or signature and save the draft. In the Studio North mailbox expand the first conversation to view prior messages. Use the filter button for text or attachments. In Automations, try “Star follow-ups”, then Build, Preview and Approve. Rules run on demand only. Integrations includes a fictional contact directory.

## Start

Use Node 24 with npm. Run `npm ci`, then `npm run dev` and open the printed localhost address. Run `npm run build` for static output in dist. See [testing](TESTING.md) for verification.

1. Type **Archive all newsletters** in Command Center and press Enter.
2. Deselect one of the three messages. Approve the remaining two.
3. Open Archive, then Activity. Choose Undo to restore the two selected messages.
4. Use Ctrl/⌘ K to find “roadmap”, write a private note, or save a reply draft. Use + for supported commands.
5. Open Settings for Spanish, demo data export or reset. The moon switches theme. Drag or use arrow keys on the divider to resize reading space.

Mail, actions, notes and drafts persist in IndexedDB. Theme and language use localStorage. Agents are scripted presets sharing one deterministic grammar. Sample emails stay in English. Storage mode and retention controls save preferences only. Quota is enforced against serialized demo data. SQLite and PostgreSQL examples run in tests independently.

## Guide

[Product](PRODUCT_VISION.md) · [Architecture and costs](ARCHITECTURE.md) · [Security and recovery](SECURITY.md) · [Agent tools](AGENT_TOOLS.md) · [Integrations](INTEGRATION_CONTRACTS.md) · [Design](DESIGN_SYSTEM.md) · [References](DESIGN_REFERENCES.md) · [Reuse study](REPOSITORY_EVALUATION.md) · [License policy](LICENSE_POLICY.md) · [Inventory](DEPENDENCIES.md) · [Notices](THIRD_PARTY_LICENSES.md) · [SBOM](sbom.json) · [Roadmap](ROADMAP.md) · [Changes](CHANGELOG.md).

## Writing a message

Use Compose, choose the sender in the unified view and add recipients and a subject. Cc and Bcc expand on demand. Pick a template to insert it above the signature. The expand icon gives extra room. Save draft or Ctrl/⌘ S stores the message in this browser. Closing with unsaved edits asks before discarding them.

## Try the mail flow with fictional inputs

1. Pick Studio North and open Inbox. The refresh icon fetches one new fictional message per selected mailbox per click, up to three per mailbox. Each cursor persists with its messages.
2. Choose Reply. Try Ctrl/⌘ B, I or U, insert the signature and attach a sample text file. Personalize the account first to include a logo. In a new message the address fields suggest fictional contacts from the selected sender's mailbox.
3. Choose **Simulate send**. Review sender, recipients, optional copies, content and attachments. Edit or explicitly confirm. The message appears in Sent, the conversation and Activity. No transport runs. Private notes are separate.
4. Open an inbox message and use **Organize message** to create a folder or label. Save, then visit Activity to undo the assignment. The empty collection remains available in its account.

Use only fictional attachments. The local limit is six files and 1 MiB combined per message, within the overall snapshot quota. Supported formats are TXT, PDF, PNG, JPEG and WebP. Embedded images appear below the text. Demo data and exports are unencrypted. The application has no live account setup. Protocol interoperability tests are separate Node processes on loopback.

## Assisted writing and dictation

Open Sales → Partnership proposal. Try Summarize, Suggest reply and Edit reply. In Compose, choose **Write with AI**. Describe the message, use the arrow, edit the suggestion and insert it. Try Shorten, Formal, Friendly, Polish and Subject. Replacing the full draft body removes inline text styling. Ctrl/⌘ Z restores the previous body. The signature and files stay separate.

**Local demo** is the default. It uses sample responses and rules. Where a compatible browser exposes the built-in LanguageModel API, the engine selector offers **On-device AI** with translation to the interface language. Choosing it and requesting an action may download browser model data. Results depend on OS, hardware, language, browser version, origin permissions and available storage. No cloud model or API key is used.

The microphone appears in Command Center, the composer and the writing instructions. Pick a language and install a language pack if your browser offers it. Start dictation requests microphone access. Stop and review the editable transcript before inserting. Command Center still needs an explicit command submission. The browser must support local speech recognition over a secure context or localhost. If unsupported, type or use the OS keyboard at your discretion. Check its privacy settings separately.
