// BAN24-1: a yellow card ban made by a match that kicks off from 29 Dec 2026, 18:00 UTC lasts 24 hours, not 48, and a
// match exactly 24 hours later is missed too (FoxLeague #983 and #991, `card_bans.rs` hours_for_kickoff and
// past_the_hours: `suspended_until` is one minute after the hours). FoxLeague serves the pair as
// `card_bans.ban_min_hours_next` and `ban_min_hours_next_live_from`; its `ban_min_hours` gives the hours of a match that
// kicks off now, so 24 since that evening. The plan's "Cards and injuries" line knew the first pair only: it said that a
// match exactly 24 hours later is played and gave a match before that evening 24 hours.
//   BAN24-1  the line gives the rule in force with its moment, the one before only while a kickoff can still fall under
//            it; an older answer reads as before; a pair that cannot be read is said to be unread, never guessed.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot } from '../fixtures.ts'

/** FoxLeague's card_bans as mainnet serves it on 31 Dec 2026 (GET /api/config). */
const NOW = { live: true, live_from: '2026-11-13T14:00:00Z', yellow_cards_per_ban: 3, ban_min_hours: 24, ban_min_hours_live_from: '2026-12-25T14:00:00Z', ban_min_hours_next: 24, ban_min_hours_next_live_from: '2026-12-29T18:00:00Z', injury_chance_bp_full_condition: 100, injury_chance_bp_condition_floor: 300, injury_days_out: [3, 9, 27] }
const line = (bans: Record<string, unknown>, at = '2026-12-31T12:00:00Z'): string => {
  const s = snapshot()
  s.takenAt = at
  s.config!.card_bans = { ...NOW, ...bans } as never
  return /tournament match(.*?); an injured card plays no match/.exec(renderDigest(s).split('\n').find(l => l.startsWith('Cards and injuries:')) ?? '')?.[1] ?? 'no line'
}
const UNREAD = '; how long a ban lasts at least could not be read'
const BEFORE = { ban_min_hours: 48 }

test('BAN24-1 once the moment has passed the line gives the 24 hours and says that a match exactly 24 hours later is missed', () => {
  assert.equal(line({}), '; a ban made by a match that kicks off from 2026-12-29T18:00:00Z also lasts more than 24 hours from that kickoff: the card misses every such match that kicks off until then, one exactly 24 hours later too; a ban made by an earlier match keeps the time its card shows')
  // Read at the moment itself.
  assert.match(line({}, '2026-12-29T18:00:00Z'), /more than 24 hours/)
})

test('BAN24-1 before the moment the line gives both rules with their moments', () => {
  assert.equal(line(BEFORE, '2026-12-28T12:00:00Z'), '; a ban made by a match that kicks off from 2026-12-25T14:00:00Z also lasts at least 48 hours from that kickoff: the card misses every such match that kicks off before then (one exactly 48 hours later is played); made by a match that kicks off from 2026-12-29T18:00:00Z it lasts more than 24 hours and one exactly 24 hours later is missed too')
})

test('BAN24-1 an older answer and a second moment switched off read as before', () => {
  const first = '; a ban made by a match that kicks off from 2026-12-25T14:00:00Z also lasts at least 48 hours from that kickoff: the card misses every such match that kicks off before then (one exactly 48 hours later is played)'
  assert.equal(line({ ...BEFORE, ban_min_hours_next: undefined, ban_min_hours_next_live_from: undefined }), first)
  assert.equal(line({ ...BEFORE, ban_min_hours_next: null, ban_min_hours_next_live_from: null }), first)
  // The rule off (0 hours or no first moment switches both off): one match, no time.
  assert.equal(line({ ban_min_hours: 0 }), '')
  assert.equal(line({ ban_min_hours_live_from: null }), '')
})

test('BAN24-1 a second rule that cannot be read is said to be unread, never guessed', () => {
  for (const bad of [
    { ban_min_hours_next: undefined }, { ban_min_hours_next: null }, { ban_min_hours_next: 'soon' }, { ban_min_hours_next: 24.5 }, { ban_min_hours_next: 0 }, { ban_min_hours_next: -1 },
    { ban_min_hours_next_live_from: undefined }, { ban_min_hours_next_live_from: null }, { ban_min_hours_next_live_from: 'soon' }, { ban_min_hours_next_live_from: 1767031200 },
    { ban_min_hours: undefined }, { ban_min_hours_live_from: 'soon' },
  ]) assert.equal(line(bad), UNREAD, JSON.stringify(bad))
})
