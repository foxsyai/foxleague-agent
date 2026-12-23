// SYNC-9: FoxLeague's manual of 23 Dec 2026 (main 248a54db4, #946). The agents' copy was FoxLeague's of 22 Dec
// (09ebb534b); one page changed, Champions FoxLeague, one of the 16 the agents take in. What changed is a display, no
// rule: on the Play-off and Knockout tabs a tie on air shows LIVE; a tap opens its match.
//   SYNC9-1  the agents' manual, its page record and the route record are FoxLeague's main of 23 Dec; every page is
//            decided; no route the agent calls came, went or changed its shape.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'

test('SYNC9-1 the agents\' manual and the route record are FoxLeague\'s main of 23 Dec (248a54db4); every page is decided', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at 248a54db4 2026-12-23\./)
  // The Play-off and Knockout tabs: a tie on air shows LIVE (a display, no rule).
  assert.match(manual, /A shootout score is shown in brackets after the aggregate\. A tie on air shows \*\*LIVE\*\*; tap it to watch the match\./)
  assert.deepEqual(undecidedPages(['mechanics/champions-foxleague.mdx']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string> }
  assert.equal(record.synced, '248a54db4 2026-12-23')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, '248a54db4 2026-12-23')
  assert.equal(Object.keys(shapes.routes).length, 56, 'no route the agent calls came or went')
})
