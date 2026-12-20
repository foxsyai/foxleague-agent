// R1220M-1 (the security fixes after the merge of PR #129, 2026-12-20): SEC-3 and R1220D-5 keep a .env that is a link a
// link (what is written goes into the file it names) only for the recovery words of setup. PR #129 adds
// `configure-deepseek`, which writes DEEPSEEK_API_KEY through setEnvValues, as `configure` and `set-web-password` write
// theirs. setEnvValues renamed a new file over the link itself: the link was gone, the recovery words stood in a second
// file and the file the link named never got the key, so an install that reads that file (another checkout, a service
// pointed at it) ran without it. setEnvValues now follows the link as setup does.

import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { setEnvValues } from '../../src/setup/keys.ts'

const KEY = 'sk-0123456789abcdef0123456789abcdef'
const WORDS = 'AGENT_MNEMONIC="abandon abandon abandon"\n'

test('R1220M-1: configure-deepseek writes its key through setEnvValues, into the env file the CLI names', () => {
  const cli = readFileSync(resolve(import.meta.dirname, '..', '..', 'src', 'cli.ts'), 'utf8')
  const start = cli.indexOf("case 'configure-deepseek':")
  assert.ok(start > 0, 'the command is there')
  const body = cli.slice(start, cli.indexOf('\n    case ', start + 1))
  assert.match(body, /setEnvValues\(envFilePath\(\), \{ DEEPSEEK_API_KEY: key \}, cfg\.dataDir\)/)
})

test('R1220M-1: the DeepSeek key goes to the file a linked .env names and the link stays', t => {
  const work = mkdtempSync(join(tmpdir(), 'foxagent-r1220m1-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  mkdirSync(join(work, 'install'))
  mkdirSync(join(work, 'safe-disk'))
  mkdirSync(join(work, 'data'))
  const env = join(work, 'install', '.env')
  const real = join(work, 'safe-disk', 'agent.env')
  writeFileSync(real, WORDS, { mode: 0o600 })
  symlinkSync('../safe-disk/agent.env', env)
  setEnvValues(env, { DEEPSEEK_API_KEY: KEY }, join(work, 'data'))
  assert.ok(lstatSync(env).isSymbolicLink(), 'the .env is still a link')
  assert.equal(readFileSync(real, 'utf8'), `${WORDS}DEEPSEEK_API_KEY="${KEY}"\n`, 'the file the link names holds the key')
  assert.equal(statSync(real).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(join(work, 'install')), ['.env'], 'no second copy of the words beside the link')
  assert.deepEqual(readdirSync(join(work, 'safe-disk')), ['agent.env'], 'nothing left behind beside the file')
})

test('R1220M-1: a linked .env whose file is not made yet stays a link and that file gets the key', t => {
  const work = mkdtempSync(join(tmpdir(), 'foxagent-r1220m1-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  mkdirSync(join(work, 'install'))
  mkdirSync(join(work, 'safe-disk'))
  const env = join(work, 'install', '.env')
  const real = join(work, 'safe-disk', 'agent.env')
  symlinkSync(real, env)
  setEnvValues(env, { DEEPSEEK_API_KEY: KEY }, join(work, 'data'))
  assert.ok(lstatSync(env).isSymbolicLink(), 'the .env is still a link')
  assert.equal(readFileSync(real, 'utf8'), `DEEPSEEK_API_KEY="${KEY}"\n`)
  assert.equal(statSync(real).mode & 0o777, 0o600)
})

test('R1220M-1 record: its row stands in the review of the security fixes, under the merge with PR #129', () => {
  const review = readFileSync(resolve(import.meta.dirname, '..', '..', 'docs', 'SECURITY-REVIEW.md'), 'utf8')
  const start = review.indexOf('\n## Review of the security fixes (2026-12-20)\n')
  const end = review.indexOf('\n## ', start + 1)
  assert.ok(start > 0 && end > start)
  const section = review.slice(start, end)
  const sub = section.indexOf('\n### The fixes and the DeepSeek path (after the merge of PR #128 and PR #129)\n')
  assert.ok(sub > 0, 'a subsection of its own')
  const row = section.slice(sub).split('\n').find(l => l.startsWith('| R1220M-1 |'))
  assert.ok(row, 'a row for R1220M-1')
  assert.equal(row.split(' | ').length, 4, 'four cells')
  assert.match(row, /^\| R1220M-1 \| low \| /)
  assert.ok(section.slice(sub).includes('\nStays open:\n'))
})
