// A-2 of the Tier 5 plan (2026-12-12, sections 5.4 and 5.5; "Not built tonight" item 2 of the night's choices): the
// free moves of a hosted team. The player approves a free proposal (or auto-approve does); on the host's next tick the
// runner reads a fresh snapshot, checks the move again by the same rules and runs it through the team's hosted client,
// then reports the outcome to the backend. Every move names its approved proposal in `x-agent-proposal-id`: the backend
// refuses a move of the agent token without it (audit finding tier5-agent-10). A move with no approved proposal is never
// attempted; a proposal is never run twice; a paid move, a move that uses a good the player bought and anything that
// is not a free move never run. No wallet, key or signing module is loaded (A2-1 walks src/hosted).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostTick, loadMemory, type HostWorld } from '../../src/hosted/process.ts'
import { HostBackendClient } from '../../src/hosted/backend.ts'
import { hostedFoxLeague, teamWallet } from '../../src/hosted/fox.ts'
import { PROPOSAL_HEADER } from '../../src/hosted/runner.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { Store } from '../../src/store/db.ts'
import { lastMatchStarts } from '../../src/executor/match-starts.ts'
import type { Action } from '../../src/executor/actions.ts'
import type { Plan, PlanOutcome } from '../../src/strategist/strategist.ts'
import { ADDR, OTHER } from '../fixtures.ts'
import { BASE, SERVICE_TOKEN, fakeBackend, fakeChain, withFake, type FakeTeam, type FakeWorld, type Sent } from './fake-backend.ts'

const NOW = new Date('2026-12-12T10:00:00Z')

/** The fixture's eleven (4-4-2) with its second forward swapped for the bench's first: a lineup the rules take. */
const SWAP: Action = { type: 'set_lineup', lineup: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 17], substitutes: [12, 13, 14, 15, 16, 11, 18] }

/** An approved free proposal as the backend lists it in the entitlements. */
function approved(id: number, action: unknown, more: Record<string, unknown> = {}) {
  return { id, plan_id: 800, action, reason: 'test', paid: false, price_foxsy: 0, urgent: false, state: 'approved', created_at: NOW.toISOString(), expires_at: new Date(Date.now() + 3600_000).toISOString(), decided_at: NOW.toISOString(), tx_hash: null, refusal: null, ...more }
}

/** A host world on the fake, with every team planned a moment ago (no plan is due: the runner alone acts). */
function worldOf(fake: FakeWorld, store = new Store('', ':memory:'), actions: Action[] = []) {
  const asked: string[] = []
  const logs: string[] = []
  const memory = loadMemory(store)
  for (const t of fake.teams) if (!memory.askedAt.has(t.user_id)) memory.askedAt.set(t.user_id, NOW.getTime())
  const w: HostWorld = {
    backend: new HostBackendClient({ baseUrl: BASE, serviceToken: SERVICE_TOKEN }),
    foxleagueUrl: BASE,
    chain: fakeChain,
    planner: {
      planFromRequest: async (request: string): Promise<{ plan: Plan; outcome: PlanOutcome }> => {
        asked.push(request)
        return { plan: { summary: 'Swap a forward.', actions: actions.map(action => ({ action, reason: 'test' })), rejected: [], usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0.01, servedBy: HOSTED.model }, stopReason: 'tool_use' }, outcome: 'plan' }
      },
    },
    store,
    memory,
    now: () => NOW,
    log: line => logs.push(line),
  }
  return { w, store, logs, asked }
}

/** The moves sent to FoxLeague (anything but a read, off the host's own routes). */
const moves = (fake: FakeWorld): Sent[] => fake.sent.filter(s => s.method !== 'GET' && !s.url.pathname.startsWith('/api/agent/host/'))
const outcomes = (fake: FakeWorld) => fake.sent.filter(s => /^\/api\/agent\/host\/proposals\/\d+\/outcome$/.test(s.url.pathname)).map(s => ({ id: Number(s.url.pathname.split('/')[5]), ...(s.body as { outcome: string; refusal: string | null }) }))

function team(more: Partial<FakeTeam> = {}): FakeTeam {
  return { user_id: 1, wallet: ADDR, ...more }
}

test('A2-12a an approved free move runs through the team\'s own token with its proposal id, and its outcome goes to the backend', async () => {
  const fake = fakeBackend([team({ approved: [approved(41, SWAP)] }), { user_id: 2, wallet: OTHER }])
  const { w, store } = worldOf(fake)
  await withFake(fake, () => hostTick(w))
  const sent = moves(fake)
  assert.deepEqual(sent.map(s => `${s.method} ${s.url.pathname}`), ['POST /api/teams/lineup'])
  assert.equal(sent[0]!.headers.authorization, 'Bearer fla_team1')
  assert.equal(sent[0]!.headers[PROPOSAL_HEADER], '41')
  assert.deepEqual((sent[0]!.body as { lineup: number[] }).lineup, (SWAP as { lineup: number[] }).lineup)
  assert.deepEqual(outcomes(fake), [{ id: 41, outcome: 'done', refusal: null }])
  const row = store.activityOf(1, ['set_lineup'], new Date(0))[0]
  assert.equal(row?.status, 'confirmed')
  assert.match(row!.summary, /^lineup 1,2,3,4,5,6,7,8,9,10,17 .*: saved/)
})

test('A2-12b with no approved proposal no move is attempted, and the hosted client refuses a move that names no proposal before sending it', async () => {
  // The plan proposes the same free move and the team has auto-approve on: the backend approves it, the host does not.
  const fake = fakeBackend([team({ auto_free: true })])
  const store = new Store('', ':memory:')
  const { w, asked } = worldOf(fake, store, [SWAP])
  w.memory.askedAt.clear()
  await withFake(fake, () => hostTick(w))
  assert.equal(asked.length, 1, 'the plan was made')
  assert.equal(fake.calls('POST /api/agent/host/plans').length, 1)
  assert.deepEqual(moves(fake), [], 'nothing is moved before the backend lists an approved proposal')
  assert.deepEqual(outcomes(fake), [])
  // The client of the team's reads cannot move anything: no request leaves it.
  const before = fake.sent.length
  const fox = hostedFoxLeague({ baseUrl: BASE, token: () => 'fla_team1' })
  await withFake(fake, async () => {
    await assert.rejects(fox.setLineup(teamWallet(ADDR), [1], []), /approved proposal/)
    await assert.rejects(fox.train(teamWallet(ADDR), 1, 'speed'), /approved proposal/)
  })
  assert.equal(fake.sent.length, before)
})

test('A2-12c a move the fresh check refuses is not sent; the refusal goes to the backend in the rules\' own words', async () => {
  const fake = fakeBackend([team({ approved: [approved(42, { type: 'set_formation', formation: '4-4-2' })] })])
  const { w } = worldOf(fake)
  await withFake(fake, () => hostTick(w))
  assert.deepEqual(moves(fake), [])
  const out = outcomes(fake)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.outcome, 'refused')
  assert.match(out[0]!.refusal!, /already 4-4-2/)
})

test('A2-12d a paid proposal, a move that is not free, an action that does not parse and a move that uses a bought good never run', async () => {
  // Five free sessions used today and one paid slot banked: the next session would use the slot the player bought.
  const shop = { xp_booster_active: false, xp_booster_expires_at: null, common_pack_remaining_this_week: 2, training: { daily_free: 5, premium_cap: 10, used_today: 5, premium_used_today: 0, slots_banked: 1 } }
  const fake = fakeBackend([team({
    shop,
    approved: [
      approved(51, SWAP, { paid: true, price_foxsy: 100 }),
      approved(52, { type: 'buy', product: 'condition_recovery', player_nonces: [1] }),
      approved(53, { type: 'train', player_nonce: 1, attribute: 'warp' }),
      approved(54, { type: 'train', player_nonce: 12, attribute: 'speed' }),
    ],
  })])
  const { w } = worldOf(fake)
  await withFake(fake, () => hostTick(w))
  assert.deepEqual(moves(fake), [], 'nothing moved')
  const out = new Map(outcomes(fake).map(o => [o.id, o]))
  assert.equal(out.has(51), false, 'a paid proposal is the player\'s signature, never the runner\'s: no outcome either')
  assert.equal(out.get(52)?.outcome, 'refused')
  assert.match(out.get(52)!.refusal!, /not a free move/)
  assert.equal(out.get(53)?.outcome, 'refused')
  assert.match(out.get(53)!.refusal!, /attribute/)
  assert.equal(out.get(54)?.outcome, 'refused')
  assert.match(out.get(54)!.refusal!, /bought/)
})

test('A2-12e a proposal is never run twice: an outcome the backend missed is reported again, a run cut off is not repeated', async () => {
  const fake = fakeBackend([team({ approved: [approved(61, SWAP)] })])
  let down = true
  fake.routes.set('POST /api/agent/host/proposals/61/outcome', () => (down ? { status: 503, body: { success: false, error: 'busy' } } : { body: { success: true, data: { id: 61, state: 'done' } } }))
  const store = new Store('', ':memory:')
  await withFake(fake, () => hostTick(worldOf(fake, store).w))
  assert.equal(moves(fake).length, 1)
  down = false
  // The next tick (the backend still lists it as approved): the outcome again, never the move.
  await withFake(fake, () => hostTick(worldOf(fake, store).w))
  assert.equal(moves(fake).length, 1, 'not moved again')
  const sentOutcomes = fake.calls('POST /api/agent/host/proposals/61/outcome').map(s => s.body as { outcome: string })
  assert.deepEqual(sentOutcomes.map(o => o.outcome), ['done', 'done'])
  // A run that began and never ended (the host stopped mid-move): unknown is not "not run", so it is never run again.
  const cut = fakeBackend([team({ approved: [approved(62, SWAP)] })])
  const torn = new Store('', ':memory:')
  torn.setKv('hosted_runs', JSON.stringify({ 62: { state: 'running', presses: 0, at: NOW.getTime() } }))
  await withFake(cut, () => hostTick(worldOf(cut, torn).w))
  assert.deepEqual(moves(cut), [])
  const o = outcomes(cut)
  assert.equal(o[0]?.outcome, 'refused')
  assert.match(o[0]!.refusal!, /unknown/)
})

test('A2-12f busy match servers: the start stays approved and is pressed again on the next ticks, refused after the third press', async () => {
  const fake = fakeBackend([team({ approved: [approved(71, { type: 'play_match', match_type: 'casual' })] })])
  fake.routes.set('POST /api/matches/play', () => ({ status: 503, body: { success: false, error: 'Servers are busy, try again in a minute.' } }))
  const store = new Store('', ':memory:')
  for (let i = 1; i <= 2; i++) {
    await withFake(fake, () => hostTick(worldOf(fake, store).w))
    assert.equal(fake.calls('POST /api/matches/play').length, i)
    assert.deepEqual(outcomes(fake), [], 'no outcome while it may still start')
  }
  await withFake(fake, () => hostTick(worldOf(fake, store).w))
  assert.equal(fake.calls('POST /api/matches/play').length, 3)
  const o = outcomes(fake)
  assert.equal(o[0]?.outcome, 'refused')
  assert.match(o[0]!.refusal!, /busy/)
  assert.ok(fake.calls('POST /api/matches/play').every(s => s.headers[PROPOSAL_HEADER] === '71'))
  assert.equal(lastMatchStarts(store, 1, new Date()).match, null, 'no start counted: none happened')
})

test('A2-12g a start whose answer was lost: the active match read back says; when it cannot be read the start counts as one and is reported, never pressed again', async () => {
  const fake = fakeBackend([team({ approved: [approved(72, { type: 'play_match', match_type: 'casual' })] })])
  fake.routes.set('POST /api/matches/play', () => ({ status: 502, body: { error: 'bad gateway' } }))
  // No match before the press (the snapshot reads it too); the one the lost answer started after it.
  fake.routes.set('GET /api/matches/active', () => ({ body: { success: true, data: fake.calls('POST /api/matches/play').length ? { match_id: 5002, status: 'pending', created_at: new Date().toISOString() } : null } }))
  const store = new Store('', ':memory:')
  await withFake(fake, () => hostTick(worldOf(fake, store).w))
  assert.deepEqual(outcomes(fake).map(o => o.outcome), ['done'])
  assert.match(store.activityOf(1, ['play_match'], new Date(0))[0]!.summary, /match #5002 started \(casual\).*read back/)
  // The read-back fails too: it may have started, so it counts as a start and is reported as not done for sure.
  const lost = fakeBackend([team({ approved: [approved(73, { type: 'play_match', match_type: 'casual' })] })])
  lost.routes.set('POST /api/matches/play', () => ({ status: 502, body: { error: 'bad gateway' } }))
  lost.routes.set('GET /api/matches/active', () => (lost.calls('POST /api/matches/play').length ? { status: 500, body: { success: false, error: 'down' } } : { body: { success: true, data: null } }))
  const s2 = new Store('', ':memory:')
  await withFake(lost, () => hostTick(worldOf(lost, s2).w))
  const o = outcomes(lost)
  assert.equal(o[0]?.outcome, 'refused')
  assert.match(o[0]!.refusal!, /may have started/)
  assert.notEqual(lastMatchStarts(s2, 1, new Date()).match, null, 'unknown is not none: the cooldown counts it')
  await withFake(lost, () => hostTick(worldOf(lost, s2).w))
  assert.equal(lost.calls('POST /api/matches/play').length, 1, 'never pressed again')
})

test('A2-12h a casual test: its eleven saved, the game started, the team\'s own put back, every move naming the same proposal', async () => {
  const testXi = { formation: '4-3-3', lineup: [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 17], substitutes: [12, 13, 14, 15, 16, 9, 18] }
  const fake = fakeBackend([team({ approved: [approved(81, { type: 'play_match', match_type: 'casual', test: testXi })] })])
  const { w } = worldOf(fake)
  await withFake(fake, () => hostTick(w))
  const sent = moves(fake)
  assert.deepEqual(sent.map(s => s.url.pathname), ['/api/teams/lineup', '/api/matches/play', '/api/teams/lineup'])
  assert.ok(sent.every(s => s.headers[PROPOSAL_HEADER] === '81'))
  assert.equal((sent[0]!.body as { formation: string }).formation, '4-3-3')
  assert.equal((sent[2]!.body as { formation: string }).formation, '4-4-2', 'the team\'s own formation put back')
  assert.deepEqual(outcomes(fake).map(o => o.outcome), ['done'])
})

test('A2-12i one team\'s failed run stops neither the other teams\' moves nor the plans', async () => {
  const fake = fakeBackend([team({ approved: [approved(91, SWAP)], tokenRefused: true }), { user_id: 2, wallet: OTHER, approved: [approved(92, SWAP)] }])
  const { w } = worldOf(fake)
  await withFake(fake, () => hostTick(w))
  assert.deepEqual(moves(fake).filter(s => s.headers.authorization === 'Bearer fla_team2').map(s => s.headers[PROPOSAL_HEADER]), ['92'])
  assert.deepEqual(outcomes(fake).map(o => [o.id, o.outcome]), [[92, 'done']], 'team 1 keeps its proposal approved: its snapshot could not be read')
})
