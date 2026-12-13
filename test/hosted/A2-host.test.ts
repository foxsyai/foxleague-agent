// A-2 of the Tier 5 plan (2026-12-12, sections 4.5, 5.1 and 5.10): one plan of a hosted team, end to end against a
// fake of FoxLeague's backend (its routes are stream A-3). The right to the agent is read again at plan time; the
// runs-less guard and the size guard stop a plan before the model is asked; a plan's proposals, refusals and AI usage
// go to the backend, never a transaction. The teams' plans are spread over the window by a hash of the team.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostMemory, nextPlanAt, planTeam, runDue, type HostDeps, type HostedBackend, type TeamState, type PlanReport, type UsageReport } from '../../src/hosted/host.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import type { Plan, PlanOutcome } from '../../src/strategist/strategist.ts'
import type { BudgetView } from '../../src/executor/budget.ts'
import type { Action } from '../../src/executor/actions.ts'
import { OTHER, snapshot } from '../fixtures.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { card } from '../fixtures.ts'

const NOW = new Date('2026-12-12T10:00:00Z')
const H = 3600_000
const ADDRESS = /erd1[02-9ac-hj-np-z]{58}/

const view = { gameDay: '2026-12-11', month: '2026-12', dailyCapUsd: 10, spentTodayUsd: 0, remainingTodayUsd: 10, monthlyBudgetUsd: 300, spentMonthUsd: 0, remainingMonthUsd: 300, setupBudgetUsd: 0, spentSetupUsd: 0, remainingSetupUsd: 0, dryRun: false } as unknown as BudgetView

function state(more: Partial<TeamState> = {}): TeamState {
  return { entitled: true, settings: { level: 'hunter' }, bands: {}, usage: { usd: 1.2, lastPlanAt: NOW.getTime() - 2 * H, periodEndsAt: NOW.getTime() + 20 * 24 * H }, view, history: [], ...more }
}

/** A world of fakes: what the backend was told, what the model was asked. */
function world(o: { team?: TeamState | null; actions?: Action[]; snapshotMore?: (s: ReturnType<typeof snapshot>) => void } = {}) {
  const reports: PlanReport[] = []
  const held: { userId: number; why: string }[] = []
  const asked: string[] = []
  const usages: { userId: number; u: UsageReport }[] = []
  const backend: HostedBackend = {
    team: async () => (o.team === undefined ? state() : o.team),
    usage: async (userId, u) => {
      usages.push({ userId, u })
      return 500 + usages.length
    },
    report: async (_userId, r) => {
      reports.push(r)
    },
    held: async (userId, why) => {
      held.push({ userId, why })
    },
  }
  const ends = new Date(NOW.getTime() + 3 * H)
  const deps: HostDeps = {
    backend,
    planner: {
      planFromRequest: async (request: string): Promise<{ plan: Plan; outcome: PlanOutcome }> => {
        asked.push(request)
        const plan: Plan = { summary: 'Bid on #4242.', actions: (o.actions ?? [{ type: 'bid', nonce: 4242, foxsy: 1000 }]).map(action => ({ action, reason: 'cheap' })), rejected: [], usage: { inputTokens: 30_000, outputTokens: 9_000, cacheReadTokens: 55_000, cacheWriteTokens: 0, usd: 0.0123, servedBy: HOSTED.model }, stopReason: 'tool_use' }
        return { plan, outcome: 'plan' }
      },
    },
    snapshot: async () => {
      const s = snapshot()
      s.takenAt = NOW.toISOString()
      s.market.auctions = [{ nft_nonce: 4242, name: 'Card', position: 'MID', rarity: 'Uncommon', level: 1, condition: 100, highest_bid: null, min_price: 1000, ends_at: ends.toISOString() }] as never
      o.snapshotMore?.(s)
      return s
    },
    rules: async (_s, a) => (a.type === 'bid' ? { priorBids: 0, cardLock: { until: null }, cardRarity: 'Uncommon', auction: { seller: OTHER, minPrice: wholeToAtomic(1000), highestBid: 0n, highestBidder: null, endsAt: ends } } : {}) as never,
    now: () => NOW,
    memory: hostMemory(),
  }
  return { deps, reports, held, asked, usages }
}

test('A2-7a an entitled team is planned and its proposals, refusals and AI usage go to the backend', async () => {
  const w = world({ actions: [{ type: 'bid', nonce: 4242, foxsy: 1000 }, { type: 'swap_egld_for_foxsy', foxsy: 500 }] })
  const out = await planTeam(w.deps, 77)
  assert.equal(out, 'planned')
  assert.equal(w.asked.length, 1)
  assert.doesNotMatch(w.asked[0]!, ADDRESS, 'no wallet address goes to the model')
  const r = w.reports[0]!
  assert.equal(r.summary, 'Bid on #4242.')
  assert.equal(r.proposals.length, 1)
  assert.equal(r.proposals[0]!.signed, true)
  assert.ok(r.proposals[0]!.expiresAt.getTime() <= NOW.getTime() + 3 * H - 5 * 60_000)
  assert.equal(r.refusals.length, 1)
  assert.match(r.refusals[0]!.refusal, /not an action of a team FoxLeague hosts/)
  assert.deepEqual(w.usages, [{ userId: 77, u: { kind: 'plan', model: HOSTED.model, effort: HOSTED.effort, inputTokens: 30_000, outputTokens: 9_000, cacheReadTokens: 55_000, cacheWriteTokens: 0, usd: 0.0123 } }])
  assert.equal(r.usageId, 501, 'the plan names the usage row recorded before it')
  assert.ok(r.requestTokens > 0 && r.requestTokens < 95_000)
})

test('A2-7b the right is read again at plan time: a team without it gets no plan', async () => {
  for (const team of [null, state({ entitled: false })]) {
    const w = world({ team })
    assert.equal(await planTeam(w.deps, 77), 'not entitled')
    assert.equal(w.asked.length, 0)
    assert.equal(w.reports.length, 0)
  }
})

test('A2-7c past $10 in the period the next plan waits 6 hours: the model is not asked and the backend is told why', async () => {
  const w = world({ team: state({ usage: { usd: 10.5, lastPlanAt: NOW.getTime() - 2 * H, periodEndsAt: NOW.getTime() + 20 * 24 * H } }) })
  assert.equal(await planTeam(w.deps, 77), 'held')
  assert.equal(w.asked.length, 0)
  assert.equal(w.reports.length, 0)
  assert.match(w.held[0]!.why, /one plan every 6 hours/)
  const due = world({ team: state({ usage: { usd: 10.5, lastPlanAt: NOW.getTime() - 6 * H, periodEndsAt: NOW.getTime() + 20 * 24 * H } }) })
  assert.equal(await planTeam(due.deps, 77), 'planned')
})

test('A2-7d a request over the hard size is never sent; settings naming a fixed value plan nothing', async () => {
  // Cards that are never left out (in the 18; a collector's reserves are, A2-6g).
  const w = world({ snapshotMore: s => s.players.push(...Array.from({ length: 1000 }, (_, i) => card(5000 + i, 'MID', 'bench', { name: `Collected card number ${i}` }))) })
  assert.equal(await planTeam(w.deps, 77), 'too large')
  assert.equal(w.asked.length, 0)
  assert.match(w.held[0]!.why, /not sent/)
  const bad = world({ team: state({ settings: { aiModel: 'claude-opus-5-5' } }) })
  assert.equal(await planTeam(bad.deps, 77), 'bad settings')
  assert.equal(bad.asked.length, 0)
  assert.match(bad.held[0]!.why, /aiModel is fixed for a team FoxLeague hosts/)
})

test('A2-7e plans are spread by team over the window, about 120 minutes apart, never outside it', () => {
  const window: [number, number] = [6, 22]
  const day = Date.parse('2026-12-12T00:00:00Z')
  const firsts = [1, 2, 3, 4, 5, 6, 7, 8].map(id => nextPlanAt(id, null, window, day))
  assert.ok(new Set(firsts).size > 4, 'teams start at different minutes')
  for (const t of firsts) {
    assert.ok(t >= day + 6 * H && t < day + 8 * H, new Date(t).toISOString())
  }
  for (const id of [1, 2, 3, 42, 1000]) {
    let last: number | null = null
    let at = day
    const plans: number[] = []
    while (at < day + 24 * H) {
      const next = nextPlanAt(id, last, window, at)
      if (next >= day + 24 * H) break
      plans.push(next)
      last = next
      at = next
    }
    assert.ok(plans.length >= 7 && plans.length <= 9, `${id}: ${plans.length} plans`)
    for (const p of plans) {
      const h = new Date(p).getUTCHours()
      assert.ok(h >= 6 && h < 22, `${id}: a plan at ${new Date(p).toISOString()}`)
    }
    for (let i = 1; i < plans.length; i++) {
      const gap = (plans[i]! - plans[i - 1]!) / 60_000
      assert.ok(gap >= HOSTED.tickMinutes - HOSTED.tickJitterMinutes && gap <= HOSTED.tickMinutes + HOSTED.tickJitterMinutes, `${id}: ${gap} minutes`)
    }
  }
})

test('A2-7f a plan run just after the window closed, a window moved or a night catch-up costs no day of plans; nothing plans outside the window (tier5-agent-2)', async () => {
  const day = Date.parse('2026-12-12T00:00:00Z')
  const iso = (t: number) => new Date(t).toISOString()
  // The last plan of 12 Dec was due 21:57 and ran on the host tick at 22:01: the next is in the window of 13 Dec.
  const late = nextPlanAt(77, day + 22 * H + 60_000, [6, 22], day + 22 * H + 120_000)
  assert.ok(late >= day + 30 * H && late < day + 32 * H, iso(late))
  // The host caught up at 03:00: the next is in the window of the same day.
  const night = nextPlanAt(77, day + 3 * H, [6, 22], day + 3 * H + 60_000)
  assert.ok(night >= day + 6 * H && night < day + 8 * H, iso(night))
  // The player moved the window start from 6 to 0 after a plan at 21:00: the next is on 13 Dec from 00:00.
  const moved = nextPlanAt(77, day + 21 * H, [0, 16], day + 21 * H + 60_000)
  assert.ok(moved >= day + 24 * H && moved < day + 26 * H, iso(moved))
  // A due time of a window already over (last plan 11:00, the host back at 23:30): nobody is planned outside the window.
  const w = world()
  const deps: HostDeps = { ...w.deps, now: () => new Date(day + 23.5 * H) }
  assert.deepEqual(await runDue(deps, [{ userId: 77, window: [6, 22], lastPlanAt: day + 11 * H }]), {})
  assert.equal(w.asked.length, 0)
  const due = nextPlanAt(77, day + 11 * H, [6, 22], day + 23.5 * H)
  assert.ok(due >= day + 30 * H && due < day + 32 * H, `the first plan of 13 Dec's window: ${iso(due)}`)
})

test('A2-7g an AI call that fails after the model answered is metered at once and not asked again on the next tick (tier5-agent-3)', async () => {
  const w = world()
  const deps: HostDeps = {
    ...w.deps,
    rules: async () => {
      throw new Error('HTTP 502 from GET /api/marketplace/listings')
    },
  }
  const team = { userId: 77, window: [6, 22] as [number, number], lastPlanAt: NOW.getTime() - 3 * H }
  assert.deepEqual(await runDue(deps, [team]), { 77: 'failed' })
  // The next host tick a few minutes later, with the same last plan from the backend (no plan row was written).
  assert.deepEqual(await runDue({ ...deps, now: () => new Date(NOW.getTime() + 5 * 60_000) }, [team]), {})
  assert.equal(w.asked.length, 1, 'the model is asked once: the failed plan waits for the schedule')
  assert.equal(w.usages.length, 1, 'the paid call reached the meter')
  assert.deepEqual(w.usages[0], { userId: 77, u: { kind: 'plan', model: HOSTED.model, effort: HOSTED.effort, inputTokens: 30_000, outputTokens: 9_000, cacheReadTokens: 55_000, cacheWriteTokens: 0, usd: 0.0123 } })
  assert.equal(w.reports.length, 0)
  // Two ticks later the schedule plans it again.
  assert.deepEqual(await runDue({ ...w.deps, now: () => new Date(NOW.getTime() + 2 * H + 15 * 60_000) }, [team]), { 77: 'planned' })
  assert.equal(w.asked.length, 2)
})

test('A2-7h usage the backend could not record is recorded on the next tick, and the team plans nothing until it is (tier5-agent-3)', async () => {
  const w = world()
  let down = true
  const backend: HostedBackend = {
    ...w.deps.backend,
    usage: async (userId, u) => {
      if (down) throw new Error('backend answered 503')
      return w.deps.backend.usage(userId, u)
    },
  }
  const deps: HostDeps = { ...w.deps, backend }
  assert.equal(await planTeam(deps, 77), 'planned')
  assert.equal(w.reports[0]!.usageId, null, 'the plan still reaches the player')
  assert.equal(w.usages.length, 0)
  // Still down two ticks later: the usage is not recorded, so no new plan is asked (unknown is not zero).
  const later = { ...deps, now: () => new Date(NOW.getTime() + 2 * H + 15 * 60_000) }
  assert.deepEqual(await runDue(later, [{ userId: 77, window: [6, 22], lastPlanAt: NOW.getTime() }]), { 77: 'held' })
  assert.equal(w.asked.length, 1)
  assert.match(w.held.at(-1)!.why, /AI usage of its last plan is not recorded yet/)
  // Back up: the next tick records it first (also for a team no longer listed), then plans by the schedule.
  down = false
  assert.deepEqual(await runDue(later, []), {})
  assert.equal(w.usages.length, 1)
  assert.equal(w.usages[0]!.u.usd, 0.0123)
  assert.deepEqual(await runDue(later, [{ userId: 77, window: [6, 22], lastPlanAt: NOW.getTime() }]), { 77: 'planned' })
  assert.equal(w.usages.length, 2)
  assert.equal(w.reports.at(-1)!.usageId, 502)
})

test('A2-9 a tick plans the teams that are due, one at a time; one team\'s failure stops no other', async () => {
  const w = world()
  let snapshots = 0
  const deps: HostDeps = {
    ...w.deps,
    snapshot: async (userId: number) => {
      snapshots++
      if (userId === 3) throw new Error('FoxLeague did not answer')
      return w.deps.snapshot(userId)
    },
  }
  const window: [number, number] = [6, 22]
  const teams = [
    { userId: 1, window, lastPlanAt: NOW.getTime() - 3 * H },
    { userId: 2, window, lastPlanAt: NOW.getTime() - 10 * 60_000 },
    { userId: 3, window, lastPlanAt: NOW.getTime() - 3 * H },
  ]
  const out = await runDue(deps, teams)
  assert.deepEqual(out, { 1: 'planned', 3: 'failed' })
  assert.equal(snapshots, 2, 'team 2 is not due')
  assert.match(w.held.find(h => h.userId === 3)!.why, /the plan failed: FoxLeague did not answer/)
})
