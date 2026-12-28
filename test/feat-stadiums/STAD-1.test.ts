// A bigger home stadium (FoxLeague's round robins with home and away): one match a payment, at FoxLeague's own price.

import test from 'node:test'
import assert from 'node:assert/strict'
import { describeAction, parseAction, type Action } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { TEST_SETTINGS } from '../fixtures.ts'
import { AWAY, BUY, HOME, NEXT, TERMS, detail, inHours, inSeason, quote } from './helpers.ts'

test('STAD-1 the action names one match and its seats, nothing else is accepted', () => {
  assert.deepEqual(parseAction({ ...BUY, reason: 'x' }), BUY)
  assert.throws(() => parseAction({ ...BUY, tournament_id: undefined }), /tournament_id/)
  for (const id of [undefined, '', 'short', 'has space in the id 1', 'x'.repeat(65), 'a"b"c"d"e"f', 60]) assert.throws(() => parseAction({ ...BUY, tournament_match_id: id }), /tournament_match_id/, String(id))
  for (const seats of [undefined, 0, 10_000, 25_000, 110_000, 20_000.5, '20000']) assert.throws(() => parseAction({ ...BUY, seats }), /seats/, String(seats))
  assert.equal(describeAction(BUY as Action), `buy a home stadium of 60,000 seats for match ${HOME} of T60`)
})

const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({
  settings: { ...TEST_SETTINGS, stadiumFoxsyPerWeek: 1000 }, now: new Date(), tournament: detail() as never, stadiumQuote: quote(), stadiumFoxsyThisWeek: 0, stadiumPaid: false, pendingShop: new Set(), ...more,
})
const judge = (more: Partial<RulesContext> = {}, a: object = BUY, s: AgentSnapshot = inSeason()) => checkAction(a as Action, s, ctx(more))

test('STAD-2 a booking that fits pays exactly the quote: a hundredth of the entry fee for each 10,000 seats more', () => {
  const v = judge()
  assert.equal(v.refusal, undefined)
  assert.equal(v.foxsy, wholeToAtomic(50))
  assert.deepEqual([v.facts.tournament_id, v.facts.tournament_match_id, v.facts.seats, v.facts.amount], [60, HOME, 60_000, 50])
  assert.equal(judge({ stadiumQuote: quote(100_000) }, { ...BUY, seats: 100_000 }).foxsy, wholeToAtomic(90))
  // No MetaStaking discount is taken on a stadium and an unread rate is no reason to refuse one.
  const s = inSeason()
  s.config = { ...s.config!, metastaking_discount: { live: true, live_from: null } }
  assert.equal(judge({}, BUY, s).foxsy, wholeToAtomic(50))
})

test('STAD-3 whatever cannot be read or does not fit is refused before a payment', () => {
  const refused = (why: RegExp, more: Partial<RulesContext> = {}, a: object = BUY, s: AgentSnapshot = inSeason()) => {
    const v = judge(more, a, s)
    assert.equal(v.ok, false, String(why))
    assert.match(v.refusal ?? '', why)
  }
  const at = (o: Parameters<typeof detail>[0]) => ({ tournament: detail(o) as never })
  refused(/T60 could not be read: not paying blind/, { tournament: null })
  refused(/T60 could not be read: not paying blind/, { tournament: undefined })
  refused(/T60 is played on neutral ground: it has no stadium to book/, at({ stadiums: null }))
  refused(/the stadium terms of T60 could not be read: not paying blind/, at({ stadiums: undefined }))
  refused(/the stadium terms of T60 could not be read: not paying blind/, at({ stadiums: { ...TERMS, step_price_foxsy: '10' } }))
  refused(/the stadium terms of T60 could not be read: not paying blind/, at({ stadiums: { ...TERMS, step_seats: 0 } }))
  refused(/FoxLeague's stadium booking is not open now/, at({ stadiums: { ...TERMS, booking_open: false } }))
  refused(/match Zz1234567890 is not in T60/, {}, { ...BUY, tournament_match_id: 'Zz1234567890' })
  refused(/is not a coming home match of yours: only the home team books its stadium/, {}, { ...BUY, tournament_match_id: AWAY })
  const unread = inSeason()
  unread.auth!.upcoming = null
  refused(/your coming matches could not be read: not paying blind/, {}, BUY, unread)
  refused(/its stadium is booked already \(40,000 seats\)/, at({ home: { stadium_seats: 40_000, stadium_booking_open: false } }))
  refused(/the stadium of match .* could not be read: not paying blind/, at({ home: { stadium_seats: undefined } }))
  refused(/FoxLeague takes no booking for match .* now/, at({ home: { stadium_booking_open: false } }))
  refused(/FoxLeague takes no booking for match .* now/, at({ home: { stadium_booking_open: undefined } }))
  refused(/20,000 to 40,000 seats/, at({ stadiums: { ...TERMS, max_seats: 40_000 } }))
  // The lock: a payment needs time to settle before FoxLeague's booking checks it.
  refused(/its lineups lock in 1 min/, {}, BUY, inSeason({ home: { strategy_locks_at: new Date(Date.now() + 90_000).toISOString() } }))
  refused(/its lineups are locked/, {}, BUY, inSeason({ home: { strategy_locks_at: inHours(-0.1) } }))
  refused(/its lineups are locked/, {}, BUY, inSeason({ home: { locked: true } }))
  refused(/its strategy lock could not be read: not paying blind/, {}, BUY, inSeason({ home: { strategy_locks_at: 'soon' } }))
  // The price: FoxLeague's quote and the terms on the tournament's page must say the same.
  refused(/the stadium quote could not be read: not paying blind/, { stadiumQuote: null })
  for (const q of [quote(60_000, 60), { ...quote(), total_foxsy: 500 }, { bookings: [], total_foxsy: 50 }, quote(60_000, 50, NEXT), quote(50_000, 50), { bookings: [...quote().bookings, ...quote().bookings], total_foxsy: 50 }]) refused(/the stadium quote does not match 60,000 seats at 10 FOXSY for each 10,000 above 10,000: not paying blind/, { stadiumQuote: q })
  refused(/a stadium payment is still waiting for FoxLeague's confirmation/, { pendingShop: new Set(['stadium']) })
  refused(/you already paid for the stadium of match/, { stadiumPaid: true })
  refused(/payment 90 FOXSY exceeds the per-action maximum 60/, { settings: { ...TEST_SETTINGS, stadiumFoxsyPerWeek: 1000, maxShopPaymentFoxsy: 60 }, stadiumQuote: quote(100_000) }, { ...BUY, seats: 100_000 })
})

test('STAD-4 the level holds what goes to stadiums in any 7 days and an unread count buys nothing', () => {
  const at = (perWeek: number, spent: number | undefined) => judge({ settings: { ...TEST_SETTINGS, stadiumFoxsyPerWeek: perWeek }, stadiumFoxsyThisWeek: spent }).refusal ?? ''
  assert.match(at(0, 0), /no bigger home stadium at this level \(Home stadiums a week is 0\)/)
  assert.match(at(1000, undefined), /what went to home stadiums this week could not be counted: not buying blind/)
  assert.match(at(100, 60), /100 FOXSY a week for home stadiums at this level: 60 spent in the last 7 days leave 40, this one costs 50/)
  assert.equal(at(100, 50), '')
})
