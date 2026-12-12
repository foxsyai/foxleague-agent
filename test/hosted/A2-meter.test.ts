// A-2 of the Tier 5 plan (2026-12-12, section 4.5): the runs-less guard. The tick is fixed, so a normal team never meets
// it; it catches a huge snapshot, retries or a bug. Past $10 of AI in a paid period a team gets one plan every 6 hours
// and no chat until the period renews; past $15 no plan at all. An AI spend that cannot be read is no spend: no plan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SLOW_PLAN_HOURS, bandsOf, planGate } from '../../src/hosted/meter.ts'

const NOW = Date.parse('2026-12-12T10:00:00Z')
const H = 3600_000
const END = NOW + 10 * 24 * H

test('A2-5a under $10 in the period: the plan runs on its tick and chat is open', () => {
  const g = planGate({ usd: 9.99, lastPlanAt: NOW - 2 * H, periodEndsAt: END }, {}, NOW)
  assert.deepEqual(g, { plan: true, chat: true })
})

test('A2-5b past $10 the next plan waits 6 hours from the last one, and chat closes', () => {
  assert.equal(SLOW_PLAN_HOURS, 6)
  const early = planGate({ usd: 10.01, lastPlanAt: NOW - 2 * H, periodEndsAt: END }, {}, NOW)
  assert.equal(early.plan, false)
  assert.equal(early.chat, false)
  assert.equal(early.nextPlanAt, NOW + 4 * H)
  assert.match(early.why ?? '', /past \$10\.00 of AI this period: one plan every 6 hours/)
  const due = planGate({ usd: 12, lastPlanAt: NOW - 6 * H, periodEndsAt: END }, {}, NOW)
  assert.equal(due.plan, true)
  assert.equal(due.chat, false)
  // At exactly the band the guard holds already: the careful side.
  assert.equal(planGate({ usd: 10, lastPlanAt: NOW - H, periodEndsAt: END }, {}, NOW).plan, false)
})

test('A2-5c past $15 no plan and no chat until the period renews', () => {
  const g = planGate({ usd: 15, lastPlanAt: NOW - 7 * H, periodEndsAt: END }, {}, NOW)
  assert.equal(g.plan, false)
  assert.equal(g.chat, false)
  assert.equal(g.nextPlanAt, END)
  assert.match(g.why ?? '', /past \$15\.00 of AI this period: no plan until it renews/)
})

test('A2-5d an AI spend that cannot be read gives no plan (unknown is not zero)', () => {
  for (const usd of [null, Number.NaN, -1, Number.POSITIVE_INFINITY]) {
    const g = planGate({ usd, lastPlanAt: null, periodEndsAt: END }, {}, NOW)
    assert.equal(g.plan, false, String(usd))
    assert.equal(g.chat, false)
    assert.match(g.why ?? '', /could not be read/)
  }
})

test('A2-5e the bands are FoxLeague\'s Admin values when they make sense, $10 and $15 otherwise', () => {
  assert.deepEqual(bandsOf({}), { slowAfterUsd: 10, stopAfterUsd: 15 })
  assert.deepEqual(bandsOf({ slowAfterUsd: 8, stopAfterUsd: 12 }), { slowAfterUsd: 8, stopAfterUsd: 12 })
  for (const junk of [{ slowAfterUsd: 20, stopAfterUsd: 12 }, { slowAfterUsd: '8', stopAfterUsd: 12 }, { slowAfterUsd: -1, stopAfterUsd: 15 }, { slowAfterUsd: 10, stopAfterUsd: 1e9 }, { slowAfterUsd: Number.NaN }]) {
    assert.deepEqual(bandsOf(junk as never), { slowAfterUsd: 10, stopAfterUsd: 15 }, JSON.stringify(junk))
  }
  const g = planGate({ usd: 9, lastPlanAt: NOW - H, periodEndsAt: END }, { slowAfterUsd: 8, stopAfterUsd: 12 }, NOW)
  assert.equal(g.plan, false)
  assert.equal(g.nextPlanAt, NOW + 5 * H)
})
