// R1220E-3 (review of SEC-53, 2026-12-20): report-ci refuses the CI result of a fork's run when any pull request that
// ever came from that fork's branch was into another branch or was moved there. The refusal hangs on the branch name
// for good (a closed pull request stays in the list) and nobody is told: no status is posted, the required check only
// waits and the reason is in the log of report-ci. CONTRIBUTING.md now says that a pull request from a fork needs a
// branch that never had another pull request, that one whose base was changed is opened again from a new branch and
// why. The test reads the step so the page follows it.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => readFileSync(join(REPO, f), 'utf8')

test('R1220E-3: CONTRIBUTING.md tells a contributor from a fork to use a new branch for each pull request and says why', () => {
  const step = read('.github/workflows/report-ci.yml')
  // What the page explains is still what the step does: every pull request of the branch counts, also a closed one.
  assert.match(step, /pulls\?state=all/)
  assert.match(step, /base_ref_changed/)
  assert.match(step, /open a new pull request into main from a new branch/)
  const page = read('CONTRIBUTING.md')
  const at = page.indexOf('## How it is merged')
  assert.ok(at > 0)
  const merged = page.slice(at, page.indexOf('\n## ', at + 1) > 0 ? page.indexOf('\n## ', at + 1) : undefined)
  const para = merged.split('\n\n').find(p => /\bfork\b/i.test(p) && /new branch/i.test(p)) ?? ''
  assert.ok(para, `no paragraph about a fork and a new branch:\n${merged}`)
  assert.match(para, /never had another pull request/i, 'a branch name that never had another pull request')
  assert.match(para, /base[^.]*(changed|moved)[^.]*new branch|new branch[^.]*base[^.]*(changed|moved)/i, 'a pull request whose base was changed is opened again')
  assert.match(para, /closed/i, 'a closed pull request still counts')
  assert.match(para, /no status|waits|waiting/i, 'what the contributor sees')
  // Why: the run of a fork names only its branch and commit, so CI could have tested a copy of ci.yml from another base.
  assert.match(para, /another branch|other branch/i)
})
