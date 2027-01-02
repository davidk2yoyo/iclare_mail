# Verification

## Editor y firma

scripts/reply-ui.mjs responde, cambia de correo al instante y abre Ajustes, y comprueba que el texto, el archivo y la hora pasan a la ventana. También cierra guardando y descartando, prueba sin ventana disponible y durante la cuenta atrás del envío. En una ventana de 640 px de alto comprueba que la ayuda de IA deja sitio para escribir y deja pasar la rueda.

scripts/signature-ui.mjs pega tres veces una firma con seis imágenes, la copia a otra cuenta por su código y con **Usar la firma de**, y comprueba que se dibujan todas. tests/folder-names.mjs comprueba los nombres de carpeta. scripts/ai-ui.mjs deja a Clara trabajando mientras abre otro correo, Ajustes y otra cuenta, vuelve desde el aviso y la detiene desde arriba.

tests/rich-mail.mjs comprueba el HTML y el texto que salen con listas, citas, alineación y enlaces, que el transporte rechaza enlaces y formas que no conoce, y lo que se conserva al pegar. tests/signature.mjs comprueba la foto a cada lado, las imágenes adjuntas, los límites y que una firma antigua sale igual. scripts/editor-ui.mjs escribe un mensaje con todo, lo mira en claro, oscuro, 390 y 320 px, y compara lo visto con lo que sale. scripts/mail-042-ui.mjs sube una foto de 1600 px, la pone redonda, pega una firma copiada y trae una imagen de la web.

## Un solo permiso para la IA

tests/super-mail.mjs comprueba que otro proveedor no hereda el permiso, que retirarlo detiene también las automatizaciones y que el servicio no deja salir otra petición, ni siquiera para reparar una respuesta a medias. Tras `npm run build:desktop`, scripts/desktop-mail.mjs guarda la IA y escribe sin más preguntas. scripts/ai-ui.mjs comprueba que un «Ahora no» no envía nada, que un «Permitir» basta para chatear y resumir, y que al retirarlo vuelve a preguntar antes de enviar.

## Conexiones reales y correo guardado

Tras `npm run build:desktop`, `node scripts/speed-ui.mjs` abre la aplicación con siete cuentas ficticias sobre conexiones HTTP reales. Los demás recorridos responden dentro del navegador y no pasan por su límite de seis conexiones. Falla si un mensaje guardado tarda más de un segundo (dos en GitHub): al entrar, al volver de Ajustes, mientras se sincroniza y recién abierta la aplicación con un servidor de correo que tarda tres segundos. También comprueba que Ajustes y un mensaje ya visto no esperan a un servicio lento. tests/watch.mjs y tests/turns.mjs cubren la espera única y los turnos.

## Desktop 0.43.1 · Linux installer

Desktop builds on Ubuntu 22.04, installs the .deb with APT and opens the installed application from /opt with a disposable keyring. For a clean-machine check, run `sudo apt install ./iClare-Mail-Linux.deb` on Ubuntu 22.04 or 24.04 x64 without Node installed. The app should open from the launcher and the bundled runtime should report Node 24.

## Desktop 0.43

Use Node 24 and CHROME with `npm run check:mail`. The memory tests exercise eviction, stale reads, isolation and page bounds. After `npm run build:desktop`, run `node scripts/desktop-offline.mjs` to exercise two fictional accounts. It takes the upstream offline and holds local folder, inbox, status and AI profile reads until the user has navigated between saved views. It then checks that reconnecting triggers IMAP sync, that a pending manual sync leaves navigation available, and that an account set to manual stays out of the next automatic refresh. The local gateway remains available, as it does when the computer loses external connectivity.

For installed-client acceptance, enable the encrypted copy, wait for saved messages and restart without internet. Check a saved body, an unsaved attachment and a manual-sync account. Reconnect while viewing a folder and confirm the current selection remains stable.

## Desktop 0.42

Run the full `npm run check:mail` suite with Node 24 and CHROME. The new tests cover IMAP UID validity, contact isolation, a signature with inline logo and stale signature review. The browser journey verifies cross-account notification navigation, editing a signature, scrolling to the last reply fields and switching address books. The AI journey verifies that a filter created from chat can be found in the filter registry. Native notification permission, Windows tray behavior and actual delivery formatting need installed clients.

## Desktop 0.37.0

On the GitHub runners, `scripts/desktop-native.mjs` opens the real macOS and Linux applications three times. The first launch creates the key in the system store, the second finds it, and the third, with the key removed, must report session-only storage and leave the encrypted file byte for byte the same. On macOS PATH has no Node, so the bundled one is used. `sign-mac` repeats it with the installed, signed and notarized package. The microphone prompt, a real account and an update over a previous version need [a real Mac](distribution/FIRMA_MACOS.md).

## Desktop 0.36.1

With Node 24 and a free port 4198, run `npm run build:desktop`, then `node scripts/desktop-startup.mjs`. Nine fresh Node processes restore four synthetic accounts with 100 encrypted headers each. The medians measure process start through service readiness and through the authenticated inbox response. This excludes native launch, DPAPI, rendering and live providers. For comparison run the same script in a separate checkout of 27b3792 with `--status-first` to include the former session request. Avoid concurrent workloads. Use the same worker payload and Node dependencies in both directories to isolate the local service. These diagnostics have no CI timing threshold.

In the Linux development environment with Node 24, the median authenticated inbox response went from 1,984 ms on 27b3792 to 1,257 ms on 50c9a78. Service readiness alone went from 1,781 ms to 1,182 ms. Windows launch time remains unmeasured.

Run `npm run check:mail` with CHROME configured. The EML journey checks for one inbox request at startup. The copy suite verifies that a restart preserves the sync timestamp. The staged runtime smoke test checks dynamically imported providers and the authenticated startup handshake. The macOS shell tests use stand-ins for Apple tools.

Run `CHROME=/usr/bin/chromium node scripts/reader-review.mjs` after the desktop build. Check `screens/reader/after` for five related messages, repeated reply prefixes, an HTML newsletter with remote images blocked, the reply action before templates, and account settings in light, dark and narrow views. `scripts/folders-ui.mjs` checks that canceling permanent deletion in Spam leaves the server untouched and confirms emptying Trash. `scripts/ai-ui.mjs` exercises the draft action with a fictional provider and explicit permission.

## Desktop account switching and EML

After `npm run build:desktop`, run `CHROME=/usr/bin/chromium node scripts/desktop-eml.mjs`. The test holds back the inbox response while switching between two local IMAP accounts, checks for cross-account rows and verifies that the attached message loads only on request. It also checks collapsed Vercel metadata, inert HTML, text fallback and responsive layout. Run `node --test tests/eml.mjs` for MIME and malformed input cases.

## Desktop 0.50.0

`scripts/connect-ui.mjs` signs in against fictional Google and Microsoft services on its own port, never with a real account. It saves and removes an invented registration, adds a calendar, signs in again, and creates, changes and removes events with a guest. `tests/cloud-agenda.mjs` covers the copy of connected calendars. Real accounts remain untested until the app is registered.

## Desktop 0.49.0

`tests/calendar-flows.mjs` runs automations that start from a fictional calendar and write in it: one run for each occurrence, missed meetings, dates that cannot be found, free times in a reply, guests checked again before sending, and undo. `scripts/calendar-ui.mjs` also invites a person from the form and checks the exact approval.

## Desktop 0.36.0

`tests/flow.mjs` runs the engine over a fictional inbox: both ways of a question, several changes in the drawn order, conversion of earlier jobs, the exact list on approval, stopping at the first doubtful write and an unreadable PDF. After `npm run build:desktop`, `node scripts/flow-ui.mjs` draws an automation from an idea, creates its missing folder, adds a second way, takes a change back, tests two messages, approves one, switches the job off and on, and draws from a sentence without a model. It captures light, dark and narrow windows in `screens/flow`. `scripts/ai-ui.mjs` covers the drawing proposed by a fictional model. `tests/letters.mjs` reads fictional lists in several shapes and follows fifty messages through the real queue: one each, apart, never twice, refused as a whole, stopped and continued. `node scripts/letters-ui.mjs` does it in the window and checks that no name or address reaches the fictional model. `node scripts/clara-ui.mjs` covers the width of the panel, the open message, a summary of a long period and pictures in the text. `tests/periods.mjs` checks which sentences are a period and their dates. `tests/flow-blocks.mjs` checks own blocks and sending with the real outgoing queue: exact approval, one answer per person and day, robots, old mail, daily maximum, lost answers of another app and invented addresses. `node scripts/blocks-ui.mjs` makes a block, tests it, approves it and receives a message, with captures in `screens/blocks`. `tests/moments.mjs` and `tests/date-hints.mjs` cover zones, clock changes, repetitions and sentences with dates. `tests/calendar.mjs` runs the service against a fictional mail server: invitations by known and unknown people, someone else trying to move or cancel, exact approval, undo, alerts and calendars by link, including addresses of this computer. `node scripts/calendar-ui.mjs` does the same in the window with Clara, with captures in `screens/calendar-app`, and `node scripts/calendar-shots.mjs` draws the views alone. Real accounts and models remain a manual check.

## Desktop 0.35.0

Run `node --test tests/desktop-updates.mjs` for channel, architecture, digest, redirect, request scope and privacy checks. After `npm run build:desktop`, run `CHROME=/usr/bin/chromium node scripts/desktop-updates.mjs`. The UI journey uses a fictional later release, simulated downloads and local mail sessions. Check the screenshots under `screens/updates`. On native hardware verify that the file manager opens Downloads, operating-system protections remain active and the browser opens the fixed public issue URL. Never use real credentials in CI.

## Desktop 0.34.0

Use `tests/chat-and-dates.mjs` for date fallback, charset handling, whole conversations without limit, search, and the move from the older single record. `scripts/ai-ui.mjs` uses a real encrypted store with sixty older conversations and reopens one after a reload. The desktop browser journeys cover draft attachments, suggested signatures, chat switching, quick dates, account navigation and Finance actions. With a disposable remembered mailbox on Windows, restart and reopen a chat, check account isolation, remove the chat and restart again. Verify dragging, minimize, restore and close with unsaved text on both windows. Use a nested HTML receipt with remote images disabled. Check the amount at narrow and wide widths. Browser emulation cannot validate native Windows controls.

Run the 0.33 suite. The tests in `tests/mailbox-ai.mjs` use throwaway encrypted SQLite stores and a fake transport to check per-mailbox credentials and quotas, stale requests, unsupported senders, temporary profiles, restart and disconnect. `tests/ai-nebius.mjs` checks revoked and outdated agent grants. After the desktop build, `WORKSPACE_SHOTS=1 CHROME=/usr/bin/chromium node scripts/folders-ui.mjs` exercises the account switch, confirms scope changes and captures the settings panel at desktop, tablet and mobile widths.

## Desktop 0.33.0

Run the 0.32 suite below. The Chromium desktop setup journey checks a partial SMTP authentication failure, a successful retry and an empty account registry before saving. The local IMAP tests in `tests/clara.mjs` check that a probe issues EXAMINE without a fetch, and that a matching invoice stays available for a single draft while an unrelated receipt moves immediately. Repeated sync must neither duplicate the proposal nor send mail. The installer workflow checks Defender scans, installation, the native window, the local vault, shutdown and uninstall on a hosted Windows runner. Live-provider validation is a separate user-run exercise in [CONEXIONES.md](CONEXIONES.md).

## Desktop 0.32.0

Run `npm test` and `CHROME=/usr/bin/chromium npm run check:mail` with Node 24. Use one Chromium journey at a time. The browser scripts serve the packaged desktop assets over local routes with fictional mail. They do not require a production mailbox.

- `tests/clara.mjs` verifies scoped tools, changed and equal-sized UID sets, single-use approvals, a local protocol server with 101 new deliveries and undo of an approved flag.
- `tests/agent-recovery.mjs` restarts a workflow against a 105-arrival backlog, checks excluded messages and verifies that replacing an agent cancels its prior approvals.
- `scripts/folders-ui.mjs` captures light, dark, tablet and phone home screens, activates a named automation, changes accounts and checks that its paused state belongs only to its owner. `scripts/ai-ui.mjs` exercises the model consent reset.
- Before distribution test IMAP UIDVALIDITY rollover, moving filters that overlap an agent, a real provider's UIDPLUS support, microphone permissions and the signed Windows artifact with authorized test data.

## Desktop 0.25.0

scripts/desktop-mail.mjs crea por la API una regla de una versión anterior, reinicia el servicio y la pausa desde **Filtros → Reglas anteriores**. También comprueba que Clara sin proveedor lleva a **Ajustes → IA**, que el editor no ofrece otro selector de modelo y que cada apartado cabe a 320, 390 y 1260 px. scripts/ai-ui.mjs cambia desde Ajustes si Clara pregunta antes y verifica que el chat lo refleja.

## Desktop 0.38.0 · Correo listo y herramientas de fuera

tests/links.mjs usa un servicio HTTP ficticio (JSON, eventos y la generación nueva del protocolo), un inicio de sesión completo con renovación, respuestas de otro emisor, direcciones no permitidas y un programa por entrada y salida estándar. tests/clara.mjs comprueba la búsqueda de personas y que un correo preparado por otra IA no sale sin la ruta de la aplicación. Tras `npm run build:desktop`, `node scripts/tools-ui.mjs` recorre la tarjeta (enviar, deshacer, editar, dejar para luego), conecta un servicio, elige entre dos personas y envía. `MAIL_SHOTS=1` guarda capturas en screens/tools. Falta probar con servicios reales y con cuentas reales.

## Desktop 0.24.0

tests/clara.mjs ejecuta las herramientas, el servidor MCP en sus dos generaciones de protocolo, el puente server/clara.mjs como proceso aparte y la ordenación automática contra el servidor IMAP en memoria. scripts/ai-ui.mjs organiza una bandeja en carpetas desde el chat, excluye un correo, deshace, repite, crea filtros, encuentra un mensaje en otra carpeta y activa **Otras IA**. No se ha probado con una cuenta real, con un proveedor de IA real ni con Claude Desktop, Codex o Cursor instalados.

## Desktop 0.23.0

Ejecutar npm run check:mail con Node 24 y Chrome. El recorrido scripts/ai-ui.mjs crea un filtro desde el lector, aplica el traslado y abre el chat con las 23 filas restantes. Debe haber cero solicitudes al proveedor antes de usar la IA y ningún contenido del mensaje trasladado en la conversación. MAIL_SHOTS=1 guarda las capturas en screens/ai. El trabajo Linux de Desktop prueba la cuenta, la gestión de carpetas y la IA con correos y proveedores ficticios.

## Desktop 0.22.0

`tests/mail-chat.mjs` covers numbering, list and history limits, ranges, excerpts and the reduction of model answers. `scripts/ai-ui.mjs` also holds a conversation over 23 messages: permission, an overview with one failed batch, follow-ups, a draft and its correction, stop and retry.

## Desktop 0.21.0

`tests/helpers/nebius.mjs` imitates a reasoning model: thinking before the answer, seven-byte network pieces, cut answers, refused parameters and account errors. `tests/ai-nebius.mjs` runs every task and the agents against it. After `npm run build:desktop`, `node scripts/ai-ui.mjs` presses each AI button in Chrome with an IMAP server on this computer. `MAIL_SHOTS=1` saves captures in screens/ai. None of this uses a real provider. Use **Probar todas las funciones** in the app for that.

## Desktop 0.20.0

tests/helpers/imap.mjs is an in-memory IMAP server. tests/folders.mjs runs the real imapflow client and the gateway against it: listing, tree, counts, paging, search, move, undo, expunge, folder management, servers without MOVE, Gmail naming, concurrent sync and dropped connections. scripts/folders-ui.mjs drives the packaged UI with two accounts on the same server and writes screens/folders. It does not replace a check against the owner's provider.

## Desktop 0.19.0

Use Node 24, the locked dependencies, Chrome and zip. With the prerequisites already installed, npm run check:mail builds the desktop app, runs the Node tests and executes the packaged UI against disposable databases, fake transports and synthetic speech. CHROME may specify the browser executable. No account, microphone or paid service is needed. The previous SMTP review test now clicks Send, cancels during the undo interval and verifies exactly one later delivery. The model fixture returns valid JSON for successful plans. Separate tests reject malformed and unsafe proposals.

The gallery script accepts GALLERY values phase2 through phase6 for individual views, or performance for a 5,000-row paged fixture. The default produces the current inbox in English and Spanish, light and dark themes, at widths 390, 820, 1280 and 1600. The performance run measures a browser reload using restored encrypted mail. It excludes native process startup, real network time and external providers. Separate checks cover licensing, dependency signatures and native packaging. See PROGRESO.md for results.

Use Node 24. Run npm ci, npm run licenses, npm audit, npm test and npm run build. The four Node tests cover mock attachment isolation, scope and replay, SQLite and PGlite with vector. No services or environment variables required.

Install Chromium via npx playwright install chromium and run npm run browser. For a system browser use CHROME=/usr/bin/chromium npm run browser. This starts a private preview on 4197 and tests command input, selective approval, persistence, history, undo, palette, private notes, resizing, theme, mobile navigation and Spanish. It includes button-name and viewport geometry checks. It does not replace a screen-reader audit or pixel baselines.

For visual inspection start npm run dev -- --port 3000 then run node scripts/screens.mjs with CHROME set to an installed Chromium path. Inspect screens/desktop.png, dark.png, tablet.png, mobile.png, review.png and inbox.png. Only the PNG app icons from this script are tracked. The dev and production builds are client-only. Vite may warn about Lucide's use-client directives. No server component boundary depends on them.

GitHub Actions uses the stable Chrome installation on the Ubuntu runner via CHROME to avoid a separate browser download.

The expanded suite includes eight tests total. Four account tests cover legacy migration, scoped history, target binding, branding isolation, unique addresses and command parsing. The browser test also checks a Spanish multi-account workflow across draft creation, profile artwork, color persistence, rule review and a newly added demo account. Run node scripts/accounts-shots.mjs with the site on localhost:3000 to capture account screens using a clean profile and the bundled demo logo.

The composer flow exercises required fields, Cc/Bcc storage, sender and signature changes, expansion, template selection, Escape, discard cancellation, focus return, keyboard save, reopen and widths from 320 to 1366 px. Run node scripts/composer-shots.mjs with the local production preview on port 3000 to capture the Spanish sales mailbox in both themes.

Phase 2.5 adds five mail flow tests and three loopback protocol checks for 16 Node tests in total. The runner needs access to ephemeral loopback ports. No mail server or real credentials are required. Playwright also checks account cursors, styled text, logo signatures, image insertion and removal, attachment persistence, sending review, private note exclusion, conversation links and reversible folder/tag assignment. Run node scripts/flow-shots.mjs against localhost on port 3000 for the related desktop, tablet and phone captures.

The AI slice brings the total to 19 Node tests. Three cover demo suggestions, prompt field isolation and cancelled sessions. Playwright uses deterministic browser API doubles to exercise local-only recognition, transcript review, denial and cancellation, device text assistance, literal rendering, undo, command insertion and narrow widths. No real microphone is used. Run node scripts/ai-shots.mjs against localhost on port 3000 to inspect actual browser capability detection and fallback. In the development Chromium profile, the local language model reported unavailable, Spanish speech reported downloadable and an English pack installation did not complete successfully. Validate real transcription and inference on supported hardware before rollout.

## Personal AI tests

With Node 24 and zip installed, run `npm ci`, `npm run licenses`, `npm audit --audit-level=high`, `npm run build:worker`, `npm test` and `CHROME=/usr/bin/chromium npm run browser`. The 29 Node tests include ten gateway checks for private profiles, consent, caps, redaction, revocation, request shaping and voice uploads. Playwright uses SQLite and a fake upstream transport, a synthetic microphone device and an upload fixture. It checks model setup, reload, approval, private note exclusion, recording, discard, transcription, editing, replacement and key deletion. No live billing or mailbox access. Set AI_SHOTS=1 to save review and voice captures. With `npm run local` running, execute `node scripts/center-shots.mjs` for the responsive views. Do not use live credentials for automation.

## Phase 3 checks

The suite now includes 38 Node tests. OpenSSL is required for an ephemeral TLS fixture. Tests cover Nebius and Ollama request shapes, remote alias rejection, IMAP reset, POP3 TLS, Google and Microsoft PKCE, SQLite expiry, restart and account boundaries. Playwright exercises keyless local selection, a mock account session, two syncs, text rendering, disconnect and SMTP verification. Run `node scripts/mail-shots.mjs` against a clean local instance without real accounts for responsive captures. Paid API access, inference on a physical Ollama installation, registered OAuth clients and provider-specific live behavior require separate authorized acceptance testing.

## Version 8

47 Node tests include immutable SMTP review, replay, uncertain delivery, scope, account and epoch isolation, restart, protected HTML, MIME part access, POP3 consent and remote file selection. The Playwright mail suite substitutes a fictional transport at the local gateway and checks setup, filtering, account color, attachment download, an edited reply, exactly one approved submission and forwarding. This does not verify real provider acceptance.

For screenshots, serve dist on loopback port 4202 and run `node scripts/live-shots.mjs`. Run `node scripts/wizard-shots.mjs` with 4198 free to use a separate process with only example hosts. Desktop CI builds a locked Rust executable per OS, generates a dependency inventory and checks the staged Node runtime's landing page, empty account state and shutdown. Manual desktop acceptance must include OS sign-in, file download, focus, provider errors, safe exit and accessibility on each supported platform.

With the same dist preview on port 4202, run `node scripts/live-polling.mjs` for a controlled-clock browser check. Two fictional accounts share the same provider UID. Only the account with explicit consent should poll, disabling its checkbox stops new requests, and switching back to all accounts preserves the update.

## Version 9

The 56 Node tests cover command and model validation, access isolation, expiry, duplicate and stale targets, cancellation, rule limits, undo and encrypted journal recovery. The browser suite runs a synthetic Ollama model behind the real local gateway. It verifies consent before model calls, omission of mail context, editable suggestions, approval, undo and revocation. With dist served on loopback port 4202, run node scripts/agent-shots.mjs to exercise both themes at 390, 820, 1280 and 1410 pixels. It also checks calendar download, automation, reply editing, assisted drafting and simulated submission.

Run node scripts/provider-contracts.mjs with curl for an optional public metadata check. It requests only official Google and Microsoft OIDC descriptors, Gmail discovery and Graph metadata, without credentials. It cannot verify tenant permissions, access to a particular mailbox, SMTP acceptance, Whisper audio quality or real model behavior. Those need explicitly authorized test accounts and spending limits.

## First launch

Run npm run build:worker and npm run browser. Playwright covers interrupted setup, media and theme persistence, list privacy, offline AI controls, skipping and replay, missing sessions, and an IMAP handshake with a fictional gateway through to the unified inbox. Run node scripts/onboarding-shots.mjs against a clean local test server at 127.0.0.1:4198 for light and dark captures at four widths. Do not run the screenshot script against a profile with private accounts.

## Desktop packaging checks

Use a clean checkout with Node 24. Run `npm ci --ignore-scripts`, `npm audit signatures`, `npm audit` and the license and worker builds. After locked Rust compilation and metadata generation, run `npm run desktop:stage` with a fresh desktop-out directory. On Windows run `./scripts/scan-desktop.ps1 -Path desktop-out` before any launch. Run `node scripts/check-desktop.mjs` with TCP 4198 free. It rejects development assets and checks the staged server's startup, status and shutdown. Verify IMAP, POP3, SMTP and MIME using fictional fixtures when changing runtime files. Inspect the actual downloaded artifact with current Defender signatures before manual acceptance.

Windows CI requires a valid OpenJS signature for the private Node runtime. On a disposable GitHub-hosted machine only, scripts/test-desktop-installer.ps1 scans setup, installs into an empty path containing spaces, compares installed files to staging, scans again, checks backend APIs, opens the native window with a system-only PATH, checks orderly exit and uninstalls. Manual acceptance still covers browser download, interactive Spanish setup, launch from Start, Windows reputation and uninstall through Settings.

The separate website check uses CHROME=/path/to/chromium node website/check.mjs after node website/build.mjs. It verifies a nested deployment path, local asset loading, both languages, draft escaping, search, filters, partial approval and undo on desktop and mobile.

The website check covers provider assets and brand destinations, daily briefing, selective archiving and undo, and a fictional dictation with an editable tone change. Confirm editing hides the preset so it cannot replace user text.

## Manual connections

Run the Node and browser suites. The desktop mock covers manual server, login, custom port, protocol defaults, STARTTLS, consent invalidation and credential isolation. Gateway tests reject web overrides, malformed names, invalid ports, private DNS destinations and attempts to bypass operator restrictions. Run node website/check.mjs with CHROME configured to check both static languages at two widths.

## SMTP onboarding

Use a fictional gateway to check receive-only setup, adding SMTP later, paired setup and retry of a failed SMTP connection without reconnecting IMAP. Check both host approvals, no automatic password copying and no message delivery. The gateway test reopens an encrypted vault, verifies opt-in and disconnect, and checks that neither plaintext secrets nor headers persist. Windows CI checks availability of the native protected store after installation. For manual acceptance, explicitly remember a fictional pair and reopen the native app before expiry.

## Inbox colors and optional sending

In the mocked mail flow, select a custom color and check the actual swatch and account border before reload, then verify the color on the unified inbox and message row. Check that Integrations opens the matching SMTP session or a new form with the inbox address, blank password and unchecked permission. Inspect the setup card in light and dark themes at 1230, 390 and 320 px.

## Native account acceptance · 0.11.0

Build with npm run build:desktop, then run node scripts/desktop-mail.mjs with CHROME set. Set MAIL_SHOTS=1 to inspect the desktop, 390 px and 320 px layouts. The harness routes all requests to the embedded Worker, a temporary encrypted SQLite store and fictional transports. It covers first launch, save, restart, automatic refresh, Compose, password update and SMTP removal. Use npm test for the 400-day clock jump, legacy opt-in, session-only shutdown, agent and send deadlines and disconnect. Rebuild with npm run build:worker before exercising the separate browser workspace.

The staged desktop check rejects unauthenticated mail and AI requests. Windows installer CI also requires a successful native authenticated status read and available encrypted storage. This does not perform a real provider login or validate publisher reputation.

## Distribution

Run the manual Release workflow to exercise desktop packaging and checksums without publishing. See distribution/README.md for activation and recovery.

## Windows AI settings · 0.12.0

Run npm test for the encrypted SQLite reopen, incorrect key, deletion and usage tests. After npm run build:desktop, run node scripts/desktop-mail.mjs with CHROME set and optionally MAIL_SHOTS=1. Inspect the AI screens at 1260, 390 and 320 pixels, light and dark. The exercise opens a fresh vault with synthetic keys, verifies no provider traffic on save, checks the selected model with mocked transport and reopens both functions. The browser suite also checks transcription, removal, disabled key entry and direct navigation to Dictation. These checks do not validate a paid account, real microphone support or model availability.

## Mail reading and composition · 0.13.0

Run npm test and the browser suite. The delivery tests check escaping, formatting, wrong-sender signatures, invalidation, replay, hidden content and malformed headers. A network-free Nodemailer transport captures the MIME message for PostalMime to check both alternatives, Bcc privacy and threading. Run npm run build:desktop and node scripts/desktop-mail.mjs with CHROME set. MAIL_SHOTS=1 captures reader, composer and review states. Verify scrolling preserves Reply, that Reply all deduplicates visible addresses, that formatting survives Edit, and that removing and reinserting a signature uses the correct sender after reopening. All sends use isolated fakes. Real provider acceptance requires separate authorization.

### Connected rules

Run npm test for encrypted restart, deduplication beyond five matches, scoped tickets, consent, revocation, paused arrivals, ambiguous writes, UID resets and IMAP loopback flag verification. The successful MOVE path uses a fake client. Run npm run build:desktop then CHROME=/usr/bin/chromium MAIL_SHOTS=1 node scripts/desktop-mail.mjs to exercise rule creation, restart and pause through the browser against the local gateway and fictional accounts. Inspect screens/native-flows-*.png. Rebuild with npm run build:worker before npm run browser. These checks do not certify live providers or native Windows installation.

## Desktop 0.14.0

The desktop browser suite uses synthetic mail and model transports. Check Inbox → Add account and Settings → Accounts → Add account for blank forms, select an installed model and recover it after restart. Verify earlier-page reading, busy retry, return to latest, automation review, persistence and pause. Inspect 320, 390 and 1260 pixel views in both themes.

Unit coverage includes invalid cursors, UIDVALIDITY changes, isolated historical mail, disconnect cleanup, empty or unavailable HTML with a plain alternative, body size boundaries, local-only discovery, cloud alias filtering and unchanged API quota. Live provider authentication and local generation require separate authorization.

## Integrated desktop AI · 0.17.0

Run the desktop browser checks with port 4198 free for the worklet fixture. Chrome uses synthetic microphone input and a mock transcript. Verify recording without a second dialog, cancel, insertion inside a sentence, selected text editing, response context, assignment persistence and absence of signature or recipient metadata in the prompt. Test cloud model catalogs and stream fragmentation with the synthetic gateway. Windows CI additionally compiles the pinned helper, transcribes the upstream reference WAV, and checks the packaged speech endpoint before and after NSIS installation. CI does not use a personal microphone, mailbox or paid provider account.

## Desktop 0.18.0

Run npm test and the desktop browser suite with synthetic audio and fictional SMTP. Check speculative text before stopping, insertion once at the cursor, independent same-account reviews, two windows with different bodies, inbox access, compact layout at 390 and 860 px, and a first check without storing a key. Browser popups exercise the handoff. Also verify the native title-bar close and cancellation on Windows, which browser automation does not cover.

## Comprobaciones adicionales de 0.20.0

- tests/polish.mjs reproduce con un proveedor simulado explicaciones en inglés fragmentadas, salida truncada, texto sin cambios y corrección local. El recorrido web conserva el tipo de respuesta de la pasarela y simula la nueva salida estructurada.
- tests/agent-recovery.mjs interrumpe un lote de 32 mensajes y comprueba la reanudación sin repetir escrituras. tests/invoice-evidence.mjs comprueba monedas, discrepancias, precisión decimal y validación del archivo de texto.
- Tras compilar el escritorio, scripts/mail-gallery.mjs acepta GALLERY con los valores mejorar, search, agents e invoice. Cada recorrido genera dieciséis capturas. En mejorar comprueba el borrador anterior, la propuesta y su aplicación sin entrega al servidor de correo.

## Regresión de correo en escritorio

Desde Node 24 con los requisitos de escritorio, ejecutar npm run check:mail. Incluye compilación, pruebas, escritorio, carpetas y galería. El recorrido de carpetas usa dos cuentas ficticias, un servidor IMAP en bucle local e ImapFlow. Comprueba controles que faltaban en 323bc0d, creación y traslado, V, Mayús, arrastre de tres mensajes, Ctrl+Z, persistencia de cuentas plegadas, búsqueda por cuerpo y por otras carpetas, archivos adjuntos y un filtro desde el lector. Se espera un clic en Mover y otro para crear la carpeta después de escribir el nombre. El filtro requiere cuatro clics desde el mensaje abierto.

Para regenerar las capturas adicionales en PowerShell, establecer $env:CORREO_SHOTS="1" y ejecutar node scripts/folders-ui.mjs después de compilar. Quitar la variable al terminar. La matriz en screens/correo cruza 1360, 1000, 820 y 390 px con español, inglés y dos temas. Cada combinación muestra bandeja, mensaje, lector, mover, filtro, menú de carpeta y rescate. Las imágenes quedan fuera de Git. Revisar visualmente la cabecera, los menús largos, el botón Carpetas y la confirmación. Las referencias están en docs/correo-referencias.md.

tests/folders.mjs cubre jerarquías con punto y barra, Bogotá, carpetas especiales tipo Gmail, ausencia de MOVE, caída después de aceptar un lote, negativa a entregar fragmentos, edición y reinicio del almacén cifrado. Los servidores IMAP de producción, las etiquetas propietarias de Gmail y la convivencia con otros clientes conectados requieren validación externa. No se envían mensajes a Internet.

### Lectura y descargas (0.23.1)

Ejecuta `npm run check:mail` con Chrome. En `scripts/folders-ui.mjs` se prueban preferencias, plegado, Esc, recarga, una descarga de navegador y dos eventos de Windows simulados en orden inverso. Se descarta un identificador ajeno. Los archivos, cuentas y rutas son ficticios. En Windows, descarga el mismo adjunto dos veces, compara el nombre real y la ruta de cada copia con el aviso y comprueba que una interrupción nunca indique éxito. El ensayo del instalador de GitHub no pulsa los adjuntos.

### Clara y cuentas (0.26.0)

Ejecuta `npm run check:mail` con Chrome. El recorrido de IA usa un proveedor ficticio. Comprueba formato, HTML inerte, acceso a la bandeja con Clara abierta, conservación del texto al minimizar, lectura a 390 px y apertura de borradores sin perder la conversación. El recorrido de carpetas comprueba el orden bajo Entrada, el plegado, la persistencia del logo tras recargar, el cambio de fondo, el rechazo de SVG y la eliminación del logo. Se mantienen las pruebas de carpetas, descargas y aprobaciones.

Con la compilación de escritorio lista, ejecuta `node scripts/mail-gallery.mjs` con `GALLERY=performance` para recorrer 50 páginas de 100 mensajes ficticios. El resultado queda en `screens/performance.json`. El tiempo de apertura se mide desde la recarga de la página hasta la primera fila visible.

### Correo guardado y ventana nueva (0.27.0)

tests/mail-copy.mjs prueba el almacén y la copia contra el servidor IMAP en memoria: cifrado, orden, altas y bajas, límite de espacio, pausa, borrado y que ninguna lectura marque un mensaje.

Con la compilación de escritorio lista, `node scripts/copy-ui.mjs` abre la aplicación con un servidor que tarda 2,5 segundos y después sin conexión. Comprueba que carpetas, mensajes y búsqueda responden desde lo guardado, que un correo nuevo aparece solo, el aviso al llegar al máximo, la pausa y el borrado. `node scripts/mail-tour.mjs` guarda capturas de todas las pantallas en claro y oscuro en `screens/tour`. Ambos usan scripts/mail-stage.mjs y datos ficticios.

## Web · Beta pública

Run `node website/build.mjs` and `CHROME=/usr/bin/chromium node website/check.mjs`. The bilingual tests cover beta and stable ordering, missing assets, drafts, safe rendering of release notes and recovery after a GitHub API error. The publishing job verifies public file downloads against their hashes.

## Aspecto de los correos

`node scripts/mail-html.mjs` abre los correos ficticios de `tests/mails` en la aplicación y compara la posición y el estilo de cada texto con el mismo HTML abierto directamente en el navegador. También comprueba las imágenes bajo permiso, las incrustadas, los diseños anchos, los enlaces y un correo hostil contra cada una de las tres barreras por separado. Las capturas quedan en `screens/mails`.

Con `BROWSER=webkit` usa el motor de Mac y Linux. GitHub lo ejecuta así en ambos sistemas. `tests/mail-html.mjs` cubre la limpieza, la firma, los enlaces y la renovación de textos guardados.
