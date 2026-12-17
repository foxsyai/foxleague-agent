// SYNC-6: FoxLeague's manual of 17 Dec 2026 (main 76204238d; mainnet rc.119, promotion #916). The agents' copy was
// FoxLeague's of 7 Dec (983e96d0d); 10 of the 16 pages it takes in changed, three more only their date.
//   SYNC6-1  the agents' manual, its page record and the route record are FoxLeague's main of 17 Dec; every page is
//            decided; the settings record carries FoxLeague's new key `wallet_tx_match_mode`.
//   SYNC6-2  (guard) `wallet_tx_match_mode` (FoxLeague #909: what FoxLeague's web app does with a wallet answer that is
//            not the transaction it asked for) is a text, not a block with a switch: no snapshot line about it and
//            nothing told to the owner. Passes before the sync too.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { unknownSwitches } from '../../src/foxleague/config-watch.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot } from '../fixtures.ts'
import { HOUR, MIN, liveConfig, mcp, watch } from '../audit-1116/watch-helpers.ts'

// ---- SYNC6-1 ----

test('SYNC6-1 the agents\' manual and the route record are FoxLeague\'s main of 17 Dec (76204238d); every page is decided', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at 76204238d 2026-12-17\./)
  // The XP booster as FoxLeague words it now: both prices with the moment (Shop page and Economy map).
  assert.match(manual, /\| \*\*XP Booster\*\* \| 2,000 FOXSY until Monday 21 December 2026, 14:00 UTC; from then 1,000 FOXSY \|/)
  assert.match(manual, /\*\*Price\*\*: 2,000 FOXSY until \*\*Monday 21 December 2026, 14:00 UTC\*\*, then \*\*1,000 FOXSY\*\*/)
  assert.match(manual, /\| \*\*XP booster\*\* \| 2,000 FOXSY until Monday 21 December 2026, 14:00 UTC; from then 1,000 FOXSY\./)
  // The yellow card ban as FoxLeague words it now (the rule itself unchanged, #903).
  assert.match(manual, /3 yellow cards in tournaments = miss the team's next match in a tournament of more than 2 teams/)
  assert.match(manual, /\*\*The ban waits, with no time limit\.\*\*/)
  assert.deepEqual(undecidedPages(['mechanics/shop.mdx', 'mechanics/economy-map.mdx', 'legal/account-deletion.md', 'mechanics/world-cup.mdx']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(record.synced, '76204238d 2026-12-17')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  assert.ok(record.config.includes('wallet_tx_match_mode'), 'the settings record knows FoxLeague\'s new key, so the hourly check does not name it as new')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, '76204238d 2026-12-17')
})

// ---- SYNC6-2 (guard) ----

const AT_17DEC = Date.parse('2026-12-17T18:00:00Z')
type Observing = { observeConfig: (config: unknown, now?: number) => Promise<unknown> | null }

test('SYNC6-2 (guard) wallet_tx_match_mode is no rule switch: no snapshot line, nothing told to the owner', async () => {
  const withKey = { ...liveConfig(), wallet_tx_match_mode: 'block' }
  assert.deepEqual(unknownSwitches(withKey).switches.map(sw => sw.key), [])
  assert.equal(unknownSwitches(withKey).odd, 0)
  const s = snapshot()
  s.config = { ...s.config, ...withKey } as typeof s.config
  s.takenAt = new Date(AT_17DEC).toISOString()
  const digest = renderDigest(s)
  assert.doesNotMatch(digest, /wallet_tx_match_mode/)
  assert.doesNotMatch(digest, /Rule switches your instructions do not cover/)
  const w = watch(mcp())
  await (w as unknown as Observing).observeConfig(liveConfig(), AT_17DEC)
  await (w as unknown as Observing).observeConfig(withKey, AT_17DEC + 2 * HOUR + 50 * MIN)
  assert.deepEqual(w.told.filter(t => /rule switch the agents do not know/.test(t)), [], w.told.join('\n'))
})
