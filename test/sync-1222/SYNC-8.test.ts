// SYNC-8: FoxLeague's manual of 22 Dec 2026 (main 09ebb534b, #939). The agents' copy was FoxLeague's of 21 Dec
// (21b8219ca); 4 pages of FoxLeague's manual changed, 3 of them among the 16 the agents take in (players, marketplace,
// Champions FoxLeague; the glossary is left out). The rule that changed (owner of FoxLeague, 2026-12-21, Decisions D4): a
// card's OVR is the exact average of its seven stats, shown with one decimal (376 / 7 reads 53.7), the same number on
// every page; before, the server rounded it down (53) and the page to the nearest (54). A team's OVR (the best XI OVR an
// OVR range is checked against, the eleven that played, the five stars) is the average over the exact card values, one
// decimal, half up: up to 0.86 higher than the average of cards rounded down. Range bounds stay whole numbers.
//   SYNC8-1  the agents' manual, its page record and the route record are FoxLeague's main of 22 Dec; every page is
//            decided. Three route shapes changed: a sale's `overall_exact` (recent sales), the pre-match card's
//            `overall` with one decimal (the answer to a match start) and the fusion preview's `ovr` with one decimal.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'

// ---- SYNC8-1 ----

test('SYNC8-1 the agents\' manual and the route record are FoxLeague\'s main of 22 Dec (09ebb534b); every page is decided', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at 09ebb534b 2026-12-22\./)
  // A card's OVR with one decimal, the same number on every page; the best XI OVR over the exact card values.
  assert.match(manual, /Every player shows an \*\*OVR\*\* number: the average of their seven stats, with one decimal, for example \*\*53\.7\*\*\. It is the same number on every page/)
  assert.match(manual, /One point gained or lost on any stat moves it by about 0\.14, so you see every change\./)
  assert.match(manual, /right now, taken from the exact average of each card and shown with one decimal:/)
  // A sale's OVR is the card's when it was sold, one decimal; an older sale keeps its whole number.
  assert.match(manual, /The OVR of a sale is the card's OVR when it was sold, with one decimal; a sale recorded before sales kept the decimal shows a whole number\./)
  // The pots panel of a Champions FoxLeague edition (a display, no rule).
  assert.match(manual, /Tap a team in the pots panel: its 8 league opponents light up in the pots and its 8 league games are listed under them\./)
  assert.deepEqual(undecidedPages(['getting-started/players.md', 'mechanics/marketplace.mdx', 'mechanics/champions-foxleague.mdx', 'reference/glossary.md']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(record.synced, '09ebb534b 2026-12-22')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, '09ebb534b 2026-12-22')
  assert.equal(Object.keys(shapes.routes).length, 56, 'no route the agent calls came or went')
})
