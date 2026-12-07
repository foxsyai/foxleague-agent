// The dependency gate (7 Dec 2026), as the sister project has it (its FIN-OPS-06 of 5 Dec 2026). Two runtime
// dependencies ship to every installed agent, yet nothing asked whether they hold a known high advisory: on 7 Dec
// 2026 follow-redirects 1.16.0 (through @multiversx/sdk-core and axios) held three, published in October.
//   AUDIT-1  CI runs `npm audit --omit=dev --audit-level=high` after the install, so a pull request with a high
//            advisory in what ships cannot merge (the CI ruleset of main has no bypass);
//   AUDIT-2  .github/workflows/audit.yml asks the same of main once a day and on demand, because an advisory
//            published between two pull requests turns the gate red without anyone noticing. Read only: it installs
//            nothing (npm audit reads the lockfile), holds no secret and no write permission, and runs the actions
//            ci.yml names, at the same commits.
// The workflows cannot run here: the tests read them as text, as test/fix-1207/REV.test.ts does.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => (existsSync(join(REPO, f)) ? readFileSync(join(REPO, f), 'utf8') : '')
const CI = read('.github/workflows/ci.yml')
const AUDIT = read('.github/workflows/audit.yml')
const COMMAND = 'npm audit --omit=dev --audit-level=high'

/** The lines that are not comments. */
const code = (text: string): string[] => text.split('\n').filter(l => l.trim() && !/^\s*#/.test(l))

/** Each `uses:` of a workflow: the action and the commit it is pinned to. */
const uses = (text: string): string[] => code(text).flatMap(l => /^\s*-?\s*uses:\s*(\S+)/.exec(l)?.[1] ?? [])

test('AUDIT-1 CI runs the dependency audit of what ships, after the install', () => {
  const lines = code(CI)
  const install = lines.findIndex(l => /^\s+run: npm ci --ignore-scripts\s*$/.test(l))
  const audit = lines.findIndex(l => l.trim() === `run: ${COMMAND}`)
  assert.ok(install >= 0, 'ci.yml installs with npm ci --ignore-scripts')
  assert.ok(audit >= 0, `ci.yml runs ${COMMAND}`)
  assert.ok(audit > install, 'the audit comes after the install, which checks that the lockfile matches package.json')
  assert.equal(lines.filter(l => l.includes('npm audit')).length, 1, 'one audit, at the level the gate names')
})

test('AUDIT-2 audit.yml asks the same of main every day and on demand, read only and without a secret', () => {
  assert.ok(AUDIT, '.github/workflows/audit.yml exists')
  const lines = code(AUDIT)
  const on = AUDIT.slice(AUDIT.indexOf('\non:'), AUDIT.indexOf('\npermissions:'))
  assert.match(on, /^ {2}schedule:\n {4}- cron: '\d{1,2} \d{1,2} \* \* \*'$/m, 'once a day')
  assert.match(on, /^ {2}workflow_dispatch:$/m, 'and on demand')
  assert.deepEqual(on.split('\n').filter(l => /^ {2}\w/.test(l)).map(l => l.trim()), ['schedule:', 'workflow_dispatch:'], 'no other event')
  assert.match(AUDIT, /^permissions:\n {2}contents: read\n(?! )/m, 'contents: read and nothing else')
  assert.deepEqual(lines.filter(l => /permissions:/.test(l)), ['permissions:'], 'no job asks for more')
  assert.deepEqual(lines.filter(l => /secrets\.|github\.token|GITHUB_TOKEN/.test(l)), [], 'no secret and no token')
  assert.deepEqual(lines.filter(l => /npm (ci|install|i)\b|npx |node /.test(l)), [], 'nothing installed and nothing of the repository run')
  assert.deepEqual(lines.filter(l => l.includes('npm audit')).map(l => l.trim()), [`- run: ${COMMAND}`], 'the command and level of ci.yml')
  assert.match(AUDIT, /persist-credentials: false/, 'the checkout keeps no token')
  const ciActions = new Set(uses(CI))
  assert.deepEqual(uses(AUDIT).filter(u => !ciActions.has(u)), [], 'the actions ci.yml names, at the same commits')
  assert.deepEqual(uses(AUDIT).map(u => u.split('@')[0]), ['actions/checkout', 'actions/setup-node'])
  const node = (text: string) => /node-version: '([\d.]+)'/.exec(text)?.[1]
  assert.equal(node(AUDIT), node(CI), 'the Node of ci.yml, so the same npm reads the lockfile')
})
