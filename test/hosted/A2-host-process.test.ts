// A-2 of the Tier 5 plan (2026-12-12, sections 5.1, 5.10 and 5.12; "Not built tonight" item 1 of the night's
// choices): the host process. It reads its environment (FoxLeague's backend, the service token, the Anthropic key, the
// observing squad) and refuses to start without one, naming the variable and never a value. Each tick it asks the
// backend which teams have the agent, mints each team's agent token, reads each snapshot with that token (the public
// reads shared between the teams of the tick), runs the existing runDue and planTeam, and posts the plan and the AI usage
// to the host's routes. A failure for one team never stops the others; what it remembers survives a restart.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { readHostEnv, HostEnvError, hostTick, loadMemory, type HostWorld } from '../../src/hosted/process.ts'
import { HostBackendClient, HostBackendError } from '../../src/hosted/backend.ts'
import { hostMemory } from '../../src/hosted/host.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { Store } from '../../src/store/db.ts'
import type { Plan, PlanOutcome } from '../../src/strategist/strategist.ts'
import type { Action } from '../../src/executor/actions.ts'
import { ADDR, OTHER, STRANGER } from '../fixtures.ts'
import { BASE, SERVICE_TOKEN, fakeBackend, fakeChain, withFake, type FakeWorld } from './fake-backend.ts'

const NOW = new Date('2026-12-12T10:00:00Z')
const H = 3600_000

const ENV = {
  AGENT_HOST_FOXLEAGUE_URL: 'http://backend:8080',
  AGENT_SERVICE_TOKEN: 'a-service-token-value-of-forty-characters!!',
  ANTHROPIC_API_KEY: 'test-only-anthropic-key-value',
  AGENT_HOST_GATEWAY_URL: 'http://squad:8079',
}

test('A2-11a the host refuses to start without each variable, naming it and never a value', () => {
  const values = Object.values(ENV)
  const quiet = (e: unknown, name: string) => e instanceof HostEnvError && e.message.includes(name) && !values.some(v => e.message.includes(v))
  for (const name of Object.keys(ENV)) {
    const env: Record<string, string | undefined> = { ...ENV }
    delete env[name]
    assert.throws(() => readHostEnv(env), (e: unknown) => quiet(e, name), `${name} missing`)
    assert.throws(() => readHostEnv({ ...env, [name]: '   ' }), (e: unknown) => quiet(e, name), `${name} blank`)
  }
  assert.throws(() => readHostEnv({ ...ENV, AGENT_SERVICE_TOKEN: 'short-token-value' }), (e: unknown) => quiet(e, 'AGENT_SERVICE_TOKEN') && !(e as Error).message.includes('short-token-value'))
  for (const bad of ['ftp://backend:8080', 'http://backend.example.com', 'https://user:pw@backend.test', 'https://backend.test/api', 'not a url']) {
    assert.throws(() => readHostEnv({ ...ENV, AGENT_HOST_FOXLEAGUE_URL: bad }), (e: unknown) => quiet(e, 'AGENT_HOST_FOXLEAGUE_URL') && !(e as Error).message.includes(bad), bad)
  }
  const env = readHostEnv(ENV)
  assert.equal(env.backendUrl, 'http://backend:8080')
  assert.equal(env.gatewayUrl, 'http://squad:8079')
  assert.equal(env.apiUrl, 'https://api.multiversx.com', 'the EGLD price from the public API unless set')
})

test('A2-11b the entry point exits with the variable named before it builds anything (no key in its environment)', () => {
  const main = resolve(import.meta.dirname, '../../src/hosted/main.ts')
  // No Anthropic key, no service token: it must stop at the first missing variable, before any client exists.
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', main], { env: { PATH: process.env.PATH ?? '', AGENT_HOST_FOXLEAGUE_URL: 'http://backend:8080' }, encoding: 'utf8', timeout: 30_000 })
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /AGENT_SERVICE_TOKEN/)
  assert.doesNotMatch(r.stderr + r.stdout, /backend:8080/, 'no value is printed')
})

test('A2-11c the backend client calls only the host routes, with the service token, never following a redirect', async () => {
  const w = fakeBackend([{ user_id: 7, wallet: ADDR }])
  const client = new HostBackendClient({ baseUrl: BASE, serviceToken: SERVICE_TOKEN, fetch: w.fetch })
  const ents = await client.entitlements()
  assert.equal(ents.teams[0]!.user_id, 7)
  assert.deepEqual(await client.mintToken(7).then(t => t.token), 'fla_team7')
  await client.postUsage({ user_id: 7, kind: 'plan', model: HOSTED.model, effort: HOSTED.effort, input_tokens: 1, output_tokens: 1, cache_read_tokens: 0, cache_write_tokens: 0, usd_micro: 10 })
  await client.postPlan({ user_id: 7, summary: 'x', usage_id: null, proposals: [], withdraw: [] })
  await client.postOutcome(901, { outcome: 'done', refusal: null })
  assert.deepEqual(w.sent.map(s => `${s.method} ${s.url.pathname}`), ['GET /api/agent/host/entitlements', 'POST /api/agent/host/teams/7/token', 'POST /api/agent/host/usage', 'POST /api/agent/host/plans', 'POST /api/agent/host/proposals/901/outcome'])
  for (const s of w.sent) {
    assert.equal(s.headers['x-agent-service-token'], SERVICE_TOKEN)
    assert.equal(s.redirect, 'error')
  }
  // A refusal keeps the backend's code; a team the agent no longer runs for says so.
  w.teams[0]!.notActing = true
  await assert.rejects(client.mintToken(7), (e: unknown) => e instanceof HostBackendError && e.code === 'AGENT_NOT_ACTING' && e.status === 403)
  // The service token never goes to another origin.
  assert.throws(() => new HostBackendClient({ baseUrl: 'https://elsewhere.example/api', serviceToken: SERVICE_TOKEN }), /origin/)
})

/** The model's answer: a fixed plan, every request kept. */
function plannerOf(actions: Action[] = []) {
  const asked: string[] = []
  return {
    asked,
    planner: {
      planFromRequest: async (request: string): Promise<{ plan: Plan; outcome: PlanOutcome }> => {
        asked.push(request)
        return { plan: { summary: 'Keep the eleven fresh.', actions: actions.map(action => ({ action, reason: 'test' })), rejected: [], usage: { inputTokens: 30_000, outputTokens: 9_000, cacheReadTokens: 55_000, cacheWriteTokens: 0, usd: 0.0123, servedBy: HOSTED.model }, stopReason: 'tool_use' }, outcome: 'plan' }
      },
    },
  }
}

function worldOf(fake: FakeWorld, o: { store?: Store; actions?: Action[]; now?: Date } = {}) {
  const p = plannerOf(o.actions)
  const store = o.store ?? new Store('', ':memory:')
  const logs: string[] = []
  const w: HostWorld = {
    backend: new HostBackendClient({ baseUrl: BASE, serviceToken: SERVICE_TOKEN }),
    foxleagueUrl: BASE,
    chain: fakeChain,
    planner: p.planner,
    store,
    memory: loadMemory(store),
    now: () => o.now ?? NOW,
    log: line => logs.push(line),
  }
  return { w, asked: p.asked, store, logs }
}

test('A2-11d one tick: every team that has the agent is planned with its own token, the public reads shared, the plan and usage posted', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }, { user_id: 2, wallet: OTHER }])
  const { w, asked } = worldOf(fake)
  const out = await withFake(fake, () => hostTick(w))
  assert.deepEqual(out.planned, { 1: 'planned', 2: 'planned' })
  assert.equal(asked.length, 2)
  assert.deepEqual(fake.calls('POST /api/agent/host/teams/1/token').length, 1)
  assert.deepEqual(fake.calls('POST /api/agent/host/teams/2/token').length, 1)
  // Each team's own reads carry its own token, never the other's.
  const own = (wallet: string, token: string) => fake.sent.filter(s => s.headers.authorization && s.url.search.includes(wallet)).every(s => s.headers.authorization === `Bearer ${token}`)
  assert.ok(own(ADDR, 'fla_team1') && own(OTHER, 'fla_team2'))
  assert.ok(fake.sent.some(s => s.headers.authorization === 'Bearer fla_team1') && fake.sent.some(s => s.headers.authorization === 'Bearer fla_team2'))
  // A public read is made once a tick, whichever team needs it first.
  const publicReads = fake.sent.filter(s => !s.url.pathname.startsWith('/api/agent/') && !s.headers.authorization).map(s => `${s.method} ${s.url.pathname}${s.url.search}`)
  assert.equal(publicReads.filter(r => r === 'GET /api/config').length, 1, 'the game settings read once for both teams')
  assert.deepEqual(publicReads.filter((r, i) => publicReads.indexOf(r) !== i), [], 'no public read twice in one tick')
  // The plans and the AI usage reached the backend in its units.
  const usages = fake.calls('POST /api/agent/host/usage').map(s => s.body as { user_id: number; usd_micro: number; kind: string })
  assert.deepEqual(usages.map(u => [u.user_id, u.kind, u.usd_micro]), [[1, 'plan', 12_300], [2, 'plan', 12_300]])
  const plans = fake.calls('POST /api/agent/host/plans').map(s => s.body as { user_id: number; usage_id: number; summary: string })
  assert.deepEqual(plans.map(p => [p.user_id, p.usage_id]), [[1, 701], [2, 702]])
  assert.equal(plans[0]!.summary, 'Keep the eleven fresh.')
})

test('A2-11e a team the agent no longer runs for, or whose token is refused, gets no plan; the others still do', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR, notActing: true }, { user_id: 2, wallet: OTHER, tokenRefused: true }, { user_id: 3, wallet: STRANGER }])
  const { w, asked } = worldOf(fake)
  const out = await withFake(fake, () => hostTick(w))
  assert.equal(out.planned[1], 'not entitled')
  assert.equal(out.planned[2], 'failed', 'a snapshot read with a refused token is no snapshot: nothing is asked')
  assert.equal(out.planned[3], 'planned')
  assert.equal(asked.length, 1, 'only team 3 reached the model')
  assert.equal(fake.calls('POST /api/agent/host/plans').length, 1)
})

test('A2-11f the schedule and unrecorded usage survive a restart; the fleet cap stops new plans', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }])
  const store = new Store('', ':memory:')
  const first = worldOf(fake, { store })
  await withFake(fake, () => hostTick(first.w))
  assert.equal(first.asked.length, 1)
  // A restart five minutes later: a new process with the same store plans nothing (the next plan is about 2 hours on).
  const again = worldOf(fake, { store, now: new Date(NOW.getTime() + 5 * 60_000) })
  assert.deepEqual((await withFake(fake, () => hostTick(again.w))).planned, {})
  assert.equal(again.asked.length, 0)
  // Usage the backend could not record is kept in the store and recorded by the next process before any new plan.
  const down = fakeBackend([{ user_id: 1, wallet: ADDR }])
  down.routes.set('POST /api/agent/host/usage', () => ({ status: 503, body: { success: false, error: 'busy' } }))
  const lost = new Store('', ':memory:')
  const one = worldOf(down, { store: lost })
  await withFake(down, () => hostTick(one.w))
  assert.equal(down.calls('POST /api/agent/host/plans').length, 1)
  assert.equal(loadMemory(lost).unrecorded.get(1)?.usd, 0.0123)
  const up = fakeBackend([{ user_id: 1, wallet: ADDR }])
  const two = worldOf(up, { store: lost, now: new Date(NOW.getTime() + 10 * 60_000) })
  await withFake(up, () => hostTick(two.w))
  assert.equal((up.calls('POST /api/agent/host/usage')[0]?.body as { usd_micro?: number })?.usd_micro, 12_300)
  assert.equal(loadMemory(lost).unrecorded.size, 0)
  // At the fleet's day cap no plan is asked for anyone.
  const capped = fakeBackend([{ user_id: 1, wallet: ADDR }])
  capped.fleetCapReached = true
  const c = worldOf(capped)
  assert.deepEqual((await withFake(capped, () => hostTick(c.w))).planned, {})
  assert.equal(c.asked.length, 0)
})

test('A2-11g the backend serves no spend of the game day or month yet: a paid action is never proposed (unknown is not zero)', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }])
  const { w } = worldOf(fake, { actions: [{ type: 'bid', nonce: 4242, foxsy: 1000 }, { type: 'set_formation', formation: '4-3-3', lineup: [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 17], substitutes: [12, 13, 14, 15, 16, 9, 18] }] })
  await withFake(fake, () => hostTick(w))
  const plan = fake.calls('POST /api/agent/host/plans')[0]!.body as { proposals: { action: Action; paid: boolean }[] }
  assert.deepEqual(plan.proposals.map(p => p.action.type), ['set_formation'])
  assert.ok(plan.proposals.every(p => !p.paid))
  const history = w.store.planHistory(1, 5).map(r => r.summary).join('\n')
  assert.match(history, /spend .*not served/i, 'the refusal is in the team\'s own history for the next plan')
  // The memory the process keeps is the host's alone: a fresh one starts empty.
  assert.equal(hostMemory().askedAt.size, 0)
  void H
})
