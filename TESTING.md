# Verification

Use Node 24. Run npm ci, npm run licenses, npm audit, npm test and npm run build. The four Node tests cover mock attachment isolation, scope and replay, SQLite and PGlite with vector. No services or environment variables required.

Install Chromium via npx playwright install chromium and run npm run browser. For a system browser use CHROME=/usr/bin/chromium npm run browser. This starts a private preview on 4197 and tests command input, selective approval, persistence, history, undo, palette, private notes, resizing, theme, mobile navigation and Spanish. It includes button-name and viewport geometry checks. It does not replace a screen-reader audit or pixel baselines.

For visual inspection start npm run dev -- --port 3000 then run node scripts/screens.mjs with CHROME set to an installed Chromium path. Inspect screens/desktop.png, dark.png, tablet.png, mobile.png, review.png and inbox.png. Only the PNG app icons from this script are tracked. The dev and production builds are client-only. Vite may warn about Lucide's use-client directives. No server component boundary depends on them.

GitHub Actions uses the stable Chrome installation on the Ubuntu runner via CHROME to avoid a separate browser download.
