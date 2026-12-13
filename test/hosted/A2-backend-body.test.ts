// tier5-agent-14 (grand audit 2026-12-13, plan against build): the host's reports count FOXSY in atomic units, an
// expiry as a time and the AI cost in USD; FoxLeague's backend (next-foxleague backend/src/routes/agent_host.rs,
// PlanBody, NewProposal, UsageBody) takes whole FOXSY, minutes from the post and micro-USD. The bodies the host sends
// are pinned by test/hosted/backend-bodies.json, which the backend's tests parse with its own types. A proposal the
// backend would refuse refuses the whole plan there, so it is left out here with its reason instead.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { PlanReport, UsageReport } from '../../src/hosted/host.ts'
import type { Proposal } from '../../src/hosted/proposals.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'

const NOW = new Date('2026-12-12T10:00:00Z')
const MIN = 60_000
const fixture = JSON.parse(readFileSync(new URL('./backend-bodies.json', import.meta.url), 'utf8')) as { plan: unknown; usage: unknown }

function proposal(more: Partial<Proposal> & Pick<Proposal, 'action'>): Proposal {
  return { reason: 'r', signed: false, uses: null, priceFoxsy: 0n, usd: 0, category: 'play', createdAt: NOW, expiresAt: new Date(NOW.getTime() + 240 * MIN), expiry: 'two ticks', urgent: false, ...more }
}

function report(proposals: Proposal[]): PlanReport {
  return { at: NOW, outcome: 'plan', summary: 'Bid on #4242, train, a new shape.', proposals, refusals: [], usageId: 501, requestTokens: 80_000, overShare: false }
}

const usage: UsageReport = { kind: 'plan', model: HOSTED.model, effort: HOSTED.effort, inputTokens: 30_000, outputTokens: 9_000, cacheReadTokens: 55_000, cacheWriteTokens: 0, usd: 0.0123006 }

const bodies = () => import('../../src/hosted/backend-body.ts').catch(() => null)

test('A2-10a the plan and usage bodies are in the backend\'s units and names: whole FOXSY, minutes, micro-USD (tier5-agent-14)', async () => {
  const m = await bodies()
  assert.ok(m, 'the host builds the backend\'s bodies (src/hosted/backend-body.ts)')
  const { body, left } = m.planBody(77, report([
    proposal({ action: { type: 'bid', nonce: 4242, foxsy: 1000 }, reason: 'cheap Uncommon', signed: true, priceFoxsy: wholeToAtomic(1000), usd: 2.25, expiresAt: new Date(NOW.getTime() + 55 * MIN + 30_000), expiry: 'deadline' }),
    proposal({ action: { type: 'train', player_nonce: 12, attribute: 'defense' }, reason: '  bench GK needs defense ', uses: 'training_slot' }),
    proposal({ action: { type: 'set_formation', formation: '4-4-2o' }, reason: '   ' }),
    // Ends 50 seconds after the post: the backend refuses under a minute, and with it the whole plan.
    proposal({ action: { type: 'set_formation', formation: '4-3-3' }, expiresAt: new Date(NOW.getTime() + 50_000) }),
  ]), NOW)
  assert.deepEqual(JSON.parse(JSON.stringify(body)), fixture.plan)
  assert.deepEqual(left.map(l => [l.action.type, l.why]), [['set_formation', 'it ends within a minute of the post: the backend takes 1 minute to 48 hours']])
  assert.deepEqual(m.usageBody(77, usage), fixture.usage, 'micro-USD rounded up: the meter never counts less than was spent')
})

test('A2-10b what the backend would refuse stays out with its reason; an unknown cost is never metered as zero (tier5-agent-14)', async () => {
  const m = await bodies()
  assert.ok(m)
  // At most 20 proposals a plan (PLAN_PROPOSALS_MAX).
  const many = m.planBody(77, report(Array.from({ length: 21 }, () => proposal({ action: { type: 'set_formation', formation: '4-4-2o' } }))), NOW)
  assert.equal(many.body.proposals.length, 20)
  assert.deepEqual(many.left.map(l => l.why), ['a plan carries at most 20 proposals'])
  // A reason the backend takes: 1 to 1,000 characters.
  const long = m.planBody(77, report([proposal({ action: { type: 'set_formation', formation: '4-4-2o' }, reason: 'x'.repeat(1_200) })]), NOW)
  assert.equal([...long.body.proposals[0]!.reason].length, 1_000)
  // A proposal never outlives 48 hours there; a shorter end is the careful side.
  const far = m.planBody(77, report([proposal({ action: { type: 'set_formation', formation: '4-4-2o' }, expiresAt: new Date(NOW.getTime() + 72 * 60 * MIN) })]), NOW)
  assert.equal(far.body.proposals[0]!.expires_in_minutes, 48 * 60)
  // A price of a part of a FOXSY is rounded up: the fresh check holds the transaction to at most the price.
  const part = m.planBody(77, report([proposal({ action: { type: 'bid', nonce: 1, foxsy: 10 }, signed: true, priceFoxsy: wholeToAtomic(10) + 1n })]), NOW)
  assert.equal(part.body.proposals[0]!.price_foxsy, 11)
  // A free move with a price, or a paid kind the backend does not take: never sent.
  const odd = m.planBody(77, report([
    proposal({ action: { type: 'set_formation', formation: '4-4-2o' }, priceFoxsy: 5n }),
    proposal({ action: { type: 'play_match', match_type: 'ranked' }, signed: true, priceFoxsy: wholeToAtomic(100) }),
  ]), NOW)
  assert.equal(odd.body.proposals.length, 0)
  assert.deepEqual(odd.left.map(l => l.why), ['a free move names no price', 'play_match is never a paid proposal of the backend'])
  // An AI cost that is no number is no zero: nothing is recorded, and the host keeps the usage to record later.
  assert.throws(() => m.usageBody(77, { ...usage, usd: Number.NaN }), /unknown/)
})
