# License gate

Original code is Apache-2.0. Keep copyright and notices. MIT, ISC, BSD-2/3 and Apache-2.0 are preferred. Review every extension, bundled binary and nested notice before adoption. No GPL, AGPL, proprietary, source-available or unlicensed code without explicit approval and documented compatibility. Weak copyleft requires separate review.

Reviewed exceptions for this build are Inter under OFL-1.1, distributed unmodified with its notice, and Lightning CSS under MPL-2.0 as an unmodified Vite build dependency only. Do not distribute the build tool with the app or modify its covered files without renewed review. Lucide includes ISC and MIT notices. PGlite and its vector package are Apache-2.0 test dependencies only. PostgreSQL and pgvector upstream use PostgreSQL terms. Preserve embedded notices when redistributing tooling. No such tooling is in the browser deliverable.

Run npm run licenses after npm ci. This checks lockfile declarations and regenerates runtime notices from installed packages. Review diffs manually for mixed terms. Run npm run sbom after dependency changes. sbom.json is a lockfile CycloneDX inventory including optional platforms. Automated checks cannot establish all transitive provenance or trademark clearance.
