// R134T-1 (review of PR #134, 2026-12-23; the owner's rule: tests remove the temp folders they create, on success and on
// failure): the tests PR #134 added left folders behind. SEC-16's service test made foxagent-sec16-*, proxy-proof.ts a
// fox-proof-* for each server behind nginx (SEC-44 and SEC-41) and SEC-44's bootstrap test a fox-bootstrap-*. Each now
// removes what it makes. Checked by running these files with a temp folder of their own, which must be empty after.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const FILES = ['test/audit-1220/SEC-16.test.ts', 'test/audit-1220/SEC-41.test.ts', 'test/audit-1220/SEC-44.test.ts', 'test/fix-1223/R134C-1.test.ts']

test('R134T-1: the tests of PR #134 leave nothing in the temp folder', { timeout: 300_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'fox-r134t-'))
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir }
    delete env.NODE_TEST_CONTEXT
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=tap', ...FILES], { cwd: REPO, env, encoding: 'utf8', timeout: 280_000 })
    const failed = `${r.stdout}${r.stderr}`.split('\n').filter(l => /^\s*not ok|^# fail/.test(l))
    assert.equal(r.status, 0, `the files did not pass: exit ${r.status}\n${failed.join('\n')}`)
    assert.deepEqual(readdirSync(dir), [], 'left in the temp folder')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
