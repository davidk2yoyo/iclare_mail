# License gate

Original code is Apache-2.0. Keep copyright and notices. MIT, ISC, BSD-2/3 and Apache-2.0 are preferred. Review every extension, bundled binary and nested notice before adoption. No GPL, AGPL, proprietary, source-available or unlicensed code without explicit approval and documented compatibility. Weak copyleft requires separate review.

Reviewed exceptions for this build are Inter under OFL-1.1, distributed unmodified with its notice, and Lightning CSS under MPL-2.0 as an unmodified Vite build dependency only. Do not distribute the build tool with the app or modify its covered files without renewed review. Lucide includes ISC and MIT notices. PGlite and its vector package are Apache-2.0 test dependencies only. PostgreSQL and pgvector upstream use PostgreSQL terms. Preserve embedded notices when redistributing tooling. No such tooling is in the browser deliverable.

Run npm run licenses after npm ci. This checks lockfile declarations and regenerates runtime notices from installed packages. Review diffs manually for mixed terms. Run npm run sbom after dependency changes. sbom.json is a lockfile CycloneDX inventory including optional platforms. Automated checks cannot establish all transitive provenance or trademark clearance.

Phase 2.5 uses ProseMirror modules and transitive runtime packages under MIT. Notices are regenerated from their installed license files. Loopback tests use ImapFlow and node-pop3 under MIT, Nodemailer under MIT-0 and the MIT option in @zone-eu/mailsplit (LICENSE.MIT). Reviewed the installed package texts. The gate accepts the latter two declarations only for the named development packages. No protocol client is shipped to the browser. Reassess before distributing a server.
