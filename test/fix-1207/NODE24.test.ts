// Every action the workflows use runs on Node.js 24 (7 Dec 2026), as the sister project has it (its PR #44,
// src/tests/actionsRuntime.test.ts). GitHub deprecated Node.js 20 for actions: it runs such an action on Node.js 24
// anyway, with a warning on every run (checkout v4.4.0, setup-node v4.4.0 and create-github-app-token v2.2.2 here).
// An action's version says which Node.js it runs on, as its action.yml at that commit says (`runs.using`).
//   NODE24-1  every `uses:` reads as owner/name@<40 hex> # vX.Y.Z (the control: the other tests read these lines);
//   NODE24-2  every action in use is in the table below, so a new one cannot slip in on an old runtime unnoticed;
//   NODE24-3  no action runs on a version from before its first node24 major;
//   NODE24-4  each action is pinned to one commit and one version in every workflow;
//   NODE24-5  setup-node caches nothing by itself: from v5 it caches when package.json names npm in packageManager or
//             devEngines, so every setup-node step without a `cache:` input sets `package-manager-cache: false` and
//             the caching stays what it was (none);
//   NODE24-6  the token action gets the checks App by its client ID: create-github-app-token v3.4.0 warned on every
//             run "Input 'app-id' has been deprecated with message: Use 'client-id' instead" (mvxsafe PR #45). Both
//             steps pass `client-id: ${{ vars.CHECKS_APP_CLIENT_ID }}` and no `app-id`. The client ID is public; the
//             repository variable holds the one of foxleague-agent's checks App (integration 5301257).
// B5 (test/pinned-actions.test.ts) keeps every action pinned by commit; these tests say which commits may be used.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const WORKFLOWS = join(resolve(import.meta.dirname, '..', '..'), '.github', 'workflows')
const FILES = readdirSync(WORKFLOWS).filter(f => /\.ya?ml$/.test(f)).sort()
const lines = (file: string): string[] => readFileSync(join(WORKFLOWS, file), 'utf8').split('\n')

// For each action: the first major version whose action.yml says `using: node24`; 'composite' marks an action that
// runs no Node.js of its own (anthropics/claude-code-action: its one action, oven-sh/setup-bun at the commit it pins,
// runs on node24).
const NODE24: Record<string, number | 'composite'> = {
  'actions/checkout': 5,
  'actions/setup-node': 5,
  'actions/create-github-app-token': 3,
  'anthropics/claude-code-action': 'composite',
}

type Use = { file: string, at: number, action: string, commit: string, version: string, line: string }

const USES: Use[] = FILES.flatMap(file => lines(file).flatMap((line, at) => {
  if (!/^\s*(- )?uses:/.test(line)) return []
  const m = /uses:\s*([\w.-]+\/[\w.-]+)@([0-9a-f]{40})\s+#\s+(v\d+\.\d+\.\d+)\s*$/.exec(line)
  return [{ file, at, action: m?.[1] ?? '', commit: m?.[2] ?? '', version: m?.[3] ?? '', line: line.trim() }]
}))

const indent = (line: string): number => line.length - line.trimStart().length

/** The lines of the step that holds `uses:` at line `at`: from its `- ` to the next line at that indent or less. */
function stepOf(file: string, at: number): string[] {
  const all = lines(file)
  const key = all[at]!.indexOf('uses:')
  let start = at
  while (start > 0 && !(all[start]!.trimStart().startsWith('- ') && indent(all[start]!) === key - 2) && !/^\s*- uses:/.test(all[start]!)) start--
  const dash = indent(all[start]!)
  let end = at + 1
  while (end < all.length && (!all[end]!.trim() || indent(all[end]!) > dash)) end++
  return all.slice(start, end)
}

test('NODE24-1 every action reads as owner/name@commit # vX.Y.Z', () => {
  assert.ok(FILES.length >= 4 && USES.length >= 10, `the workflows were read (${FILES.length} files, ${USES.length} actions)`)
  assert.deepEqual(USES.filter(u => !u.version).map(u => `${u.file}: ${u.line}`), [])
})

test('NODE24-2 the runtime of every action in use is known', () => {
  assert.deepEqual(USES.filter(u => !(u.action in NODE24)).map(u => `${u.file}: ${u.action}`), [])
})

test('NODE24-3 no action runs on a version that runs on Node.js 20', () => {
  const old = USES.filter(u => {
    const first = NODE24[u.action]
    return typeof first === 'number' && Number(u.version.slice(1).split('.')[0]) < first
  })
  assert.deepEqual(old.map(u => `${u.file}: ${u.action} ${u.version}`), [])
})

test('NODE24-4 each action is pinned to one commit and one version in every workflow', () => {
  const seen = new Map<string, Set<string>>()
  for (const u of USES) seen.set(u.action, (seen.get(u.action) ?? new Set()).add(`${u.commit} ${u.version}`))
  assert.deepEqual([...seen].filter(([, pins]) => pins.size > 1).map(([action, pins]) => `${action}: ${[...pins].join(' | ')}`), [])
})

test('NODE24-5 setup-node caches nothing by itself: a step without cache sets package-manager-cache: false', () => {
  const steps = USES.filter(u => u.action === 'actions/setup-node').map(u => ({ where: `${u.file}:${u.at + 1}`, step: stepOf(u.file, u.at) }))
  assert.ok(steps.length >= 2, 'the setup-node steps of ci.yml and audit.yml were read')
  for (const { where, step } of steps) assert.match(step[0]!, /uses: actions\/setup-node@/, `${where} starts its own step`)
  const caches = steps.filter(s => !s.step.some(l => /^\s+cache:/.test(l)) && !s.step.some(l => /^\s+package-manager-cache:\s*false\s*$/.test(l)))
  assert.deepEqual(caches.map(s => s.where), [], 'every setup-node step without a cache input turns the automatic cache off')
})

test('NODE24-6 the token action gets the checks App by client-id from CHECKS_APP_CLIENT_ID, never by app-id', () => {
  const steps = USES.filter(u => u.action === 'actions/create-github-app-token').map(u => ({ file: u.file, where: `${u.file}:${u.at + 1}`, step: stepOf(u.file, u.at) }))
  assert.deepEqual(steps.map(s => s.file).sort(), ['claude-review.yml', 'report-ci.yml'], 'the two steps that take the App\'s token were read')
  for (const { where, step } of steps) {
    assert.match(step[0]!, /uses: actions\/create-github-app-token@|^\s*- name:/, `${where} starts its own step`)
    assert.deepEqual(step.filter(l => /^\s+client-id:/.test(l)).map(l => l.trim()), ['client-id: ${{ vars.CHECKS_APP_CLIENT_ID }}'], `${where} passes the client ID from the repository variable`)
    assert.deepEqual(step.filter(l => /^\s+app-id:/.test(l)).map(l => l.trim()), [], `${where} passes no app-id`)
  }
})
