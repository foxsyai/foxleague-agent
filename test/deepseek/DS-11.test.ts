// DS-11: the keep-alive stays Claude only. The game manual's cache of KEEP-1 (PR #128) is Anthropic's: a request marks
// it with a breakpoint, a max_tokens 0 request reads it again 50 minutes later and the schedule of that model and effort
// decides both (R128A-3). DeepSeek caches by itself: its requests carry no breakpoint, start no keep-alive and ask
// nothing of that schedule. A DeepSeek key has no say over a Claude cache either. A Claude agent next to DeepSeek agents
// keeps its keep-alive as PR #128 says; the DeepSeek agents' plans never count toward its horizon.
// DS-11 failed on d89593a (PR #129 rebased onto PR #128, before this fix): every DeepSeek plan asked the schedule and
// started a keep-alive to DeepSeek; a DeepSeek key saved in the dashboard ended the Claude keep-alive.
// The fourth case came with R128A-5 (a Claude answer under an earlier key arms nothing): it failed while setApiKey
// counted a DeepSeek key as a new key too.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { Strategist, keepHorizonMs } from '../../src/strategist/strategist.ts'
import { snapshot } from '../fixtures.ts'
import { CLAUDE_KEY, CLAUDE_KEY_2, DEEP_KEY, DEEP_KEY_2, FLASH, HAIKU, PRO, config, planInput, service, streamed, wire, type Sent } from './helpers.ts'

const ANTHROPIC = 'api.anthropic.com'
const DEEPSEEK = 'api.deepseek.com'
const MIN = 60_000
const MANUAL_TOKENS = 100_000

interface Body {
  model: string
  max_tokens: number
  stream?: boolean
  output_config?: { effort?: string }
  system: { text: string; cache_control?: unknown }[]
}
const body = (r: Sent): Body => JSON.parse(r.body) as Body
const breakpoint = (r: Sent): boolean => body(r).system.some(b => b.cache_control !== undefined)
const keepAlives = (sent: Sent[], host: string): Sent[] => sent.filter(r => r.host === host && body(r).max_tokens === 0)

/**
 * The answers: a plan to Anthropic writes the cache when it carries the breakpoint and a keep-alive (unstreamed, no
 * answer) reads it. DeepSeek reports the manual read from its own cache whatever it was sent, as its API does.
 */
function answer(r: Sent): Response {
  const b = body(r)
  if (r.host === ANTHROPIC && b.max_tokens === 0 && !b.stream) {
    const usage = { input_tokens: 10, output_tokens: 0, cache_read_input_tokens: MANUAL_TOKENS, cache_creation_input_tokens: 0 }
    return Response.json({ id: 'k', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: 'max_tokens', stop_sequence: null, usage })
  }
  if (r.host === DEEPSEEK) return streamed({ model: b.model, usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: MANUAL_TOKENS } })
  return streamed({ model: b.model, usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: breakpoint(r) ? MANUAL_TOKENS : 0 } })
}

/** Lets what a timer started finish: its request, its answer and what follows. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await new Promise(res => setImmediate(res))
}

test('DS-11 a DeepSeek strategist sends no keep-alive and no cache breakpoint and asks nothing of the schedule, whatever the schedule says', async t => {
  t.mock.method(console, 'log', () => undefined)
  t.mock.method(console, 'error', () => undefined)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-21T12:00:00Z') })
  await wire(answer, async sent => {
    const asked: unknown[][] = []
    // A schedule with calls due at every horizon: for a Claude model it would cache and keep the cache alive.
    const due = (...q: unknown[]): boolean => (asked.push(q), true)
    for (const model of [FLASH, PRO]) {
      const s = new Strategist(DEEP_KEY, model, 'high', due)
      const { plan } = await s.planFromRequest('plan now')
      assert.equal(plan.usage.cacheReadTokens, MANUAL_TOKENS, `${model}: DeepSeek's own cache is still read and booked`)
      await s.ask(snapshot(), 'how are we doing?')
      s.stopKeepAlive()
    }
    const plans = sent.filter(r => r.host === DEEPSEEK)
    assert.equal(plans.length, 4)
    for (const r of plans) assert.doesNotMatch(r.body, /cache_control/, 'no breakpoint in a DeepSeek request')
    assert.deepEqual(asked, [], 'a DeepSeek model asks nothing of the schedule of the Claude cache')

    // The two strategists again, left running: nothing goes out after their calls, at 50 minutes or later.
    const left = [new Strategist(DEEP_KEY, FLASH, 'high', due), new Strategist(DEEP_KEY, PRO, 'high', due)]
    for (const s of left) await s.plan(planInput())
    for (let i = 0; i < 4; i++) {
      t.mock.timers.tick(50 * MIN)
      await settle()
    }
    assert.deepEqual(keepAlives(sent, DEEPSEEK), [], 'no keep-alive to DeepSeek')
    assert.equal(sent.length, 6, 'only the six calls were sent')
    assert.deepEqual(asked, [])
    for (const s of left) s.stopKeepAlive()

    // A Claude model under the same schedule still caches and keeps its cache alive (PR #128).
    const claude = new Strategist(CLAUDE_KEY, HAIKU, 'high', due)
    await claude.plan(planInput())
    assert.ok(breakpoint(sent.at(-1)!), 'the Claude request carries the breakpoint')
    t.mock.timers.tick(50 * MIN)
    await settle()
    assert.equal(keepAlives(sent, ANTHROPIC).length, 1, 'one Claude keep-alive at 50 minutes')
    assert.deepEqual(asked.map(q => q[0]), [HAIKU, HAIKU], 'only the Claude model asked the schedule')
    claude.stopKeepAlive()
  })
})

test('DS-11 a Claude agent next to DeepSeek agents keeps its keep-alive; a new DeepSeek key leaves it, a new Anthropic key ends it (R128A-2)', async t => {
  t.mock.method(console, 'log', () => undefined)
  t.mock.method(console, 'error', () => undefined)
  const cfg = config({ anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY })
  try {
    await wire(answer, async sent => {
      // Agent 1 on Haiku 5.5 at high (the default), agents 2 and 3 on DeepSeek Flash, which runs at high too.
      const { svc, tick } = await service(cfg, { agents: 3, own: { 1: { aiModel: FLASH }, 2: { aiModel: FLASH } } })
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-21T12:00:00Z') })
      assert.equal(await tick(0), 'nothing to do')
      assert.equal(await tick(1), 'nothing to do')
      assert.equal(await tick(2), 'nothing to do')
      const claude = sent.filter(r => r.host === ANTHROPIC)
      const deep = sent.filter(r => r.host === DEEPSEEK)
      assert.equal(claude.length, 1)
      assert.equal(deep.length, 2)
      assert.ok(breakpoint(claude[0]!), 'the Claude plan writes the cache: its next plans are due within its horizon')
      for (const r of deep) assert.ok(!breakpoint(r), 'no breakpoint in a DeepSeek plan')

      // A DeepSeek key saved in the dashboard: the Claude cache is none of its business.
      svc.updateKeys({ DEEPSEEK_API_KEY: DEEP_KEY_2 }, 'test')
      t.mock.timers.tick(50 * MIN)
      await settle()
      const first = keepAlives(sent, ANTHROPIC)
      assert.equal(first.length, 1, 'the Claude keep-alive goes at 50 minutes, after the DeepSeek key was saved')
      const k = body(first[0]!)
      assert.deepEqual([k.model, k.output_config?.effort, k.stream], [HAIKU, 'high', undefined])
      assert.deepEqual(k.system, body(claude[0]!).system, 'it reads the very prefix the plan wrote')
      assert.equal(first[0]!.headers['x-api-key'], CLAUDE_KEY)
      t.mock.timers.tick(50 * MIN)
      await settle()
      assert.equal(keepAlives(sent, ANTHROPIC).length, 2, 'it read the cache, so it renews itself 50 minutes on')
      assert.deepEqual(keepAlives(sent, DEEPSEEK), [], 'no keep-alive to DeepSeek')
      assert.equal(sent.filter(r => r.host === DEEPSEEK).length, 2, 'DeepSeek got its two plans and nothing more')

      // A new Anthropic key ends the chain, as R128A-2 says: the next real call starts it under the new key.
      svc.updateKeys({ ANTHROPIC_API_KEY: CLAUDE_KEY_2 }, 'test')
      t.mock.timers.tick(50 * MIN)
      await settle()
      assert.equal(keepAlives(sent, ANTHROPIC).length, 2, 'no keep-alive with the new Anthropic key')
      for (const s of [svc.strategist, ...(svc as unknown as { agentStrategists: Map<string, Strategist> }).agentStrategists.values()]) s?.stopKeepAlive()
    })
  } finally {
    rmSync(cfg.dataDir, { recursive: true, force: true })
  }
})

test('DS-11 the plans of DeepSeek agents never count toward a Claude pair\'s horizon', async t => {
  t.mock.method(console, 'log', () => undefined)
  t.mock.method(console, 'error', () => undefined)
  const dirs: string[] = []
  try {
    await wire(answer, async sent => {
      // Agent 1 on Haiku 5.5 at high at a 240-minute tick: its next plan is due in 422 minutes and the one after it
      // beyond Haiku's horizon of 450, so its plan goes at the plain price (R128A-3). Agents 2 and 3 plan every hour
      // at the same effort.
      const lone = async (neighbour: { aiModel?: string }) => {
        const cfg = config({ anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY })
        dirs.push(cfg.dataDir)
        const one = await service(cfg, { agents: 3, own: { 1: neighbour, 2: neighbour } })
        one.svc.store.updateSettings(0, { tickMinutes: 240, tickJitterMinutes: 10 })
        return one
      }
      assert.equal(keepHorizonMs(HAIKU), 450 * MIN)

      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-21T12:00:00Z') })
      const withDeep = await lone({ aiModel: FLASH })
      await withDeep.tick(1)
      await withDeep.tick(2)
      await withDeep.tick(0)
      const plan = sent.filter(r => r.host === ANTHROPIC)
      assert.equal(plan.length, 1)
      assert.ok(!breakpoint(plan[0]!), 'next to DeepSeek agents the lone Claude plan goes at the plain price')
      for (let i = 0; i < 3; i++) {
        t.mock.timers.tick(50 * MIN)
        await settle()
      }
      assert.equal(sent.length, 3, 'no keep-alive of either provider')
      for (const s of [withDeep.svc.strategist, ...(withDeep.svc as unknown as { agentStrategists: Map<string, Strategist> }).agentStrategists.values()]) s?.stopKeepAlive()
      t.mock.timers.reset()

      // The same team with the two neighbours on Haiku 5.5 at high: their plans are calls of the pair, so it caches.
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-21T12:00:00Z') })
      const withClaude = await lone({})
      await withClaude.tick(0)
      assert.ok(breakpoint(sent.at(-1)!), 'Claude neighbours count: the plan writes the cache')
      withClaude.svc.strategist?.stopKeepAlive()
    })
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  }
})

test('DS-11 a DeepSeek key saved while a Claude plan is on its way leaves that plan its keep-alive; a new Anthropic key does not (R128A-5)', async t => {
  t.mock.method(console, 'log', () => undefined)
  t.mock.method(console, 'error', () => undefined)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-21T12:00:00Z') })
  // The plan's answer waits until the test lets it go, so a key can be saved while the request is on its way.
  let gate: Promise<void> | null = null
  await wire(async r => {
    if (gate && body(r).max_tokens > 0) await gate
    return answer(r)
  }, async sent => {
    const onItsWay = async (provider: 'anthropic' | 'deepseek', key: string): Promise<Strategist> => {
      const s = new Strategist({ anthropic: CLAUDE_KEY, deepseek: DEEP_KEY }, HAIKU, 'high', () => true)
      let release!: () => void
      gate = new Promise<void>(res => (release = res))
      const before = sent.length
      const plan = s.plan(planInput())
      while (sent.length === before) await new Promise(res => setImmediate(res))
      assert.ok(breakpoint(sent.at(-1)!), 'the plan carries the breakpoint and writes the cache')
      s.setApiKey(key, provider)
      release()
      await plan
      gate = null
      return s
    }

    const deep = await onItsWay('deepseek', DEEP_KEY_2)
    t.mock.timers.tick(50 * MIN)
    await settle()
    assert.equal(keepAlives(sent, ANTHROPIC).length, 1, 'a DeepSeek key saved meanwhile: the Claude plan keeps its keep-alive')
    assert.equal(keepAlives(sent, ANTHROPIC)[0]!.headers['x-api-key'], CLAUDE_KEY)
    deep.stopKeepAlive()

    // A new Anthropic key saved meanwhile: the answer arms nothing, the next real call starts the chain (R128A-5).
    const claude = await onItsWay('anthropic', CLAUDE_KEY_2)
    t.mock.timers.tick(50 * MIN)
    await settle()
    assert.equal(keepAlives(sent, ANTHROPIC).length, 1, 'no keep-alive after a new Anthropic key')
    assert.deepEqual(keepAlives(sent, DEEPSEEK), [])
    claude.stopKeepAlive()
  })
})
