// CREATE-96 (the owner's rule, 22 Dec 2026): a public tournament the agent creates keeps its registration open at
// least 96 hours after the create runs: its deadline (the start less registration_closes_minutes_before) is 96 hours
// or more ahead. Its top then has a day at the create's value (its best XI OVR rounded up, CREATE-TOP) before the first
// step of WIDEN-TOP, 72 hours before the deadline. Before, only ORG-3 held it: a start 3 days ahead, so a deadline under
// 72 hours, where the ladder had no day at the base. ORG-3 stays as it is for a private tournament; the owner's own create
// (Telegram /do with an action) keeps FoxLeague's 2 hours. The snapshot offers no public start the rule refuses (as
// WEAR-1, WEAR-2 and WEAR-7 hold the offer to the create rule) and a refusal names the earliest start allowed.

import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import * as actions from '../../src/executor/actions.ts'
import { parseAction } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { actionDeadline } from '../../src/executor/deadlines.ts'
import { planLeadMs } from '../../src/executor/slots.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot } from '../fixtures.ts'

const MIN = 60_000
const H = 3600_000
const DAY = 86_400_000
const NOW = Date.parse('2026-12-22T12:00:00Z')
const minute = (t: number) => `${new Date(t).toISOString().slice(0, 16)}Z`
const cup = (start: number, more: Record<string, unknown> = {}) =>
  parseAction({ type: 'create_tournament', title: 'Winter Cup', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_at: minute(start), registration_closes_minutes_before: 60, round_interval_minutes: 30, ovr_max: 42, ...more })
const ctx = (now: number, more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(now), bestXiOvr: 41.5, ...more })

test('CREATE-96 the constant is 96 hours', () => {
  assert.equal((actions as Record<string, unknown>).PUBLIC_DEADLINE_MIN_MS, 96 * H)
})

test('CREATE-96 a public create whose registration closes exactly 96 hours after it passes; a minute sooner is refused with the earliest start named', () => {
  const s = snapshot()
  // Registration 60 minutes before the start: the start 97 hours ahead closes it 96 hours ahead.
  const ok = checkAction(cup(NOW + 97 * H), s, ctx(NOW))
  assert.equal(ok.ok, true, ok.refusal)
  const r = checkAction(cup(NOW + 97 * H - MIN), s, ctx(NOW))
  assert.equal(r.ok, false)
  assert.match(r.refusal!, /registration would close 2026-12-26 11:59 UTC, less than 96 hours from now: a public tournament this agent creates keeps registration open at least 96 hours, so the top of its range has a day before it may rise; with registration_closes_minutes_before 60 the earliest start allowed is starts_at 2026-12-26T13:00Z/)
  // A start past ORG-3's 3 days whose registration closes a day before it: still refused.
  assert.match(checkAction(cup(NOW + 100 * H, { registration_closes_minutes_before: 1440 }), s, ctx(NOW)).refusal!, /less than 96 hours from now[^;]*; with registration_closes_minutes_before 1440 the earliest start allowed is starts_at 2026-12-27T12:00Z/)
})

test('CREATE-96 unchanged: a private create keeps ORG-3\'s 3 days, the owner\'s own create FoxLeague\'s 2 hours', () => {
  const s = snapshot()
  const priv = checkAction(cup(NOW + 3 * DAY + MIN, { invite_user_ids: [201, 202], ovr_max: undefined }), s, ctx(NOW))
  assert.equal(priv.ok, true, priv.refusal)
  assert.match(checkAction(cup(NOW + 3 * DAY - MIN, { invite_user_ids: [201, 202], ovr_max: undefined }), s, ctx(NOW)).refusal!, /less than 3 days from now/)
  const owner = checkAction(cup(NOW + 3 * H, { ovr_max: undefined }), s, ctx(NOW, { byOwner: true }))
  assert.equal(owner.ok, true, owner.refusal)
})

test('CREATE-96 a taken time slot names a start the rule takes for this create', () => {
  const s = snapshot()
  const start = NOW + 97 * H
  // A tournament of another team on the start the plan picked.
  s.market.slots = [{ id: 880, title: 'Taken', start: start - H, end: start + 3 * H }]
  const r = checkAction(cup(start), s, ctx(NOW))
  assert.equal(r.ok, false)
  const named = r.refusal!.match(/starts_at (\d{4}-\d{2}-\d{2}T\d{2}:\d{2})Z/)
  assert.ok(named, r.refusal)
  const at = Date.parse(`${named[1]}:00Z`)
  s.market.slots = []
  const again = checkAction(cup(at), s, ctx(NOW))
  assert.equal(again.ok, true, `${named[1]}: ${again.refusal}`)
})

test('CREATE-96 the executor refuses a plan\'s public create whose registration closes sooner, before anything is paid', async () => {
  const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 41.5 }) } })
  const [r] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: cup(Date.now() + 80 * H), reason: '' }])
  assert.equal(r!.status, 'refused', r!.summary)
  assert.match(r!.summary, /less than 96 hours from now/)
})

test('CREATE-96 the plan schedules a public create early enough for its registration to stay open 96 hours', () => {
  const start = NOW + 10 * DAY
  const pub = actionDeadline(cup(start), snapshot())
  assert.equal(pub, start - 60 * MIN - 96 * H)
  const priv = actionDeadline(cup(start, { invite_user_ids: [201, 202], ovr_max: undefined }), snapshot())
  assert.equal(priv, start - 3 * DAY)
})

test('CREATE-96 the snapshot offers no start the rule refuses for a public create (registration_closes_minutes_before 60 or less)', () => {
  mock.timers.enable({ apis: ['Date'], now: NOW })
  let d: string
  try {
    const s = snapshot()
    const free = [{ first: NOW + 2 * H, last: NOW + 40 * DAY }]
    ;(s.market as { calendar?: unknown }).calendar = [{ format: 'round_robin', teams: 3, free }, { format: 'round_robin', teams: 8, free }, { format: 'groups_knockout', teams: 16, free }]
    s.market.slots = [{ id: 870, title: 'Later', start: NOW + 8 * DAY, end: NOW + 8 * DAY + 3 * H }]
    d = renderDigest(s, { tickMinutes: 60 })
  } finally {
    mock.timers.reset()
  }
  const latest = NOW + planLeadMs(60)
  const own = d.split('\n').find(l => l.startsWith('Your own starts for a new tournament')) ?? ''
  assert.match(own, /none before 2026-12-26T14:03Z: a public tournament keeps registration open at least 96 hours after its create, so each start listed takes registration_closes_minutes_before up to 60 \(a later close needs a later start\); a private one may start from 3 days ahead/, own)
  const gaps = d.split('\n').find(l => l.startsWith("Free for a new tournament's whole window")) ?? ''
  assert.match(gaps, /no start is given before 2026-12-26T14:03Z/, gaps)
  const offered = [...d.matchAll(/starts_at (?:from )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)/g)].map(m => Date.parse(m[1]!))
  assert.ok(offered.length >= 3, d)
  for (const t of offered) {
    // Run at the plan's latest moment, with registration 60 minutes before its start.
    const v = checkAction(cup(t, { max_teams: 3, min_teams: 3 }), snapshot(), ctx(latest))
    assert.doesNotMatch(v.refusal ?? '', /less than 96 hours|less than 3 days/, minute(t))
  }
})
