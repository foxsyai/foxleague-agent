// SEC-3 (audit 2026-12-20): the recovery words were written into an existing .env in place, before its mode was narrowed:
// a .env made by hand and readable by others showed them to whoever had it open, and a write cut short left it truncated.

import assert from 'node:assert/strict'
import { chmodSync, closeSync, fstatSync, lstatSync, mkdtempSync, openSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { generateMnemonicInto } from '../../src/wallet/wallet.ts'

test('SEC-3: the recovery words never enter a file that others may have open', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-'))
  const env = join(dir, '.env')
  writeFileSync(env, 'WEB_UI_PORT=8870\n')
  chmodSync(env, 0o644)
  const reader = openSync(env, 'r') // another user of the machine, before the words are there
  try {
    assert.deepEqual(generateMnemonicInto(env), { created: true })
    const seen = Buffer.alloc(fstatSync(reader).size)
    assert.equal(readFileSync(reader, 'utf8'), 'WEB_UI_PORT=8870\n', `the open file holds no words (${seen.length} bytes)`)
  } finally {
    closeSync(reader)
  }
  assert.match(readFileSync(env, 'utf8'), /^WEB_UI_PORT=8870\nAGENT_MNEMONIC="(\w+ ){23}\w+"\n$/)
  assert.equal(statSync(env).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(dir), ['.env'], 'no other file is left behind')
})

test('SEC-3: a .env that is a link keeps being one, and the words go to the file it names', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foxagent-'))
  writeFileSync(join(dir, 'real.env'), '')
  symlinkSync(join(dir, 'real.env'), join(dir, '.env'))
  assert.deepEqual(generateMnemonicInto(join(dir, '.env')), { created: true })
  assert.ok(lstatSync(join(dir, '.env')).isSymbolicLink())
  assert.match(readFileSync(join(dir, 'real.env'), 'utf8'), /^AGENT_MNEMONIC=/)
  assert.equal(statSync(join(dir, 'real.env')).mode & 0o777, 0o600)
})
