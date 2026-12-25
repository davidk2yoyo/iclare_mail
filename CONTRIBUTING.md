# Contributing to iClare Mail

Start with [setup](README.md#start) and [testing](TESTING.md). Use Node 24, npm and the zip CLI. Run `npm ci` and `npm run dev`. Choose the fictional mailbox. No real inbox or API key is needed.

- Use synthetic data in issues, tests and screenshots. For a potential security issue, follow [private reporting](SECURITY.md#private-reporting).
- Describe the user problem, affected platform, expected behavior and a minimal reproduction. Search existing issues before opening a new one.
- Work on a focused branch. Keep UI copy in English and Spanish. Test keyboard access, narrow layouts and both themes for visual changes.
- Keep mail, notes and credentials separate. Preserve consent and account isolation. Add regression tests for permission or provider changes.
- Run `npm run licenses`, `npm audit --audit-level=high`, `npm run build:worker` and `npm test`. Include the browser checks in TESTING.md for UI work. Explain any checks you could not run.
- Follow [license policy](LICENSE_POLICY.md). Include attribution and update inventories for dependency changes. Submit only work you have the right to contribute under Apache-2.0. Do not copy private ecosystem code or third-party assets without rights.
