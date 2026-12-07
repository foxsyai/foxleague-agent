<!-- Thank you. Read CONTRIBUTING.md first. Never paste recovery words, keys, PEM or keystore files, the .env or a password. A security hole goes to SECURITY.md, not here. -->

## What it changes

<!-- One subject. What an owner sees or what the agent does differently, in plain words. -->

## How it is proven

<!-- The test that fails without this change and passes with it (its name). Anything you checked by hand too, a dry run for example. -->

- [ ] `npm ci --ignore-scripts`, `npm audit --omit=dev --audit-level=high`, `npm run typecheck` and `npm test` pass
- [ ] The dashboard script parses (`node --check`, as in CONTRIBUTING.md) and `python3 scripts/ci/test_review_gate.py` passes
- [ ] The manual builds: `cd site && npm ci --ignore-scripts && npm run build`
- [ ] The game rules, `docs/` and the manual changed together (or the description says which one it left)
