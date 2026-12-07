// The dependency gate (7 Dec 2026), as the sister project has it (its FIN-OPS-06 of 5 Dec 2026). Two runtime
// dependencies ship to every installed agent, yet nothing asked whether they hold a known high advisory: on 7 Dec
// 2026 follow-redirects 1.16.0 (through @multiversx/sdk-core and axios) held three, published in October.
//   AUDIT-1  CI runs `npm audit --omit=dev --audit-level=high` after the install, so a pull request with a high
//            advisory in what ships cannot merge (the CI ruleset of main has no bypass);
//   AUDIT-2  .github/workflows/audit.yml asks the same of main once a day and on demand, because an advisory
//            published between two pull requests turns the gate red without anyone noticing. It installs nothing
//            (npm audit reads the lockfile), holds no secret, runs the actions ci.yml names at the same commits and
//            only its report job writes, to issues;
//   AUDIT-3  a failed audit says so in an issue: GitHub mails a failed scheduled run only to whoever last changed the
//            cron line, so a red daily audit could reach no one. The job `report` opens one or comments on the one it
//            opened before that is still open; an issue reaches everyone who watches the repository.
// The workflows cannot run here: the tests read them as text and run the report step with bash, as GitHub runs a
// `run:` (bash -e -o pipefail), with a stand-in for gh that reaches no network. Every folder made here is removed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '')
const CI = read('.github/workflows/ci.yml')
const AUDIT = read('.github/workflows/audit.yml')
const COMMAND = 'npm audit --omit=dev --audit-level=high'

const indentOf = (l: string): number => l.search(/\S/)

/** The lines that are not comments. */
const code = (text: string): string[] => text.split('\n').filter(l => l.trim() && !/^\s*#/.test(l))

/** Each `uses:` of a workflow: the action and the commit it is pinned to. */
const uses = (text: string): string[] => code(text).flatMap(l => /^\s*-?\s*uses:\s*(\S+)/.exec(l)?.[1] ?? [])

/** The lines of a job of audit.yml, from its key up to the next job, the comment above it or a top-level key. */
function job(name: string): string[] {
  const lines = AUDIT.split('\n')
  const start = lines.indexOf(`  ${name}:`)
  assert.ok(start >= 0, `audit.yml has a job "${name}"`)
  const out = [lines[start]!]
  for (const l of lines.slice(start + 1)) {
    if (/^ {0,2}\S/.test(l)) break
    out.push(l)
  }
  return out
}

/** The block under the first line that matches `key`, without its indentation and its comment lines. */
function block(lines: string[], key: RegExp): string[] {
  const at = lines.findIndex(l => key.test(l))
  if (at < 0) return []
  const body: string[] = []
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && indentOf(l) <= indentOf(lines[at]!)) break
    body.push(l)
  }
  const indent = Math.min(...body.filter(l => l.trim()).map(indentOf))
  return body.map(l => l.slice(indent))
}

/** The entries of a job's `permissions:`, one `scope: access` each. */
const permissionsOf = (lines: string[]): string[] =>
  block(lines, /^ {4}permissions:\s*$/).map(l => l.trim()).filter(l => l && !l.startsWith('#'))

const STEP = 'Open an issue or comment on the open one'
const TITLE = 'The daily dependency audit fails'
const BOT = 'github-actions[bot]'
const REPO = 'example/repository'
const RUN = 'https://github.com/example/repository/actions/runs/42'

/** The step of the report job, up to the next step or the end of the job. */
function reportStep(): string[] {
  const lines = job('report')
  const at = lines.findIndex(l => l.trim() === `- name: ${STEP}`)
  assert.ok(at >= 0, `the report job has the step "${STEP}"`)
  const out = [lines[at]!]
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && indentOf(l) <= indentOf(lines[at]!)) break
    out.push(l)
  }
  return out
}

// A stand-in gh: it keeps the arguments of every call (one file per call, each argument ended by a NUL; jq 1.7 would
// read a -X after --args as its own option). It answers the issue list from issues.json through jq as `gh api --jq`
// does; a POST it answers with the link of what it made (or refuses when told to). nullglob: the first call
// finds an empty folder, whose glob would otherwise stay literal and count as one call.
const STAND_IN = `#!/usr/bin/env bash
shopt -s nullglob
calls=("$CALLS"/*)
printf '%s\\0' "$@" > "$CALLS/$(printf %03d \${#calls[@]})"
if [[ " $* " == *" -X POST "* ]]; then
  [[ -n "$REFUSE" ]] && { echo 'HTTP 403: Resource not accessible by integration' >&2; exit 1; }
  echo 'https://github.com/example/repository/issues/100'
  exit 0
fi
filter=
while (($#)); do
  [[ $1 == --jq ]] && filter=$2
  shift
done
jq -r "$filter" "$ISSUES"
`

// No git or gh setting of this machine reaches the step.
const CLEAN: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(GIT_|GH_|GITHUB_)/.test(k) && k !== 'BASH_ENV') CLEAN[k] = v

type Issue = { number: number, title: string, user: { login: string }, pull_request?: { url: string } }

/** Runs the report step against the stand-in with these open issues: its exit status, its output and every gh call. */
function report(issues: Issue[], extra: Record<string, string> = {}): { status: number | null, out: string, calls: string[][] } {
  const script = block(reportStep(), /^\s+run: \|\s*$/).join('\n')
  assert.ok(script.trim(), 'the step has a run script')
  assert.doesNotMatch(script, /\$\{\{/, 'the script holds no expression only GitHub can fill in')
  const dir = mkdtempSync(join(tmpdir(), 'fox-audit-'))
  try {
    mkdirSync(join(dir, 'bin'))
    mkdirSync(join(dir, 'calls'))
    writeFileSync(join(dir, 'bin', 'gh'), STAND_IN)
    chmodSync(join(dir, 'bin', 'gh'), 0o755)
    writeFileSync(join(dir, 'issues.json'), JSON.stringify(issues))
    const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd: dir, encoding: 'utf8',
      env: { ...CLEAN, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, CALLS: join(dir, 'calls'), ISSUES: join(dir, 'issues.json'),
        GH_TOKEN: 'the-run-token', GH_REPO: REPO, RUN_URL: RUN, ...extra },
    })
    const calls = readdirSync(join(dir, 'calls')).sort()
      .map(f => readFileSync(join(dir, 'calls', f), 'utf8').split('\0').slice(0, -1))
    return { status: r.status, out: `${r.stdout}${r.stderr}`, calls }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const posts = (calls: string[][]): string[][] => calls.filter(c => c.join(' ').includes('-X POST'))
const field = (call: string[], name: string): string | undefined => call.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1)
const target = (call: string[]): string | undefined => call.find(a => a.startsWith('repos/'))
const own = (number: number): Issue => ({ number, title: TITLE, user: { login: BOT } })

test('AUDIT-1 CI runs the dependency audit of what ships, after the install', () => {
  const lines = code(CI)
  const install = lines.findIndex(l => /^\s+run: npm ci --ignore-scripts\s*$/.test(l))
  const audit = lines.findIndex(l => l.trim() === `run: ${COMMAND}`)
  assert.ok(install >= 0, 'ci.yml installs with npm ci --ignore-scripts')
  assert.ok(audit >= 0, `ci.yml runs ${COMMAND}`)
  assert.ok(audit > install, 'the audit comes after the install, which checks that the lockfile matches package.json')
  assert.equal(lines.filter(l => l.includes('npm audit')).length, 1, 'one audit, at the level the gate names')
})

test('AUDIT-2 audit.yml asks the same of main every day and on demand: nothing installed, no secret, only the report job writes (to issues)', () => {
  assert.ok(AUDIT, '.github/workflows/audit.yml exists')
  const lines = code(AUDIT)
  const on = AUDIT.slice(AUDIT.indexOf('\non:'), AUDIT.indexOf('\npermissions:'))
  assert.match(on, /^ {2}schedule:\n {4}- cron: '\d{1,2} \d{1,2} \* \* \*'$/m, 'once a day')
  assert.match(on, /^ {2}workflow_dispatch:$/m, 'and on demand')
  assert.deepEqual(on.split('\n').filter(l => /^ {2}\w/.test(l)).map(l => l.trim()), ['schedule:', 'workflow_dispatch:'], 'no other event')
  assert.deepEqual(permissionsOf(job('audit')), ['contents: read'], 'the audit job only reads')
  assert.deepEqual(lines.filter(l => /:\s*write\b/.test(l)).map(l => l.trim()), ['issues: write'], 'the one write in the file')
  assert.deepEqual(permissionsOf(job('report')), ['issues: write'], 'and it is the report job\'s')
  assert.deepEqual(lines.filter(l => /secrets\./.test(l)), [], 'no secret')
  const reportLines = new Set(job('report'))
  assert.deepEqual(lines.filter(l => /github\.token|GITHUB_TOKEN/.test(l) && !reportLines.has(l)), [], 'the run\'s token only in the report job')
  assert.deepEqual(lines.filter(l => /npm (ci|install|i)\b|npx |node /.test(l)), [], 'nothing installed and nothing of the repository run')
  assert.deepEqual(lines.filter(l => l.includes('npm audit') && !reportLines.has(l)).map(l => l.trim()), [`- run: ${COMMAND}`], 'the command and level of ci.yml')
  assert.match(AUDIT, /persist-credentials: false/, 'the checkout keeps no token')
  const ciActions = new Set(uses(CI))
  assert.deepEqual(uses(AUDIT).filter(u => !ciActions.has(u)), [], 'the actions ci.yml names, at the same commits')
  assert.deepEqual(uses(AUDIT).map(u => u.split('@')[0]), ['actions/checkout', 'actions/setup-node'])
  const node = (text: string) => /node-version: '([\d.]+)'/.exec(text)?.[1]
  assert.equal(node(AUDIT), node(CI), 'the Node of ci.yml, so the same npm reads the lockfile')
})

test('AUDIT-3 the report job runs only when the audit failed, may only write issues and runs nothing of the repository', () => {
  assert.deepEqual(AUDIT.split('\n').filter(l => /^permissions:/.test(l)), ['permissions: {}'], 'no permission by default')
  assert.deepEqual(permissionsOf(job('audit')), ['contents: read'])
  const lines = job('report')
  for (const must of ['    needs: audit', '    if: failure()', '    timeout-minutes: 5']) assert.ok(lines.includes(must), `the report job has "${must.trim()}"`)
  assert.deepEqual(permissionsOf(lines), ['issues: write'], 'issues: write and nothing else')
  assert.deepEqual(code(lines.join('\n')).filter(l => /uses:/.test(l)), [], 'no action: nothing checked out, no code of anyone else')
  const env = Object.fromEntries(block(reportStep(), /^\s+env:\s*$/).filter(l => /^\w+:/.test(l))
    .map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]))
  assert.deepEqual(env, {
    GH_TOKEN: '${{ github.token }}',
    GH_REPO: '${{ github.repository }}',
    RUN_URL: '${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}',
  })
  assert.doesNotMatch(AUDIT, /secrets\./)
})

test('AUDIT-3 no open issue of its own: one new issue with the title, the run, the command and when to close it', () => {
  const r = report([])
  assert.equal(r.status, 0, r.out)
  const p = posts(r.calls)
  assert.equal(p.length, 1, 'one POST')
  assert.equal(target(p[0]!), `repos/${REPO}/issues`)
  assert.equal(field(p[0]!, 'title'), TITLE)
  const body = field(p[0]!, 'body') ?? ''
  assert.ok(body.includes(RUN), 'the link to the failed run')
  assert.ok(body.includes(COMMAND), 'the command that failed')
  assert.match(body, /[Cc]lose this issue once the audit passes again/)
})

test('AUDIT-3 its own open issue: one comment on it, no new issue', () => {
  const r = report([own(7)])
  assert.equal(r.status, 0, r.out)
  const p = posts(r.calls)
  assert.equal(p.length, 1, 'one POST')
  assert.equal(target(p[0]!), `repos/${REPO}/issues/7/comments`)
  assert.ok((field(p[0]!, 'body') ?? '').includes(RUN), 'the link to the failed run')
})

test('AUDIT-3 two open issues of its own: a comment on the first only', () => {
  const r = report([own(7), own(9)])
  assert.equal(r.status, 0, r.out)
  assert.deepEqual(posts(r.calls).map(target), [`repos/${REPO}/issues/7/comments`])
})

test('AUDIT-3 the same title from someone else or on a pull request: a new issue', () => {
  const r = report([
    { number: 3, title: TITLE, user: { login: 'someone' } },
    { number: 4, title: TITLE, user: { login: BOT }, pull_request: { url: `https://api.github.com/repos/${REPO}/pulls/4` } },
    { number: 5, title: `${TITLE} again`, user: { login: BOT } },
  ])
  assert.equal(r.status, 0, r.out)
  const p = posts(r.calls)
  assert.deepEqual(p.map(target), [`repos/${REPO}/issues`], 'a new issue, no comment')
  assert.equal(field(p[0]!, 'title'), TITLE)
})

test('AUDIT-3 the list asks for every page of the open issues', () => {
  const r = report([])
  const list = r.calls.filter(c => !c.includes('POST'))
  assert.equal(list.length, 1, 'one list call')
  assert.ok(list[0]!.includes('--paginate'), 'every page')
  const url = target(list[0]!) ?? ''
  assert.ok(url.startsWith(`repos/${REPO}/issues?`), url)
  assert.match(url, /[?&]state=open(&|$)/)
})

test('AUDIT-3 a refused POST fails the step', () => {
  for (const issues of [[], [own(7)]]) {
    const r = report(issues, { REFUSE: '1' })
    assert.notEqual(r.status, 0, `refused with ${issues.length} open: the run shows the report failed`)
    assert.equal(posts(r.calls).length, 1, 'it tried once')
  }
})
