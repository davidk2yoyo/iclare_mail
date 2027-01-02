# License gate

Original code is Apache-2.0. Keep copyright and notices. MIT, ISC, BSD-2/3 and Apache-2.0 are preferred. Review every extension, bundled binary and nested notice before adoption. No GPL, AGPL, proprietary, source-available or unlicensed code without explicit approval and documented compatibility. Weak copyleft requires separate review.

Reviewed exceptions for this build are Inter under OFL-1.1, distributed unmodified with its notice, and Lightning CSS under MPL-2.0 as an unmodified Vite build dependency only. Do not distribute the build tool with the app or modify its covered files without renewed review. Lucide includes ISC and MIT notices. PGlite and its vector package are Apache-2.0 test dependencies only. PostgreSQL and pgvector upstream use PostgreSQL terms. Preserve embedded notices when redistributing tooling. No such tooling is in the browser deliverable.

Run npm run licenses after npm ci. This checks lockfile declarations and regenerates runtime notices from installed packages. Review diffs manually for mixed terms. Run npm run sbom after dependency changes. sbom.json is a lockfile CycloneDX inventory including optional platforms. Automated checks cannot establish all transitive provenance or trademark clearance.

Phase 2.5 uses ProseMirror modules and transitive runtime packages under MIT. Notices are regenerated from their installed license files. Loopback tests use ImapFlow and node-pop3 under MIT, Nodemailer under MIT-0 and the MIT option in @zone-eu/mailsplit (LICENSE.MIT). Reviewed the installed package texts. The gate accepts the latter two declarations only for the named packages. The Phase 3 local Node reader promotes these vetted packages and libmime (MIT) into runtime dependencies. Their transitive notices, including the chosen MIT terms for mailsplit, are in THIRD_PARTY_LICENSES.md. No socket client ships to the browser or hosted Worker.

Version 8 uses htmlparser2 (MIT) and PostalMime (MIT-0) on the local server. Reviewed the MIT-0 text and added the named package exception. The portable desktop build uses the Apache option for Tauri 2.13.1, tauri-build 2.8.1 and the transient CLI 2.13.1. Cargo.lock pins transitive versions. The desktop build inventories license expressions, retains notices and selects permissive alternatives for OR terms, including MIT for the LGPL alternative. Unicode-3.0, Zlib and Apache-2.0 with LLVM exception are accepted with their notices. Both terms of combined licenses apply. The table of Windows time zones in `server/mail/zones.mjs` is derived from Unicode CLDR under Unicode-3.0, with its notice in `licenses/unicode-3.0.txt`.

Separate MPL-2.0 review covers unchanged cssparser 0.38.0, cssparser-macros 0.7.1, dtoa-short 0.3.5, option-ext 0.2.0 and selectors 0.41.0. The package supplies their corresponding source in mpl-source under MPL-2.0. Recipients can obtain, use and redistribute those files under those terms. Packaging the files in a larger work does not relicense them. Re-review changes or upgrades. System webviews and Node are external prerequisites. These internal test archives require final redistribution and signing checks before a public release.

The internal Windows x64 installer redistributes the unmodified Node.js 24 executable from the build environment, with its full LICENSE and bundled third-party notices in runtime/NODE-LICENSE.txt and its version in runtime/node-version.txt. The installation does not add npm or change PATH. WebView2 uses the Tauri download bootstrapper if missing. Review changes to the Node license and WebView2 distribution terms before public distribution.

The website also redistributes the unchanged Latin italic WOFF2 of Instrument Serif from @fontsource/instrument-serif 5.3.1 under OFL-1.1. The license permits bundling with software with attribution. Keep its full notice in website/public/credits.txt. See website/sbom.json for the independent static distribution.

The website distributes selected Fluent Color and LobeHub icons under MIT and SVG Logos vectors under CC0-1.0. Reviewed upstream notices accompany the static build in website/public/credits.txt. Third-party marks retain their owners’ rights. No new JavaScript dependencies.

## Windows session storage

The launcher directly uses windows-sys 0.61.2, already in the locked Rust inventory, under its MIT option. The Foundation and Security Cryptography features expose the Windows system RNG and current-user DPAPI. No additional binary or JavaScript dependency is bundled.

On macOS the launcher calls the system Security framework. On Linux it links dynamically to the distribution's libsecret (LGPL-2.1-or-later), which is a declared package dependency and is not bundled. The macOS and Linux packages include the unmodified official Node.js 24 binary with its full license in runtime/NODE-LICENSE.txt and its version in runtime/node-version.txt. The Linux package keeps Node private to the app and uses the host’s shared libraries.

## Provider marks

The offline subset in public/providers uses Iconify SVG Logos 1.2.21 (CC0-1.0) for openai-icon, claude-icon, google-gemini-icon, openrouter-icon, ollama, google-gmail-2020 and microsoft-icon. Nebius comes from LobeHub Icons 1.107.0 (MIT). See licenses/providers.cdx.json for package integrity and licenses/provider-marks.txt for notices reproduced by scripts/licenses.mjs. Marks identify compatibility. All trademark rights remain with their owners.

## Windows dictation

Windows x64 builds link the MIT CPU library whisper.cpp 1.9.6 statically with examples, optional accelerators, OpenMP and llamafile disabled. The multilingual Whisper base weights are distributed under OpenAI's MIT terms in GGML format. The pinned archive and model hashes are in licenses/voice.cdx.json. Ship both MIT notices with the helper. The reference recording is used only in CI. No runtime download or hosted speech service is required.

Version 0.44.0 adds DOMPurify 3.5.3 under its Apache-2.0 option, and unmodified WOFF2 files of Roboto, Open Sans, Montserrat (Fontsource variable packages) and Lato (Fontsource) under OFL-1.1. Their notices are in public/licenses.txt.
