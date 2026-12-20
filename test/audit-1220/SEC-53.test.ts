// SEC-53 (audit 2026-12-20): report-ci.yml posts the required status foxleague-agent/ci on a commit. For a fork GitHub
// does not say which pull request a CI run was of, and the workflow only checked that SOME open pull request into main
// has that commit. A contributor with two pull requests of one commit, one into main and one into another branch, got
// the result of the other branch's ci.yml posted for main.
// The workflow cannot run here: its steps before the App's token are cut out as text and run with bash, as GitHub runs
// a `run:` with no shell named (bash -e), next to a stand-in for gh that reaches no network.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { REPO, tmp } from '../update-fixtures.ts'

const BASE = 'example/repository'
const FORK = 'contributor/repository'
const HEAD = 'f'.repeat(40)
const WORKFLOW = readFileSync(join(REPO, '.github', 'workflows', 'report-ci.yml'), 'utf8')

interface Step { name: string; if: string; env: Record<string, string>; run: string }

/** The steps that decide whether a run counts: all of them before the one that takes the App's token. */
function checks(): Step[] {
  const steps = WORKFLOW.slice(WORKFLOW.indexOf('\n    steps:\n')).split(/\n(?=      - )/).slice(1)
  const token = steps.findIndex(s => s.includes('uses: actions/create-github-app-token@'))
  assert.ok(token > 0, 'the checks come before the token')
  return steps.slice(0, token).map(text => {
    const lines = text.split('\n')
    const under = (key: string): string[] => {
      const at = lines.indexOf(`        ${key}`)
      assert.ok(at > 0, `the step has ${key}`)
      const end = lines.findIndex((l, i) => i > at && l.trim() !== '' && l.search(/\S/) <= 8)
      return lines.slice(at + 1, end < 0 ? undefined : end).map(l => l.slice(10))
    }
    const run = under('run: |').join('\n')
    assert.doesNotMatch(run, /\$\{\{/, 'no text of the event is written into a script')
    return {
      name: /- name: (.*)/.exec(text)![1]!, if: /^ {8}if: \$\{\{ (.*) \}\}$/m.exec(text)![1]!, run,
      env: Object.fromEntries(under('env:').filter(Boolean).map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()])),
    }
  })
}

interface Pull { number: number; state: string; base: { ref: string }; head: { sha: string; ref: string; repo: { full_name: string } | null } }
const pull = (number: number, ref: string, base: string, o: { state?: string; sha?: string; repo?: string | null } = {}): Pull =>
  ({ number, state: o.state ?? 'open', base: { ref: base }, head: { sha: o.sha ?? HEAD, ref, repo: o.repo === null ? null : { full_name: o.repo ?? FORK } } })

const GH = `#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == api ]]; shift
path=""; filter=""
while (( $# )); do case "$1" in --jq) filter="$2"; shift 2 ;; --paginate) shift ;; -*) echo "unknown option $1" >&2; exit 1 ;; *) path="$1"; shift ;; esac; done
[[ -z "\${GH_FAIL:-}" || "$path" != *"$GH_FAIL"* ]] || { echo "HTTP 502: Bad Gateway" >&2; exit 1; }
query="\${path#*\\?}"; path="\${path%%\\?*}"
if [[ "$path" == "repos/$GITHUB_REPOSITORY/pulls" ]]; then
  state=open; base=""
  for kv in \${query//&/ }; do case "$kv" in state=*) state="\${kv#*=}" ;; base=*) base="\${kv#*=}" ;; esac; done
  jq -c --arg s "$state" --arg b "$base" '[.[] | select(($s == "all" or .state == $s) and ($b == "" or .base.ref == $b))]' "$ANSWERS/pulls.json" | jq -r "$filter"
elif [[ "$path" =~ ^repos/$GITHUB_REPOSITORY/issues/([0-9]+)/events$ ]]; then
  jq -c --arg n "\${BASH_REMATCH[1]}" '[(.[$n] // [])[] | {event: .}]' "$ANSWERS/events.json" | jq -r "$filter"
else echo "the stand-in for gh does not know: $path" >&2; exit 1; fi
`

/** What the workflow decides for a finished run: null when its result is posted, else the reason it gives. */
function refused(o: { branch: string; pulls: Pull[]; events?: Record<number, string[]>; event?: string; repo?: string; fail?: string }): string | null {
  const dir = tmp('fox-report-')
  writeFileSync(join(dir, 'gh'), GH)
  chmodSync(join(dir, 'gh'), 0o755)
  writeFileSync(join(dir, 'pulls.json'), JSON.stringify(o.pulls))
  writeFileSync(join(dir, 'events.json'), JSON.stringify(o.events ?? {}))
  const repo = o.repo ?? FORK
  const own = o.pulls.filter(p => repo === BASE && p.head.ref === o.branch)
  const facts: Record<string, string> = {
    'github.token': 'none', 'github.repository': BASE, 'github.event.workflow_run.event': o.event ?? 'pull_request', 'github.event.workflow_run.head_sha': HEAD,
    'github.event.workflow_run.head_branch': o.branch, 'github.event.workflow_run.head_repository.full_name': repo,
    "join(github.event.workflow_run.pull_requests.*.base.ref, ' ')": own.map(p => p.base.ref).join(' '),
  }
  const value = (x: string): string => {
    const v = /^'(.*)'$/.exec(x)?.[1] ?? facts[x]
    assert.ok(v !== undefined, `this test knows ${x}`)
    return v
  }
  for (const step of checks()) {
    const applies = step.if.split(' && ').every(c => {
      const [, a, op, b] = /^(\S+) (==|!=) (\S+)$/.exec(c) ?? assert.fail(`this test reads ${c}`)
      return (value(a!) === value(b!)) === (op === '==')
    })
    if (!applies) continue
    const env = Object.fromEntries(Object.entries(step.env).map(([k, v]) => [k, value(/^\$\{\{ (.*) \}\}$/.exec(v)![1]!)]))
    const r = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', step.run], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, ...env, GITHUB_REPOSITORY: BASE, ANSWERS: dir, GH_FAIL: o.fail ?? '' } })
    if (r.status !== 0) return `${r.stdout}${r.stderr}`
  }
  return null
}

const INTO_MAIN = pull(7, 'fix', 'main')

test('SEC-53: a fork\'s run counts when its branch only ever had pull requests into main', () => {
  assert.equal(refused({ branch: 'fix', pulls: [INTO_MAIN] }), null)
  assert.equal(refused({ branch: 'fix', pulls: [INTO_MAIN, pull(3, 'fix', 'main', { state: 'closed', sha: 'a'.repeat(40) })], events: { 7: ['labeled', 'head_ref_force_pushed'], 3: ['closed'] } }), null)
  // Others' pull requests into other branches are none of its business, also one of the same name from another fork.
  assert.equal(refused({ branch: 'fix', pulls: [INTO_MAIN, pull(8, 'fix', 'release', { repo: 'someone/repository' }), pull(9, 'other', 'release')] }), null)
  // A name a shell or a filter could trip over is compared as it is.
  assert.equal(refused({ branch: 'x"$(id)*', pulls: [pull(7, 'x"$(id)*', 'main'), pull(9, 'x"$(id)-2', 'release')] }), null)
})

test('SEC-53: a fork\'s run of a pull request into another branch is refused, although one into main has the same commit', () => {
  const second = pull(8, 'same-commit', 'release')
  assert.match(refused({ branch: 'same-commit', pulls: [INTO_MAIN, second] }) ?? 'the result is posted for main', /pull request 8 .* not into main/)
  assert.match(refused({ branch: 'same-commit', pulls: [INTO_MAIN, { ...second, state: 'closed' }] }) ?? 'posted', /not into main/, 'closed before its run ended')
  assert.match(refused({ branch: 'same-commit', pulls: [INTO_MAIN, pull(8, 'same-commit', 'release', { repo: null })] }) ?? 'posted', /not into main/, 'its fork is gone from the list')
  // One branch with a pull request into each: nothing tells the two runs apart.
  assert.match(refused({ branch: 'fix', pulls: [INTO_MAIN, pull(8, 'fix', 'release')] }) ?? 'posted', /not into main/)
})

test('SEC-53: a pull request that was moved to main after its run started does not vouch for the run', () => {
  const moved = pull(8, 'same-commit', 'main')
  for (const event of ['base_ref_changed', 'automatic_base_change_succeeded']) {
    assert.match(refused({ branch: 'same-commit', pulls: [moved], events: { 8: ['labeled', event] } }) ?? 'posted', /pull request 8 .* moved .*new branch/)
  }
  assert.match(refused({ branch: 'same-commit', pulls: [{ ...moved, state: 'closed' }, pull(9, 'same-commit', 'main')], events: { 8: ['base_ref_changed'] } }) ?? 'posted', /moved/, 'nor one opened after it')
  assert.match(refused({ branch: 'same-commit', pulls: [INTO_MAIN, { ...moved, state: 'closed' }] }) ?? 'posted', /no open pull request into main/, 'nor one of another branch')
})

test('SEC-53: a read that fails refuses the run', () => {
  for (const fail of ['/pulls?state=all', '/issues/7/events']) assert.match(refused({ branch: 'fix', pulls: [INTO_MAIN], fail }) ?? 'posted', /502/, fail)
})

test('SEC-53: runs of this repository\'s own branches and of main are judged as before, and the job may only read', () => {
  assert.equal(refused({ branch: 'feature', repo: BASE, pulls: [pull(5, 'feature', 'main', { repo: BASE })] }), null)
  assert.match(refused({ branch: 'feature', repo: BASE, pulls: [pull(5, 'feature', 'release', { repo: BASE })] }) ?? 'posted', /not main/)
  assert.equal(refused({ branch: 'main', repo: BASE, event: 'push', pulls: [] }), null)
  const job = /\n    permissions:\n((?:      .*\n)+)/.exec(WORKFLOW)![1]!
  assert.deepEqual(job.trim().split('\n').map(l => l.trim()).sort(), ['issues: read', 'pull-requests: read'])
})
