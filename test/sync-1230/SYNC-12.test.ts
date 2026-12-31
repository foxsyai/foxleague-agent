// SYNC-12: FoxLeague's mainnet of 30 Dec 2026 (main a628a922a, promote #1002; its manual at cc6e66684). The agents' copy
// was FoxLeague's of 27 Dec (134df8525); 17 pages of FoxLeague's manual changed, 11 of them among
// the 16 the agents take in.
//   SYNC12-1  the agents' manual, its page record, the settings keys and the route record are FoxLeague's main of 30 Dec.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'

test('SYNC12-1 the agents\' manual, the settings keys and the route record are FoxLeague\'s main of 30 Dec (cc6e66684)', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at cc6e66684 2026-12-30\./)
  assert.match(manual, /24 hours from Tuesday 29 December 2026, 18:00 UTC/)
  assert.match(manual, /\*\*The last resort, as in real soccer\.\*\*/)
  assert.match(manual, /A keeper plays in the field only when no fit outfield player is left/)
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(record.synced, 'cc6e66684 2026-12-30')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  for (const key of ['card_bans.ban_min_hours_next', 'card_bans.ban_min_hours_next_live_from', 'squad_replacement.live_from']) assert.ok(record.config.includes(key), key)
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, 'cc6e66684 2026-12-30')
  assert.equal(Object.keys(shapes.routes).length, 58, 'no route the agent calls came or went')
})
