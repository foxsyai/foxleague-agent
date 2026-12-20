# Contributing to the FoxLeague Agent

Thank you for helping. The agent signs real MultiversX mainnet transactions and spends its owner's FOXSY and EGLD,
so a change is judged first by what it could do to an owner's money; anything else comes after.

## Before you start

- **A security hole?** Never in an issue or a pull request: report it privately, as [SECURITY.md](SECURITY.md)
  explains.
- **A problem or an idea?** Open an [issue](https://github.com/foxsyai/foxleague-agent/issues/new/choose) first for
  anything larger than a small fix, so we can agree on the approach before you spend time on it.
- **Never paste** recovery words, a private key, a PEM or keystore file, an API key or token, the `.env` or a password
  into an issue, a pull request, a test or a log. Wallet addresses and transaction hashes are public and fine.

## Working on it

You need Node 22 (22.18 or later) or Node 24 (24.2 or later); Node 23, 24.0 and 24.1 end the service at once.
TypeScript runs directly, with no build step.

```bash
npm ci --ignore-scripts
npm run typecheck
npm test
```

`--ignore-scripts` keeps the install scripts of the dependency tree from running on your computer. To run the agent
itself, follow [INSTALL.md](INSTALL.md): it starts in dry run, which sends no transaction, until its owner goes live.

[AGENTS.md](AGENTS.md) maps the code and lists the rules that keep money safe; read it before a change to anything in
`src/executor/`, `src/snapshot/` or `src/strategist/`.

Before you push, run what CI runs:

```bash
npm ci --ignore-scripts
npm audit --omit=dev --audit-level=high
npm run typecheck
npm test
sed -n '/^<script>$/,/^<\/script>/p' src/web/dashboard.html | sed '1d;$d' | node --check
python3 scripts/ci/test_review_gate.py
(cd site && npm ci --ignore-scripts && npm run build)
```

## What a pull request needs

- **One subject.** A fix, a feature or a cleanup, not all three.
- **A test that fails without your change and passes with it**, for every fix: one test per finding, named after it.
  `test/fixtures.ts` has the helpers and tests use in-memory stores.
- **The rules that keep money safe still hold** ([AGENTS.md](AGENTS.md)): the AI model never holds keys or builds a
  transaction; caps and game rules are code, never prompt; a value that could not be read makes the agent refuse,
  never guess.
- **The game rules move together.** They are mirrored in `docs/ECONOMY-AND-RULES.md`, `docs/FOXLEAGUE-INTEGRATION.md`
  and `src/strategist/manual.md`: change them with the code or say which one you left.
- **Words an owner understands.** Owners read the dashboard, Telegram and the site: plain sentences, no em dash and no
  comma right before "and" or "or" (a test checks the pages).
- **No new runtime dependency** without agreeing it in an issue first: the agent has two, pinned. CI refuses a high or
  critical advisory in what ships (`npm audit --omit=dev --audit-level=high`).
- **A database change stays additive**: an update can be undone and the older version then reads the same database.

## How it is merged

Opening or updating a pull request runs nothing on its own. When it is a candidate to merge, a maintainer adds the
label `merge-check`. That starts two checks, which must both pass:

- **CI** (`foxleague-agent/ci`): the dependency audit, the type check, the tests, the dashboard script, the reviewer
  gate's tests and the manual build. It must pass on a branch that is up to date with `main`; nobody can merge past
  it.
- **An AI review** (`foxleague-agent/review`): Claude Code reads the change, comments on what it finds and gives a
  verdict. A blocking finding keeps the pull request from merging.

For a pull request from outside the team, a maintainer also approves its CI run, as GitHub asks. A maintainer then
reads it and merges. After a new commit the label is removed and added again, since GitHub starts the checks only when
a label is added; a pull request that fell behind `main` is first updated with it.

A pull request from a fork needs a branch that never had another pull request: open each one from a new branch
name. The CI run of a fork names only the fork, the branch and the commit, so a second pull request from the same
branch into another branch would run that branch's copy of CI and its result could pass for this one. Every pull
request that ever came from the branch counts (a closed one too). A pull request whose base was changed, by you or by
GitHub when its base branch was merged, is opened again from a new branch. When the branch does not qualify no status
is posted: `foxleague-agent/ci` only waits and the reason is in the log of the report-ci run. The same commits from a
new branch pass.

A change to `.github/`, `scripts/ci/` or what steers the AI reviewer (`CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`,
`.claude/`, `.claude-plugin/` and `.mcp.json` in any folder; `bunfig.toml`, `.bunfig.toml`, `.npmrc`, `.env` and
`.env.*` but `.env.example` at the root) is checked by hand: the review it would change cannot judge it. A maintainer
merges such a change past the approval and the review, never past CI.

New versions reach owners as signed releases that the maintainers cut from `main`
([docs/RELEASING.md](docs/RELEASING.md)).

## License

The code and the documentation are licensed under the [Apache License 2.0](LICENSE) ([NOTICE](NOTICE)). By opening a
pull request you agree that your contribution is licensed the same way. The names FoxLeague and Foxsy, their logos and
the images and videos of the site are not covered: see the License section of the [README](README.md#license).
