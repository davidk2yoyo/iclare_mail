# iClare UI

Inter variable, local Latin subset. Source palette follows the supplied sheet and brief with corporate #2563EB, cyan #22D3EE and navy #0B1F3B. CSS variables in src/style.css set theme surfaces, accent, readable secondary text, borders and shadows. Reserve blur for large cards and modal backdrops. Keep message text on solid surfaces. Use a 238px sidebar, flexible reading split and single-pane phone navigation. Keyboard focus, native dialogs, labeled icon buttons, reduced motion and keyboard resizing are part of the pattern.

Reusable primitives live in src/ui.tsx. Use Lucide for daily controls and dimensional illustrations for agent identities. scripts/brand.mjs draws original transparent SVGs in public/brand, including light and dark lockups, wordmarks, orbital mark, envelope and three agents. scripts/screens.mjs renders the app icon PNG sizes. The official sheet was visible in chat only. These are provisional vector interpretations, pending the original transparent files and brand sign-off. SVG wordmarks use installed Inter or Arial. No contact-sheet crops.

Account components live in src/AccountsPanel.tsx with styles in src/account.css. The selected tint mixes with light or midnight surfaces to preserve text contrast. Uploaded logos replace the account badge and home illustration while the product mark remains in the sidebar. A palette in the selector edits the unified appearance or an individual profile. Mobile collapses the active address to a labeled badge.

The composer is a dedicated native dialog in DraftEditor.tsx. Its header carries a subtle account tint and local-draft status. The editor inherits the neutral theme surface. On narrow screens the account address stays visible, the action bar wraps and addressing rows scroll with the body. composer.css scopes these changes to the writing window.

Keep text formatting and file controls next to the body. Use labeled buttons with pressed state for the three marks. Compact layouts retain the accessible names and use icon actions. Separate sender, recipient and copy fields from the fixed confirmation footer. The review renders the same body as the reading pane and keeps the simulation notice visible at the top.

An assistant panel sits directly under the formatting tools. The local demo badge or device engine selector identifies the source. Text proposals remain editable until acceptance. A separate dictation dialog names the input language, indicates listening state and keeps insertion under user control.

## Service icons

Use SymbolIcon and Brand in src/Icons.tsx for navigation, integrations and AI actions. Adjacent words convey labels and state. The offline Iconify renderer reads a fixed Tabler subset. Update scripts/icons.mjs and run `node scripts/icons.mjs` when adding glyphs. Preserve MIT attribution and brand owners' trademark rights. Existing Lucide controls remain supported.
