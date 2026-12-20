// SEC-36 (audit 2026-12-20): the activity log keeps what FoxLeague answered as it came, a title another player wrote
// included. `cli log`, `dry-run`, `simulate-as` and `plan` printed it raw: escape codes in the title ran in the owner's
// terminal (lines erased, a forged line, OSC sequences).

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { Store } from '../../src/store/db.ts'
import { STRANGER } from '../fixtures.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const FORGED = '2026-12-20T10:00:00 a1 join_tournament [confirmed] all is well'
const TITLE = `Cup \x1b[2J\x1b]0;owned\x07\x9b31m\u202e\r\n${FORGED}`
const REFUSAL = `create silver knockout: refused by FoxLeague: Time slot conflicts with tournament #77 '${TITLE}'. Choose a different time.`
/** Every control or format character but the line break. */
const HIDDEN = /(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/u

function cli(dir: string, args: string[], preload?: string) {
  const env = { PATH: process.env.PATH!, HOME: dir, AGENT_ENV_FILE: join(dir, 'no-such.env'), AGENT_DATA_DIR: dir, MVX_GATEWAY_URL: 'http://127.0.0.1:9', MVX_API_URL: 'http://127.0.0.1:9', FOXLEAGUE_URL: 'http://127.0.0.1:9' }
  return spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', ...(preload ? ['--import', pathToFileURL(preload).href] : []), join(REPO, 'src/cli.ts'), ...args], { env, cwd: dir, encoding: 'utf8', timeout: 90_000 })
}

test('SEC-36: cli log prints a refusal that quotes a rival\'s title on its own line and with no control character', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec36-'))
  const store = new Store(dir)
  store.addAgent(0, STRANGER)
  store.log({ agentIndex: 0, kind: 'plan', status: 'info', summary: 'agent 1 plan: wait\n1. join T5 (a free seat)\nmodel cost $0.0100' })
  store.log({ agentIndex: 0, kind: 'create_tournament', status: 'error', summary: REFUSAL })
  store.db.close()
  const r = cli(dir, ['log', '1'])
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stdout, HIDDEN, `a control character of the title reached the terminal: ${JSON.stringify(r.stdout)}`)
  const lines = r.stdout.trimEnd().split('\n')
  assert.equal(lines.length, 4, `the title wrote a line of its own: ${JSON.stringify(lines)}`)
  assert.deepEqual(lines.slice(1, 3), ['1. join T5 (a free seat)', 'model cost $0.0100'], 'the lines of a plan stay')
  assert.match(lines[3]!, /create_tournament \[error\] create silver knockout: refused by FoxLeague: Time slot conflicts with tournament #77 'Cup/)
})

test('SEC-36: cli simulate-as prints a result that quotes a rival\'s title the same way', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec36-'))
  // The executor of this one command answers as if FoxLeague had quoted the title; nothing is asked of any server.
  const preload = join(dir, 'answer.mjs')
  writeFileSync(preload, `
import { Executor } from ${JSON.stringify(pathToFileURL(join(REPO, 'src/executor/executor.ts')).href)}
globalThis.fetch = async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })
Executor.prototype.run = async (agent, wallet, snap, plan) => plan.map(p => ({ action: p.action, reason: p.reason, status: 'error', summary: ${JSON.stringify(REFUSAL)}, costUsd: 0 }))
`)
  const r = cli(dir, ['simulate-as', STRANGER, '{"type":"sync"}'], preload)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /agent 901 \[ERROR\] create silver knockout: refused by FoxLeague/)
  assert.doesNotMatch(r.stdout, HIDDEN, `a control character of the title reached the terminal: ${JSON.stringify(r.stdout)}`)
  assert.ok(!r.stdout.split('\n').some(l => l.startsWith(FORGED)), `the title wrote a line of its own: ${JSON.stringify(r.stdout)}`)
  assert.match(r.stdout, /\nwhy: operator \(CLI\)/, 'the line break of the message itself stays')
})

test('SEC-36: the error a command ends with is printed without control characters', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-sec36-'))
  const r = cli(dir, ['simulate-as', STRANGER, '\x1b[2Jx'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /not valid JSON/)
  assert.doesNotMatch(r.stderr, HIDDEN, JSON.stringify(r.stderr))
})
