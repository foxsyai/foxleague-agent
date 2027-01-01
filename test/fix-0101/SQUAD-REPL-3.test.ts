// SQUAD-REPL-3 (with SQUAD-REPL-2): the count of the eleven FoxLeague would field at a lock (rules.ts elevenAtLock, which
// the 1v1 gate, the 1v1 strength and the checks around a waiting 1v1 read) took a listed starter as if it played and a
// starter gone from the roster as a shirt nobody wears. While `squad_replacement` is live each is replaced, a listed one
// as an injured one is, as long as 18 cards of the wallet are outside auctions; below that the match is forfeited, even
// when 11 could play. FoxLeague's own-session roster leaves a card in an auction out (INT-1), so a card of the 18 that
// is missing there is counted the same way. Before the switch and with it unreadable: as before.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { elevenAtLock, elevenFor1v1 } from '../../src/executor/rules.ts'
import type { Action } from '../../src/executor/actions.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { card } from '../fixtures.ts'
import { AFTER, NONE, change, flat, gone, list, fuse, said, spares, squad, waiting } from './squad.ts'

const lock = (s: AgentSnapshot) => elevenAtLock(s, AFTER)
const SAVED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const TIRED = { condition: 20 }
/** The two ways the agent sees a card of its 18 in an auction: FoxLeague's fallback roster marks it, its own leaves it out. */
const AWAY: [string, (s: AgentSnapshot, ...n: number[]) => AgentSnapshot][] = [
  ['listed', (s, ...n) => change(s, n, { listed: true })],
  ['gone from the roster', gone],
]

test('SQUAD-REPL-3 a starter in an auction or gone gives its shirt to the best card of its line, bench first on a tie', () => {
  for (const [why, away] of AWAY) {
    const one = lock(away(squad(spares(1)), 2))
    assert.deepEqual([one.eleven[1], one.fit], [13, 11], `${why}: the first bench defender`)
    const better = lock(away(squad([card(101, 'DEF', 'reserve', flat(25))]), 2))
    assert.deepEqual([better.eleven[1], better.fit], [101, 11], `${why}: a better defender of the wallet`)
    const keeper = lock(away(squad([...spares(1), card(200, 'GK', 'reserve', flat(25))]), 1))
    assert.deepEqual([keeper.eleven[0], keeper.fit], [200, 11], `${why}: a keeper for the goal`)
  }
})

test('SQUAD-REPL-3 a listed starter\'s shirt comes after the tired ones and takes any card at once, as an injured one\'s', () => {
  // KEEPER-1's case: #6 tired, of the bench only the keeper and one midfielder fit; the spare is tired.
  const s = change(change(squad(spares(1, TIRED)), [2], { listed: true }), [6, 13, 14, 16, 17, 18], TIRED)
  assert.deepEqual([lock(s).eleven[1], lock(s).eleven[5], lock(s).fit], [12, 15, 11])
})

test('SQUAD-REPL-3 with fewer than 18 cards outside auctions the match is a forfeit, even when 11 could play', () => {
  for (const [why, away] of AWAY) {
    assert.equal(lock(away(squad([]), 2)).fit, 0, `${why}: a starter`)
    assert.equal(lock(away(squad([]), 14)).fit, 0, `${why}: a substitute`)
    assert.match(String(lock(away(squad([]), 14)).short), /only 17 of your cards are outside an auction/, why)
    // A spare in an auction does not count toward the 18 either.
    assert.equal(lock(change(away(squad(spares(1)), 14), [101], { listed: true })).fit, 0, why)
  }
  // Tired and injured cards and cards in a transfer cooldown count toward the 18 (FoxLeague's manual).
  assert.equal(lock(change(squad(spares(1, TIRED)), [14], { listed: true })).fit, 11)
  // An 18 that is whole needs no replacement: nothing is forfeited, whatever the spares do.
  assert.deepEqual([lock(change(squad(spares(3)), [101, 102, 103], { listed: true })).fit, lock(squad([])).fit], [11, 11])
})

test('SQUAD-REPL-3 a starter whose listing could not be read counts as one that does not play', () => {
  const unread = { listed: undefined as unknown as boolean }
  assert.equal(lock(change(squad(spares(1)), [2], unread)).eleven[1], 13)
  assert.equal(lock(change(squad([]), [2], unread)).fit, 0)
})

test('SQUAD-REPL-3 a formation the agent does not know: the shirt of a card that is gone takes the best card left', () => {
  const s = gone(squad(spares(1)), 2)
  s.team!.formation = '3-5-2'
  assert.equal(lock(s).fit, 11)
})

test('SQUAD-REPL-3 the 1v1 strength is the eleven that would play', () => {
  // #2 is three times as strong as the bench defender that would take its shirt.
  const strong = () => change(change(squad(spares(1)), [2], flat(60)), [13, 14], flat(10))
  const want = 10 * 140 + 70
  for (const [why, away] of AWAY) {
    const of = elevenFor1v1(away(strong(), 2), AFTER)
    assert.equal(of.strength, want, why)
    assert.ok(!of.lineup!.includes(2) && of.lineup!.includes(13), why)
  }
  // A forfeit is no strength at all, and it is said why.
  const short = elevenFor1v1(change(change(squad([]), [2], flat(60)), [2], { listed: true }), AFTER)
  assert.equal(short.strength, 0)
  assert.match(short.note, /FoxLeague would forfeit/)
})

test('SQUAD-REPL-3 while our 1v1 waits the shirt of the card in an auction counts: the last fit cover is not tired, listed or fused', () => {
  const train = { type: 'train', player_nonce: 101, attribute: 'defense' } as Action
  const rival = { waitingRivals: new Map([[950, { elo: 900, strength: 400 }]]) }
  const HELD = /your 1v1 T950 waits for its opponent: after this .* only 10 match-fit players/
  for (const [why, away] of AWAY) {
    // The bench is tired, so #101 alone can take the shirt of #2.
    const s = () => waiting(away(change(change(squad(spares(6, TIRED)), [12, 13, 14, 15, 16, 17, 18], TIRED), [101], { condition: 32 }), 2))
    assert.match(said(train, s(), rival), HELD, `${why}: a training that takes it under 30`)
    assert.match(said(list(101), change(s(), [101], flat(10))), HELD, why)
    assert.match(said(fuse(101, 102, 103), s()), HELD, why)
    assert.equal(said(train, change(s(), [102], { condition: 100 }), rival), 'ok', `${why}: another fit card covers it`)
  }
})

test('SQUAD-REPL-3 while our 1v1 waits a card of the 18 leaves it only with 11 match-fit cards after it', () => {
  // The bench is tired: nobody can take a starter's shirt.
  const s = () => waiting(change(change(squad(spares(3, TIRED)), [12, 13, 14, 15, 16, 17, 18], TIRED), [2], flat(10)))
  assert.match(said(list(2), s()), /T950 waits for its opponent: after this listing only 10 match-fit players/)
  assert.match(said(fuse(2, 101, 102), s()), /T950 waits for its opponent: after this fusion only 10 match-fit players/)
  // A fusion that leaves 17 cards outside auctions: a forfeit by the count, not by the eleven.
  assert.match(said(fuse(14, 101, 102), waiting(squad(spares(2)))), /your 1v1 T950 waits for its opponent: after this fusion FoxLeague would forfeit it: .*only 17 of your cards/)
})

test('SQUAD-REPL-3 before the switch and with it unreadable the count is as before', () => {
  for (const sw of [NONE, { live: false, live_from: null }, { live: false, live_from: '2027-01-02T14:00:00Z' }, { live: 'yes' }]) {
    const as = (s: AgentSnapshot) => [lock(s).eleven, lock(s).fit]
    assert.deepEqual(as(change(squad([], sw), [2], { listed: true })), [SAVED, 11], 'every 1v1 is refused before this count (squadLegal)')
    assert.deepEqual(as(gone(squad([], sw), 2)), [SAVED, 10])
    assert.deepEqual(as(change(squad([], sw), [14], { listed: true })), [SAVED, 11])
    assert.equal(elevenFor1v1(gone(squad([], sw), 2), AFTER).strength, 1400)
  }
})
