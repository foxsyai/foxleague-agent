// SQUAD-REPL-6 (with SQUAD-REPL-2, open since FoxLeague's #957 of 27 Dec 2026): the check of the agent's own open tournaments
// (src/snapshot/own-tournaments.ts) counted only the saved 18: with 8 of them injured it said NO LONGER FITS, so the plan
// was told to leave a tournament FoxLeague would field from the whole wallet. It asks every card of the wallet now, the
// ones FoxLeague would bring on at the start: in no auction, not injured, no ban, no transfer cooldown.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot, PlayerView } from '../../src/snapshot/snapshot.ts'
import { card, tournament } from '../fixtures.ts'
import { AFTER, LIVE, NONE, change, gone, spares, squad } from './squad.ts'

const H = 3600_000
const START = AFTER.getTime() + 10 * 24 * H
const iso = (ms: number) => new Date(ms).toISOString()

/** The agent's own round robin T7001, 10 days ahead, with 8 of the 18 injured past its start: 10 of them can play. */
function own(extra: PlayerView[], sw: unknown = LIVE, hurt = 8): AgentSnapshot {
  const s = squad(extra, sw)
  s.auth!.myTournaments = { active: [{ ...(tournament(7001, { format: 'round_robin', max_teams: 8, min_teams: 4, round_interval_minutes: 60, home_and_away: false, has_third_place_match: false, creator_user_id: s.profile!.id, starts_at: iso(START), deadline: iso(START - H), participant_count: 2 }) as { tournament: object }).tournament }], completed: [] } as never
  s.ownCreations = [7001]
  return change(s, [1, 2, 3, 4, 5, 6, 7, 8].slice(0, hurt), { injuredUntil: iso(START + 24 * H) })
}
const line = (s: AgentSnapshot) => renderDigest(s).split('\n').find(l => l.startsWith('Your own T7001')) ?? ''

test('SQUAD-REPL-6 a card outside the 18 is the eleventh: the tournament still fits', () => {
  for (const sw of [LIVE, NONE]) {
    assert.match(line(own(spares(1), sw)), /: still fits your squad and schedule/, String(sw))
    // A transfer cooldown that ends before the start holds nobody back then.
    assert.match(line(own(spares(1, { transferLockedUntil: iso(START - H) }), sw)), /: still fits your squad and schedule/)
  }
})

test('SQUAD-REPL-6 a card FoxLeague would not bring on at the start is not counted', () => {
  const out: [string, Partial<PlayerView>][] = [
    ['injured until', { injuredUntil: iso(START + H) }],
    ['suspended', { suspended: true }],
    ['suspended until', { suspendedUntil: iso(START + H) }],
    ['in a transfer cooldown until', { transferLockedUntil: iso(START + H) }],
    ['in an auction', { listed: true }],
  ]
  for (const [why, more] of out) {
    const l = line(own([card(101, 'MID', 'reserve', more)]))
    assert.match(l, /NO LONGER FITS: only 10 of your 19 can play at its start \(/, `${why}: ${l}`)
    assert.match(l, /and more; every card of your wallet counted\): FoxLeague forfeits a match with fewer than 11/, why)
    // The same card of the 18, two more of them hurt: it is named with its reason.
    const inside = own([], LIVE, 7)
    assert.match(line(change(inside, [9], more)), new RegExp(`only 10 of your 18 can play at its start \\(.*#9 ${why}`), why)
  }
  // One whose listing, injury or cooldown could not be read could be the eleventh: unknown, not a fit.
  for (const more of [{ listed: undefined as unknown as boolean }, { disciplineUnread: true }, { transferLockedUntil: 'unknown' }]) {
    assert.match(line(own([card(101, 'MID', 'reserve', more)])), /could not check whether it still fits \(.*#101/, JSON.stringify(more))
  }
})

test('SQUAD-REPL-6 with fewer than 18 cards outside auctions and a place of the 18 open it could not check, never "fits"', () => {
  const l = line(gone(own([], LIVE, 0), 14))
  assert.match(l, /could not check whether it still fits \(#14 of your 18 is in an auction or gone and only 17 of your cards are outside an auction .*: as it is now FoxLeague would forfeit its matches/)
  assert.doesNotMatch(l, /still fits your squad|NO LONGER FITS/)
  assert.match(line(gone(own(spares(1), LIVE, 0), 14)), /: still fits/, '18 cards outside auctions: FoxLeague fills the place')
  // Before the switch the plan saves another 18 in time (CARDS OF YOUR 18 NOT IN YOUR ROSTER): as before.
  assert.match(line(gone(own([], NONE, 0), 14)), /: still fits/)
})
