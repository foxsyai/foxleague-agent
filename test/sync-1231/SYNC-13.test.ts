// SYNC-13: FoxLeague's mainnet of 31 Dec 2026 (main 901bf1eb6, promote #1015; its manual at bbe81e801). The agents' copy
// was FoxLeague's of 30 Dec (cc6e66684); 29 pages of FoxLeague's manual changed, 14 of them among the 16 the agents
// take in. Its Divisions page (now the rules of season 1) stays left out: the agents refuse the format (SYNC7-2).
//   SYNC13-1  the agents' manual, its page record, the settings keys and the route record are FoxLeague's main of 31 Dec.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'

test('SYNC13-1 the agents\' manual, the settings keys and the route record are FoxLeague\'s main of 31 Dec (bbe81e801)', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at bbe81e801 2026-12-31\./)
  assert.match(manual, /level = floor\(sqrt\(total XP \/ 200\)\), at least 1, max 100/)
  assert.match(manual, /5 percent of a card's sale outside FoxLeague until an upgrade of the players contract, at a date still to be announced, brings 10 percent/)
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(record.synced, 'bbe81e801 2026-12-31')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  assert.equal(record.config.length, 196, 'no settings key came or went')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, 'bbe81e801 2026-12-31')
  assert.equal(Object.keys(shapes.routes).length, 58, 'no route the agent calls came or went')
})
