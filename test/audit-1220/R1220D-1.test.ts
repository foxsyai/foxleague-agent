// R1220D-1 (review of SEC-3, 2026-12-20; reviewer E found it too as R1220E-1): `agentctl.sh setup` runs as the service
// user, whose env file sits in /etc/foxleague-agent, a folder of root (mode 750) where that user may create nothing
// (deploy/bootstrap.sh). SEC-3 writes the words through a new file beside the env file, so setup ended with a bare
// EACCES and no wallet. A mode-600 file the caller owns cannot be open in another user's hands, so there the words are
// written in place, as setEnvValues already does for that folder. A file others may read keeps being refused.
// The stand-in: a folder this user may not write to (mode 550), as the service user sees /etc/foxleague-agent.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { generateMnemonicInto } from '../../src/wallet/wallet.ts'

const root = process.getuid?.() === 0
const WORDS = /^AGENT_MNEMONIC="(\w+ ){23}\w+"\n$/m

/** A server's layout: <work>/etc (mode 550) holding env (mode `mode`, `content`), and a data folder of the user's. */
function server(t: { after: (fn: () => void) => void }, mode: number, content = '') {
  const work = mkdtempSync(join(tmpdir(), 'foxagent-r1220d1-'))
  const etc = join(work, 'etc')
  mkdirSync(etc)
  mkdirSync(join(work, 'data'))
  const env = join(etc, 'env')
  writeFileSync(env, content)
  chmodSync(env, mode)
  chmodSync(etc, 0o550)
  t.after(() => {
    chmodSync(etc, 0o700)
    rmSync(work, { recursive: true, force: true })
  })
  return { work, etc, env, data: join(work, 'data') }
}

test('R1220D-1: setup writes the words into a mode-600 env file of a folder that takes no new file', { skip: root && 'root may write everywhere' }, t => {
  const s = server(t, 0o600, 'ANTHROPIC_MODEL="claude-haiku-5-5"\n')
  const before = process.env.AGENT_DATA_DIR
  process.env.AGENT_DATA_DIR = s.data
  try {
    assert.deepEqual(generateMnemonicInto(s.env), { created: true })
  } finally {
    if (before === undefined) delete process.env.AGENT_DATA_DIR
    else process.env.AGENT_DATA_DIR = before
  }
  const text = readFileSync(s.env, 'utf8')
  assert.match(text, /^ANTHROPIC_MODEL="claude-haiku-5-5"\n/, 'what was there stays')
  assert.match(text, WORDS)
  assert.equal(statSync(s.env).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(s.etc), ['env'], 'nothing left beside it')
  assert.deepEqual(readdirSync(s.data), [], 'no copy of the env file left in the data folder')
})

test('R1220D-1: agentctl.sh setup as the server guide gives it', { skip: root && 'root may write everywhere' }, t => {
  const s = server(t, 0o600)
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(import.meta.dirname, '../../src/cli.ts'), 'setup'], {
    env: { PATH: process.env.PATH, HOME: s.work, AGENT_ENV_FILE: s.env, AGENT_DATA_DIR: s.data, AGENT_IS_SERVER: '1' },
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`.replace(/AGENT_MNEMONIC=.*/g, ''))
  assert.match(readFileSync(s.env, 'utf8'), WORDS)
})

test('R1220D-1 control: a file others may read is never written in place', { skip: root && 'root may write everywhere' }, t => {
  const s = server(t, 0o644)
  assert.throws(() => generateMnemonicInto(s.env), /chmod 600/)
  assert.equal(readFileSync(s.env, 'utf8'), '', 'no words in a file others may have open')
})
