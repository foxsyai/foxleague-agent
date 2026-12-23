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
//   SYNC8-2  our eleven's OVR today (the open challenge's 10 percent test, in the unit of FoxLeague's range) took each
//            starter's card OVR rounded down, as FoxLeague's `models::card_ovr` did; FoxLeague no longer rounds it, so
//            the eleven read up to 0.86 below the unit its range top is measured in and an open challenge within
//            10 percent was refused. It is the exact average now, never rounded before the eleven is averaged.
//   SYNC8-3  an auction line gave the card's OVR rounded to a whole number (Math.round): 53.7 read 54, the number
//            neither FoxLeague's server nor its pages show now. It gives the average with one decimal, as FoxLeague does.
//   SYNC8-4  the fusion that mints: FoxLeague's preview of the new card serves its OVR with one decimal; the agent
//            named the card's OVR only for a whole number, so a plan lost the OVR of the card it fuses into. It names
//            the decimal now (a value that is no OVR on FoxLeague's scale of 0 to 100 is still left out).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'
import { checkAction, elevenOvrToday, type RulesContext } from '../../src/executor/rules.ts'
import { parseAction } from '../../src/executor/actions.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { TEST_SETTINGS, snapshot } from '../fixtures.ts'
import { fuse, prepared, spares } from '../foxleague-1113/mint-fixture.ts'

const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(), ...more })
const why = (a: unknown, more: Partial<RulesContext> = {}, s = snapshot()): string => {
  const v = checkAction(a as never, s, ctx(more))
  return v.ok ? '' : (v as { refusal: string }).refusal
}
const near = (a: number | null, b: number, what: string) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`)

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

// ---- SYNC8-2 ----

/** The fixture's snapshot with every starter at these synced stats in all (seven stats added up) and this condition. */
function eleven(total: number, condition = 100): AgentSnapshot {
  const s = snapshot()
  for (const n of s.team!.lineup) Object.assign(s.players.find(p => p.nonce === n)!, { syncedTotal: total, condition })
  return s
}

test('SYNC8-2 our eleven\'s OVR today takes each starter\'s exact card OVR, as FoxLeague\'s since 22 Dec, never one rounded down first', () => {
  // FoxLeague's own vector of the player report (backend/src/card_ovr_vectors.json): stats adding up to 376 read 53.7.
  near(elevenOvrToday(eleven(376)), 376 / 7, 'eleven cards of 53.71 at full condition')
  near(elevenOvrToday(eleven(376, 80)), (376 / 7) * 0.9, 'and at condition 80 (90 percent)')
  // An open challenge's top is held to 10 percent above our eleven today. Eleven starters of 153 (21.86; rounded down
  // 21) at full condition and a best XI OVR of 23.6, so the top is 24: within 10 percent of 21.86 (24.04), not of 21 (23.1).
  const s = eleven(153)
  const open = parseAction({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: null, deadline_minutes: 120, ovr_min: 21, ovr_max: 24 })
  assert.equal(why(open, { bestXiOvr: 23.6 }, s), '')
  const d = renderDigest(Object.assign(s, { auth: { ...s.auth!, bestXiOvr: 23.6 } }))
  assert.match(d, /your eleven today: OVR 21\.9 at today's condition, within 10 percent of the top/)
  // Unknown stays unknown: a starter whose stats could not be read leaves the eleven unread, as before (R54A-2).
  const unread = eleven(153)
  unread.players.find(p => p.nonce === unread.team!.lineup[3])!.syncedTotal = Number.NaN
  assert.equal(elevenOvrToday(unread), null)
})

// ---- SYNC8-3 ----

const listing = (nonce: number, stats: unknown[]) => {
  const [speed, accuracy, defense, power, control, vision, stamina] = stats
  return {
    nft_nonce: nonce, owner_address: 'erd1seller', name: 'Card', position: 'MID', rarity: 'Uncommon', level: 1, speed, accuracy, defense, power, control, vision, stamina,
    condition: 100, is_auction: true, min_price: 500, highest_bid: null, ends_at: new Date(Date.now() + 5 * 3_600_000).toISOString(), transferred_at: null, transfer_cooldown_hours: 0, injured_until: null, bans_pending: 0, ban_yellow_cards: 0,
  }
}

test('SYNC8-3 an auction line gives the card\'s OVR as FoxLeague shows it since 22 Dec: the average of its seven stats with one decimal', () => {
  const s = snapshot()
  s.market.auctions = [
    listing(9101, [54, 54, 54, 54, 54, 53, 53]),
    listing(9102, [53, 53, 53, 53, 53, 52, 52]),
    listing(9103, [21, 21, 21, 21, 21, 21, 20]),
    listing(9104, [54, 54, 54, 54, 54, 54, 54]),
    listing(9105, [54, 54, 54, 54, 54, 54, undefined]),
  ] as never
  const d = renderDigest(s)
  // FoxLeague's vectors (backend/src/card_ovr_vectors.json): rounded to a whole number these read 54, 53 and 21.
  assert.match(d, /#9101 Card MID Uncommon lvl 1 OVR 53\.7 cond 100 /)
  assert.match(d, /#9102 Card MID Uncommon lvl 1 OVR 52\.7 cond 100 /)
  assert.match(d, /#9103 Card MID Uncommon lvl 1 OVR 20\.9 cond 100 /)
  assert.match(d, /#9104 Card MID Uncommon lvl 1 OVR 54 cond 100 /, 'a whole average stays the number it is')
  assert.match(d, /#9105 Card MID Uncommon lvl 1 OVR unknown cond 100 /, 'a stat FoxLeague left out leaves the OVR unknown')
})

// ---- SYNC8-4 ----

test('SYNC8-4 a fusion FoxLeague prepared names the OVR of its new card with one decimal, as FoxLeague\'s preview serves it since 22 Dec', () => {
  const notes = (ovr: unknown): string => {
    const p = prepared()
    ;(p.preview as { ovr: unknown }).ovr = ovr
    const v = checkAction(fuse, spares(), { settings: { ...TEST_SETTINGS }, now: new Date(), canFuse: null, fusionPool: 0, fusionPrepared: p as RulesContext['fusionPrepared'] })
    assert.equal(v.ok, true, v.ok ? '' : (v as { refusal: string }).refusal)
    return v.notes.join('; ')
  }
  assert.match(notes(36.4), /a new Uncommon MID, OVR 36\.4 \(speed 36, /)
  assert.match(notes(36), /a new Uncommon MID, OVR 36 \(speed 36, /, 'a whole OVR as before')
  // A value that is no OVR is never printed: the card is named without it, the fusion is still the one planned.
  for (const bad of ['36.4', Number.NaN, -1, 1e9, null]) {
    const text = notes(bad)
    assert.match(text, /2 cards fewer, a new Uncommon MID in their place/, String(bad))
    assert.doesNotMatch(text, /OVR/, String(bad))
  }
})
