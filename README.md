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
