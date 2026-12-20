// R1220D-5 (review of SEC-3, 2026-12-20): "a link stays a link" held only when the file the link names existed. A .env
// that links to a file not made yet (the words meant for another disk or folder) was replaced by a plain file beside the
// code and the place the link named got nothing. The words now go to the file the link names, and the link stays.

import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { generateMnemonicInto } from '../../src/wallet/wallet.ts'

test('R1220D-5: a .env that links to a file not made yet stays a link, and the words go to that file', t => {
  const work = mkdtempSync(join(tmpdir(), 'foxagent-r1220d5-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  mkdirSync(join(work, 'install'))
  mkdirSync(join(work, 'safe-disk'))
  const env = join(work, 'install', '.env')
  for (const [link, target] of [['../safe-disk/agent.env', join(work, 'safe-disk', 'agent.env')], [join(work, 'safe-disk', 'other.env'), join(work, 'safe-disk', 'other.env')]] as const) {
    rmSync(env, { force: true })
    symlinkSync(link, env)
    assert.deepEqual(generateMnemonicInto(env), { created: true })
    assert.ok(lstatSync(env).isSymbolicLink(), `${link}: still a link`)
    assert.match(readFileSync(target, 'utf8'), /^AGENT_MNEMONIC="(\w+ ){23}\w+"\n$/)
    assert.equal(statSync(target).mode & 0o777, 0o600)
  }
})
