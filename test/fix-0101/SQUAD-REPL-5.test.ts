// SQUAD-REPL-5 (with SQUAD-REPL-2): the plan was told that a card of its 18 in an auction or gone forfeits the next match
// that locks, and the instructions that a card to list or fuse must be outside the lineup and bench. Since FoxLeague's
// `squad_replacement` is live the first is so only with fewer than 18 cards outside auctions and the second is no rule any
// more. The two capital lines say what happens now, how many cards are outside auctions and that no entry, invitation or
// challenge runs while the card is in the saved 18. Before the switch and with it unreadable the lines stay as they were.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import { LIVE, NONE, change, gone, spares, squad } from './squad.ts'

const line = (s: AgentSnapshot, head: string) => renderDigest(s).split('\n').find(l => l.trimStart().startsWith(head)) ?? ''
const LISTED = 'LISTED IN YOUR 18: '
const GONE = 'CARDS OF YOUR 18 NOT IN YOUR ROSTER: '

test('SQUAD-REPL-5 a listed card of the 18: replaced at each lock while 18 cards are outside auctions, a forfeit below that', () => {
  const l = line(change(squad(spares(2)), [14], { listed: true }), LISTED)
  assert.match(l, /^LISTED IN YOUR 18: #14: a card in an auction does not play; FoxLeague puts your best available card in its place at each tournament or 1v1 lock while 18 of your cards are outside auctions \(19 now\) and forfeits the match \(3-0, the full K lost\) below that; /)
  assert.match(l, /no match, 1v1, entry, invitation or challenge runs while it is in your saved 18: set_lineup \(or set_formation with lineup and substitutes\) saves an 18 without it first$/)
  const two = line(change(squad(spares(2)), [2, 14], { listed: true }), LISTED)
  assert.match(two, /^LISTED IN YOUR 18: #2, #14: .* in their place .*\(18 now\).* while they are in your saved 18: .* saves an 18 without them first$/)
  const short = line(change(squad([]), [14], { listed: true }), LISTED)
  assert.match(short, /; FoxLeague forfeits \(3-0, the full K lost\) each tournament or 1v1 match of yours that locks now: #14 of your 18 is in an auction or gone and only 17 of your cards are outside an auction/)
  assert.doesNotMatch(short, /puts your best available card/)
  for (const t of [l, two, short]) assert.doesNotMatch(t, /\u2014|,\s+(and|or)\b|\bbots?\b/i)
})

test('SQUAD-REPL-5 a card of the 18 gone from the roster is told the same way, a card gone for good filled within seconds', () => {
  const l = line(gone(squad(spares(2)), 4), GONE)
  assert.match(l, /^CARDS OF YOUR 18 NOT IN YOUR ROSTER: #4: sold, sent away, fused or in an auction \(the contract holds a card in an auction, so FoxLeague leaves it out of your roster\); FoxLeague puts your best available card in its place while 18 of your cards are outside auctions \(19 now\): at each tournament or 1v1 lock for a card in an auction, for good within seconds for one that is gone while your team has a place in a tournament or 1v1; below that it forfeits the match \(3-0, the full K lost\); /)
  assert.match(l, /no match, 1v1, entry, invitation or challenge runs while it is in your saved 18: .* saves an 18 without it first$/)
  const short = line(gone(squad([]), 4), GONE)
  assert.match(short, /FoxLeague forfeits \(3-0, the full K lost\) each tournament or 1v1 match of yours that locks now: #4 of your 18 is in an auction or gone and only 17 of your cards are outside an auction/)
  for (const t of [l, short]) assert.doesNotMatch(t, /\u2014|,\s+(and|or)\b|\bbots?\b/i)
  // Every card in the roster and none in an auction: neither line.
  const whole = renderDigest(squad(spares(2)))
  assert.ok(!whole.includes(LISTED) && !whole.includes(GONE))
})

test('SQUAD-REPL-5 before the switch and with it unreadable both lines stay as they were', () => {
  for (const sw of [NONE, { live: false, live_from: '2027-01-02T14:00:00Z' }, { live: 1 }]) {
    assert.match(line(change(squad(spares(2), sw), [14], { listed: true }), LISTED), /a card in an auction does not play, and FoxLeague forfeits \(3-0, the full K lost\) your next tournament or 1v1 match whose lineup locks with it in your 18; no match, 1v1 or entry runs until /)
    assert.match(line(gone(squad(spares(2), sw), 4), GONE), /sold, sent away or in an auction .*; FoxLeague forfeits \(3-0, the full K lost\) your next tournament or 1v1 match whose lineup locks with it in your 18; no match, 1v1 or entry runs until /)
  }
  assert.ok(!renderDigest(squad(spares(2), LIVE)).includes('Rule switch squad_replacement'))
})

test('SQUAD-REPL-5 the instructions no longer demand that a card to list or fuse is outside the lineup and bench', () => {
  const prompt = SYSTEM_PROMPT.replace(/\s+/g, ' ')
  assert.doesNotMatch(prompt, /must be outside the lineup and bench|demands that the inputs are outside the lineup and bench/)
  assert.match(prompt, /Selling \(list_card\): .*at least 18 cards must remain outside auctions \(a card of your lineup or bench may be listed too: .*save an 18 without it before any match, entry, invitation or challenge/)
  assert.match(prompt, /The executor also demands that at least 18 cards remain, 18 without the new card when an input is in your lineup or bench/)
})
