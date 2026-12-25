# iClare Mail · Publication review

**Decision pending. Keep this repository private.** The proposed first publication is a reviewed source snapshot in a new public repository, with its own issue tracker and no inherited Actions artifacts, private discussions, author metadata or deployment configuration. Preserve attribution, obtain contributor agreement where necessary and keep one authoritative upstream for the released code. Keep this repository as a restricted archive after cutover. A snapshot still needs a content and rights review.

## Evidence for 7bb28a230a64d967138e46372aa5dae279e67682

| Review | Observed result |
| --- | --- |
| Repository | Private, Apache-2.0 detected, Issues enabled, Discussions disabled. GitHub reported main unprotected. |
| Local history | Full checkout including eight remote branches, four pull request heads and two available merge refs. 42 unique commits, 512 distinct Git blobs. Connectivity check passed. |
| Secrets | Gitleaks 8.30.1 with default rules and redaction found no matches across history, commit messages, extracted blob files, PR titles and bodies, issue comments, inline review comments or commit comments. The last two returned no content. |
| Metadata | Author and committer records include an organization email domain. Get consent before exposing personal identifiers. No real contact addresses identified by the limited scan of non-license text outside lockfiles and inventories. |
| Dependencies | npm audit returned zero advisories. The license check reproduced notices without changes. All 125 npm component identifiers matched the regenerated CycloneDX inventory. OSV-Scanner 2.8.1 returned no matches for 377 packages scanned in the Cargo lockfile against its downloaded crates.io database. |
| Application | 58 Node tests passed. Worker and client built successfully. Desktop version is 0.10.0 while package.json reports 0.1.0. Confirm separate versioning or align the release metadata before tagging. |
| Product boundary | The iClare 360 directory in src/Studio.tsx is a fictional contact list. No implementation of Health or 360 was identified in the reviewed source paths. The site contains product links, marks and a provisional Health graphic. |
| Distribution | 33 unexpired Actions artifacts at review time, including 31 desktop artifacts and two lockfile artifacts. Internal desktop packages lack release signatures. GitHub reported 75 workflow runs. |

This is a point-in-time check. Binary content, workflow logs, caches, artifact payloads, external services, inaccessible refs and private local work are outside the secret scan assurance. No credentials were tested. Dependency advisories do not establish security or a right to redistribute. Repeat the review on the final candidate.

## Source publication checklist

- [ ] Choose the public upstream and identify the maintainers. Review author consent, copyright provenance and notices. Preserve Apache-2.0, NOTICE and required third-party notices. Approve or replace company marks and assets, including the web fonts and third-party logos. No trademark license is implied.
- [ ] Keep iClare 360 and Health implementations, customer data, credentials, signing material and internal deployments outside the published tree. Keep integration contracts and synthetic fixtures. Review the hosted worker separately before including it.
- [ ] Review generated files, archives, image metadata and example exports manually. If converting this repository in place, also inspect past branches, tags, pull requests, Actions logs, caches, attachments and artifacts before any switch. Resolve findings privately. Rotate any exposed credentials before cleanup.
- [ ] Configure protected main, required checks and review, private vulnerability reporting, secret scanning and push protection where available. Check repository permissions and fork CI before accepting external contributions. Keep untrusted builds away from signing and deployment credentials.
- [ ] Re-run the checks in TESTING.md on the actual publishable tree. Test installation from a clean checkout and verify that a contributor can run with fictional data only. Review public URLs, access labels, reporting instructions and contact routes.
- [ ] Obtain explicit approval for the precise repository and commit before publishing. Verify anonymous access after publication. Enable Discussions only when moderation is staffed.

## Separate desktop release checklist

Desktop publication can follow source publication. Follow LICENSE_POLICY.md for MPL source distribution, Node notices and WebView2 terms. Inspect packaged files and verify the applicable native dependency licenses on each target. Sign Windows and macOS builds, notarize macOS and provide verifiable Linux signatures. Test clean installs, upgrades and removals. Publish versioned releases, checksums, system requirements and known limitations. Replace the website's temporary private Actions links only after anonymous download checks. Never tell users to bypass operating-system security checks.
