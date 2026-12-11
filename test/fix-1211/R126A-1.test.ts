// R126A-1 (low, seen while fixing R125B-1 on PR #126; wording only, no money): lineupPositionsOk (rules.ts) walks the
// 11 slots of a formation and looks each starter up in the wallet. A lineup shorter than 11 (none saved or a short
// one) ran past its end and was told "#undefined is not in the wallet": in the snapshot's misfit line ("LINEUP DOES NOT
// FIT 4-4-2 (#undefined is not in the wallet): ..."), in the refusal of set_formation without a lineup (the saved
// eleven checked against the new formation) and, for an action that reaches the rules without parseAction, in the
// refusal of set_lineup, set_formation with a lineup and a casual test. Now the words name how many of the 11 starters
// the lineup holds. Only the words change: each caller refuses exactly where it refused before, at no cost (no FOXSY,
// the same category) while squadLegal still stops a short eleven at its own length check first.
// R126A1-1 to R126A1-4 failed on 2466da8; R126A1-5 and R126A1-6 are guards (they passed there too).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAction, type Action } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext, type Verdict } from '../../src/executor/rules.ts'
import { CALENDAR_SHAPES } from '../../src/snapshot/calendar.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN

// The fixture's squad: 4-4-2, 1 GK, 2-5 DEF, 6-9 MID, 10-11 FWD; bench 12 GK, 13-14 DEF, 15-16 MID, 17-18 FWD.
// 4-4-2o has the slots of 4-4-2, so the first 10 starters fit it and only the 11th slot is left empty.
const TEN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const BENCH = [12, 13, 14, 15, 16, 17, 18]
const holds = (n: number) => `the lineup holds ${n} of 11 starters`
const misfitLine = (formation: string, why: string) =>
  `LINEUP DOES NOT FIT ${formation} (${why}): no match, entry or 1v1 runs until set_formation with lineup and substitutes (or set_lineup) saves one that fits`
const NOTHING_SAVED = 'your team has no saved eleven and bench (set_lineup or set_formation with lineup and substitutes saves an 18; the squad check and the schedule rule need them)'

const ctx = (): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date() })
/** The fixture with the given eleven and bench saved, every card still in the wallet. */
function saved(lineup: number[], substitutes: number[] = BENCH): AgentSnapshot {
  const s = snapshot()
  s.team = { ...s.team!, lineup, substitutes }
  s.players = s.players.map(({ slot: _slot, ...p }) => {
    const at = lineup.indexOf(p.nonce)
    return at >= 0 ? { ...p, role: 'starter' as const, slot: at } : { ...p, role: substitutes.includes(p.nonce) ? ('bench' as const) : ('reserve' as const) }
  })
  return s
}
const misfits = (d: string) => d.split('\n').filter(l => l.startsWith('LINEUP DOES NOT FIT'))
/** Refused as before: no FOXSY, the play category, the reason in the given words and never "undefined". */
function refusedWith(v: Verdict, words: string): void {
  assert.equal(v.ok, false, `allowed: ${JSON.stringify(v.facts)}`)
  assert.equal(v.foxsy, 0n)
  assert.equal(v.category, 'play')
  assert.equal(v.refusal, words)
  assert.doesNotMatch(v.refusal!, /undefined/)
}
const clean = (text: string) => assert.doesNotMatch(text, /\u2014|\bbots?\b|, (?:and|or) /i, text)

test('R126A1-1 the digest with no eleven and no bench saved names an empty lineup, never "#undefined", next to the words of R125B-1', () => {
  const s = saved([], [])
  // The agent's own planning snapshot, FoxLeague's calendar free: the starts line of R125B-1 is written too.
  s.agent = { ...s.agent, index: 1 }
  s.market.calendar = CALENDAR_SHAPES.map(c => ({ ...c, free: [{ first: ceilMin(Date.now() + H), last: Date.now() + 40 * DAY }] }))
  const d = renderDigest(s)
  assert.doesNotMatch(d, /undefined/, misfits(d).join('\n'))
  assert.deepEqual(misfits(d), [misfitLine('4-4-2', holds(0))])
  assert.ok(d.includes(NOTHING_SAVED), 'the starts line of R125B-1 still says nothing is saved and what saves it')
  clean(misfits(d).join('\n'))
  // A bench saved without an eleven reads the same.
  assert.deepEqual(misfits(renderDigest(saved([]))), [misfitLine('4-4-2', holds(0))])
})

test('R126A1-2 the digest with a short eleven saved (10 starters in their slots) says it holds 10 of 11', () => {
  const d = renderDigest(saved(TEN))
  assert.doesNotMatch(d, /undefined/, misfits(d).join('\n'))
  assert.deepEqual(misfits(d), [misfitLine('4-4-2', holds(10))])
})

test('R126A1-3 set_formation without a lineup, the saved eleven empty or short: refused as before, the reason names how many it holds', async () => {
  refusedWith(checkAction({ type: 'set_formation', formation: '4-3-3' }, saved([], []), ctx()), `4-3-3 needs a lineup that fits it (${holds(0)}): send set_formation with lineup and substitutes in its slot order`)
  refusedWith(checkAction({ type: 'set_formation', formation: '4-4-2o' }, saved(TEN), ctx()), `4-4-2o needs a lineup that fits it (${holds(10)}): send set_formation with lineup and substitutes in its slot order`)
  // The action the plan can send (parseAction takes a formation alone), through the executor: refused, nothing sent.
  assert.deepEqual(parseAction({ type: 'set_formation', formation: '4-3-3' }), { type: 'set_formation', formation: '4-3-3' })
  const { exec, agent } = setup({ fox: { setFormation: async () => assert.fail('a refused formation is never sent'), setLineup: async () => assert.fail('no lineup is sent') } })
  const [r] = await exec.run(agent(), dryWallet, saved([], []), [{ action: { type: 'set_formation', formation: '4-3-3' }, reason: '' }])
  assert.equal(r!.status, 'refused', r!.summary)
  assert.doesNotMatch(r!.summary, /undefined/, r!.summary)
  assert.ok(r!.summary.includes(holds(0)), r!.summary)
})

test('R126A1-4 set_lineup, set_formation with a lineup and a casual test sent short: parseAction refuses them and the rules refuse them as before in words without "undefined"', () => {
  const short: Action[] = [
    { type: 'set_lineup', lineup: TEN, substitutes: BENCH },
    { type: 'set_formation', formation: '4-4-2o', lineup: TEN, substitutes: BENCH },
    { type: 'play_match', match_type: 'casual', test: { formation: '4-4-2', lineup: TEN, substitutes: BENCH } },
  ]
  for (const a of short) {
    assert.throws(() => parseAction(a), /lineup must be a list of 11\.\.11 card nonces/, `the plan cannot send ${a.type} short`)
    refusedWith(checkAction(a, snapshot(), ctx()), holds(10))
  }
  refusedWith(checkAction({ type: 'set_lineup', lineup: [], substitutes: BENCH }, snapshot(), ctx()), holds(0))
})

test('R126A1-5 guard: squadLegal stops an empty or short saved eleven at its own length check, in its own words', () => {
  for (const s of [saved([], []), saved([]), saved(TEN)]) refusedWith(checkAction({ type: 'play_match', match_type: 'ranked' }, s, ctx()), 'lineup does not have 11 players')
})

test('R126A1-6 guard: a full eleven that does not fit, a card gone or a short eleven that goes wrong before its end keep their words', () => {
  // A full eleven against 4-3-3: slot 8 wants a FWD, #9 is a MID.
  const slot8 = 'slot 8 of 4-3-3 wants a FWD, #9 is a MID'
  const in433 = snapshot()
  in433.team!.formation = '4-3-3'
  assert.deepEqual(misfits(renderDigest(in433)), [misfitLine('4-3-3', slot8)])
  refusedWith(checkAction({ type: 'play_match', match_type: 'ranked' }, in433, ctx()), `the saved lineup does not fit the formation 4-3-3 (${slot8}): save one that fits first (set_lineup or set_formation with lineup and substitutes)`)
  refusedWith(checkAction({ type: 'set_formation', formation: '4-3-3' }, snapshot(), ctx()), `4-3-3 needs a lineup that fits it (${slot8}): send set_formation with lineup and substitutes in its slot order`)
  refusedWith(checkAction({ type: 'set_lineup', lineup: [2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11], substitutes: BENCH }, snapshot(), ctx()), 'slot 0 of 4-4-2 wants a GK, #2 is a DEF')
  // A starter gone from the wallet, the eleven full or short: still named by its number.
  const gone = saved([...TEN, 99])
  refusedWith(checkAction({ type: 'set_formation', formation: '4-4-2o' }, gone, ctx()), '4-4-2o needs a lineup that fits it (#99 is not in the wallet): send set_formation with lineup and substitutes in its slot order')
  assert.deepEqual(misfits(renderDigest(gone)), [misfitLine('4-4-2', '#99 is not in the wallet')])
  refusedWith(checkAction({ type: 'set_formation', formation: '4-4-2o' }, saved([1, 2, 3, 99]), ctx()), '4-4-2o needs a lineup that fits it (#99 is not in the wallet): send set_formation with lineup and substitutes in its slot order')
  // A short eleven with a starter out of place before its end: the slot is named, as before.
  refusedWith(checkAction({ type: 'set_formation', formation: '4-3-3' }, saved(TEN), ctx()), `4-3-3 needs a lineup that fits it (${slot8}): send set_formation with lineup and substitutes in its slot order`)
  // An unknown formation is named before any count.
  refusedWith(checkAction({ type: 'set_lineup', lineup: TEN, substitutes: BENCH }, (() => { const s = snapshot(); s.team!.formation = '9-9-9'; return s })(), ctx()), 'unknown formation 9-9-9')
})
