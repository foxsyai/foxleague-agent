// FIC-6 (low, the maintainers' release check; 20 Dec 2026, the check before v1.1.2): after an update that did not start,
// `scripts/release/fresh-install-check.sh` waits for the agent's "did not start and was undone" line and then asked the
// dashboard once whether it answers. The agent writes that line while it starts, before its dashboard listens, so the
// one attempt could come too early: on Ubuntu 24.04 step 11e ended "FAILED 1.0.2 is active and answers" while the log
// showed "web UI on http://127.0.0.1:8870" in the same second and the agent ran until the uninstall. A check that follows
// a start now asks again for up to 30 seconds, as the other checks after a start do (until_ok).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..', '..')
const script = readFileSync(join(REPO, 'scripts/release/fresh-install-check.sh'), 'utf8')

test('FIC-6 the checks that the undone update is back on 1.0.2 and answers ask again while the agent starts', () => {
  const lines = script.split('\n').filter(l => /^check "1\.0\.2 is active and answers/.test(l))
  assert.equal(lines.length, 2, 'the checks of steps 11c and 11e')
  for (const line of lines) assert.match(line, /^check "[^"]*" until_ok 30 sh -c /, line.slice(0, 80))
})

test('FIC-6 control: the check after a refused update, where nothing restarts, still asks once', () => {
  const line = script.split('\n').find(l => /^check "1\.0\.2 keeps running"/.test(l))
  assert.ok(line, 'the check of step 11d')
  assert.match(line, /^check "1\.0\.2 keeps running" sh -c /)
})
