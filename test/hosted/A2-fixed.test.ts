// A-2 of the Tier 5 plan (2026-12-12, sections 4.3 and 5.7): for a team FoxLeague hosts the model, the effort, the
// answer room, the cache time and the tick are FoxLeague's, fixed in code: a change is a cost change made in code. A
// player sets limits and the strategy only. No setting, level or stored value can change the fixed ones.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HOSTED } from '../../src/hosted/constants.ts'
import { HOSTED_SETTABLE, fixedHosted, hostedSettings } from '../../src/hosted/settings.ts'
import { HostedPlanner } from '../../src/hosted/planner.ts'
import { DEFAULT_SETTINGS, LEVEL_SETTINGS } from '../../src/store/settings.ts'
import { systemText } from '../../src/strategist/strategist.ts'
import { readFileSync } from 'node:fs'

test('A2-2a the fixed choices: Haiku 5.5 at high, 32,000 tokens of room, a 1-hour cache, 120 minutes and 10 of jitter in 16 hours', () => {
  assert.equal(HOSTED.model, 'claude-haiku-5-5')
  assert.equal(HOSTED.effort, 'high')
  assert.equal(HOSTED.roomTokens, 32_000)
  assert.equal(HOSTED.cacheTtl, '1h')
  assert.equal(HOSTED.tickMinutes, 120)
  assert.equal(HOSTED.tickJitterMinutes, 10)
  assert.equal(HOSTED.windowHours, 16)
  assert.equal(HOSTED.chatPerDay, 10)
  assert.ok(Object.isFrozen(HOSTED), 'nothing can change them at run time')
  assert.throws(() => {
    ;(HOSTED as { model: string }).model = 'claude-opus-5-5'
  })
})

test('A2-2b a setting naming the model, the effort, the tick or another fixed value is refused', () => {
  const fixed: Record<string, unknown> = {
    aiModel: 'claude-opus-5-5',
    aiEffort: 'max',
    tickMinutes: 10,
    tickJitterMinutes: 0,
    activeHoursUtc: [0, 24],
    minGapSeconds: 30,
    actionProbability: 1,
    setupBudgetUsd: 50,
    maxSwapFoxsy: 10_000,
    egldGasReserve: '1',
  }
  for (const [k, v] of Object.entries(fixed)) {
    assert.throws(() => hostedSettings({ [k]: v }), new RegExp(`${k} is fixed for a team FoxLeague hosts`), k)
    assert.ok(!(HOSTED_SETTABLE as readonly string[]).includes(k), `${k} is not settable`)
  }
  assert.throws(() => hostedSettings({ model: 'claude-opus-5-5' }), /unknown setting model/)
})

test('A2-2c a level sets only money limits and counts: Zeus keeps the 120-minute tick and no swap', () => {
  const zeus = hostedSettings({ level: 'zeus' })
  assert.equal(LEVEL_SETTINGS.zeus!.tickMinutes, 60, 'a self-hosted Zeus plans every hour')
  assert.equal(zeus.tickMinutes, 120)
  assert.equal(zeus.tickJitterMinutes, 10)
  assert.equal(zeus.dailyCapUsd, LEVEL_SETTINGS.zeus!.dailyCapUsd)
  assert.equal(zeus.maxBidFoxsy, LEVEL_SETTINGS.zeus!.maxBidFoxsy)
  assert.equal(zeus.maxSwapFoxsy, 0)
  assert.equal(zeus.setupBudgetUsd, 0)
  assert.equal(zeus.aiModel, HOSTED.model)
  assert.equal(zeus.aiEffort, HOSTED.effort)
  // The window: its start is the player's, its length 16 hours, across midnight when it must.
  assert.deepEqual(hostedSettings({}).activeHoursUtc, [6, 22])
  assert.deepEqual(hostedSettings({ windowStartHourUtc: 8 }).activeHoursUtc, [8, 24])
  assert.deepEqual(hostedSettings({ windowStartHourUtc: 20 }).activeHoursUtc, [20, 12])
  assert.throws(() => hostedSettings({ windowStartHourUtc: 24 }), /windowStartHourUtc/)
  // Limits are the player's, in the same ranges as a self-hosted install's.
  assert.equal(hostedSettings({ dailyCapUsd: 7 }).dailyCapUsd, 7)
  assert.throws(() => hostedSettings({ dailyCapUsd: -1 }), /dailyCapUsd/)
  assert.throws(() => hostedSettings({ strategy: 'x'.repeat(1501) }), /strategy/)
  assert.equal(hostedSettings({ strategy: '  Win the Silver cups.  ' }).strategy, 'Win the Silver cups.')
})

test('A2-2d stored settings with other fixed values are put back to FoxLeague\'s before use', () => {
  const tampered = { ...DEFAULT_SETTINGS, aiModel: 'claude-opus-5-5', aiEffort: 'max', tickMinutes: 10, tickJitterMinutes: 0, activeHoursUtc: [0, 24] as [number, number], maxSwapFoxsy: 50_000, setupBudgetUsd: 200, actionProbability: 0.5, minGapSeconds: 3600 }
  const s = fixedHosted(tampered)
  assert.equal(s.aiModel, HOSTED.model)
  assert.equal(s.aiEffort, HOSTED.effort)
  assert.equal(s.tickMinutes, 120)
  assert.equal(s.tickJitterMinutes, 10)
  assert.deepEqual(s.activeHoursUtc, [0, 16], 'the stored start stays, the length is 16 hours')
  assert.equal(s.maxSwapFoxsy, 0)
  assert.equal(s.setupBudgetUsd, 0)
  assert.equal(s.actionProbability, 1)
  assert.equal(s.minGapSeconds, 30)
})

test('A2-2e the hosted planner asks Haiku 5.5 at high with 32,000 tokens of room, the agent edition and a 1-hour cache', async () => {
  const asked: Record<string, unknown>[] = []
  const planner = new HostedPlanner('test-key')
  const strategist = (planner as unknown as { strategist: { client: unknown; model: string; effort: string } }).strategist
  strategist.client = {
    beta: {
      messages: {
        stream: (p: Record<string, unknown>) => ({
          finalMessage: async () => {
            asked.push(p)
            return { model: HOSTED.model, stop_reason: 'end_turn', content: [{ type: 'tool_use', name: 'submit_plan', input: { summary: 's', actions: [] } }], usage: { input_tokens: 1, output_tokens: 1 } }
          },
        }),
      },
    },
  }
  await planner.planFromRequest('request')
  const p = asked[0] as { model: string; max_tokens: number; output_config: { effort: string }; system: { text: string; cache_control?: { ttl: string } }[] }
  assert.equal(p.model, HOSTED.model)
  assert.equal(p.max_tokens, HOSTED.roomTokens)
  assert.equal(p.output_config.effort, HOSTED.effort)
  assert.equal(p.system[0]!.cache_control?.ttl, HOSTED.cacheTtl)
  assert.ok(p.system.map(b => b.text).join('') === systemText({ hosted: true }), 'the agent edition')
  // Its strategist changed behind its back (a bug, a shared object): it refuses to ask anything.
  strategist.model = 'claude-opus-5-5'
  await assert.rejects(planner.planFromRequest('request'), /model or effort changed/)
  assert.equal(asked.length, 1)
  assert.equal(typeof (planner as unknown as { configure?: unknown }).configure, 'undefined', 'no picker')
})

test('A2-2f the host accepts a strategy exactly when the website does: characters as code points, Rust\'s trim (tier5-agent-8)', () => {
  // The shared list (test/hosted/strategy-cases.json): the backend's settings check reads the same cases.
  const file = JSON.parse(readFileSync(new URL('./strategy-cases.json', import.meta.url), 'utf8')) as { maxChars: number; cases: { name: string; parts?: [string, number][]; value?: unknown; accepted: boolean; stored?: [string, number][] }[] }
  assert.equal(file.maxChars, HOSTED.strategyMaxChars)
  const text = (parts: [string, number][]) => parts.map(([t, n]) => t.repeat(n)).join('')
  for (const c of file.cases) {
    const strategy = c.parts ? text(c.parts) : c.value
    if (!c.accepted) {
      assert.throws(() => hostedSettings({ strategy }), /strategy must be 1 to 1500 characters/, c.name)
      continue
    }
    let s
    try {
      s = hostedSettings({ strategy })
    } catch (err) {
      assert.fail(`${c.name}: the website accepts it, the host refused it (${err instanceof Error ? err.message : String(err)})`)
    }
    assert.equal(s.strategy, text(c.stored!), c.name)
  }
})
