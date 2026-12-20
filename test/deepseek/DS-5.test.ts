// DS-5: DeepSeek runs medium and xhigh as its high, so only low, high and max are offered for its models. A saved
// effort is shown, compared for the password and booked as the one that really runs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EFFORTS, MODELS, Strategist, agentChoice, runEffort, type Effort } from '../../src/strategist/strategist.ts'
import { shadowChoices, shadowModelsSet, shadowRuns } from '../../src/strategist/shadow.ts'
import { Store } from '../../src/store/db.ts'
import { agentAiNeedsPassword, allAgentsAiNeedsPassword, raisesAiSpend } from '../../src/web/server.ts'
import { CLAUDE_KEY, DEEP_KEY, FLASH, HAIKU, HTML, OPUS, PRO, SONNET, config, dashboard, pageFunctions, planInput, service, streamed, wire } from './helpers.ts'

const both = { anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY }
const RUNS: Record<Effort, Effort> = { low: 'low', medium: 'high', high: 'high', xhigh: 'high', max: 'max' }

test('DS-5 each effort becomes the one DeepSeek would run, in the request, the room and what the agent says it plays', async () => {
  await wire(() => streamed(), async sent => {
    for (const model of [FLASH, PRO]) {
      for (const effort of EFFORTS) {
        assert.equal(runEffort(model, effort), RUNS[effort])
        const s = new Strategist(DEEP_KEY, model, effort)
        assert.equal(s.effort, RUNS[effort])
        await s.plan(planInput())
        await s.plan(planInput(), undefined, effort)
        for (const r of sent.splice(0)) {
          const b = JSON.parse(r.body) as { output_config: unknown; max_tokens: number }
          assert.deepEqual(b.output_config, { effort: RUNS[effort] })
          assert.equal(b.max_tokens, { low: 16_000, high: 32_000, max: 96_000 }[RUNS[effort] as 'low' | 'high' | 'max'], `${model} ${effort}`)
        }
      }
    }
    for (const effort of EFFORTS) for (const model of [HAIKU, SONNET, OPUS]) assert.equal(runEffort(model, effort), effort, 'Claude runs all five')
  })
  const all = { model: HAIKU, effort: 'medium', ownModelEffort: 'medium' }
  assert.equal(agentChoice({ aiModel: FLASH }, all).effort, 'high', 'an inherited effort too')
  assert.equal(agentChoice({ aiModel: FLASH, aiEffort: 'xhigh' }, all).effort, 'high')
  assert.equal(agentChoice({ aiEffort: 'xhigh' }, { model: PRO, effort: 'low' }).effort, 'high')
  assert.equal(agentChoice({}, all).effort, 'medium')
})

test('DS-5 the password rule weighs the effort that runs', () => {
  const asks = (from: string, a: string, to: string, b: Effort): boolean => raisesAiSpend({ model: from, effort: a }, { model: to, effort: b })
  assert.equal(asks(FLASH, 'high', FLASH, 'xhigh'), false, 'the same run')
  assert.equal(asks(FLASH, 'medium', FLASH, 'high'), false)
  assert.equal(asks(FLASH, 'low', FLASH, 'medium'), true)
  assert.equal(asks(FLASH, 'xhigh', FLASH, 'max'), true)
  assert.equal(asks(SONNET, 'medium', FLASH, 'medium'), true, 'medium on Claude to high on DeepSeek')
  assert.equal(asks(SONNET, 'high', FLASH, 'medium'), false)
  // An agent with a DeepSeek model of its own inherits the effort picked for all: low to medium is low to high for it.
  const agents = [{ settings: { aiModel: FLASH }, shadows: [] }]
  assert.equal(allAgentsAiNeedsPassword({ model: OPUS, effort: 'max', ownModelEffort: 'low' }, { model: HAIKU, effort: 'medium' }, agents), true)
  assert.equal(allAgentsAiNeedsPassword({ model: OPUS, effort: 'max', ownModelEffort: 'medium' }, { model: HAIKU, effort: 'xhigh' }, agents), false)
})

test('DS-5 shadow entries: an effort that runs as the playing one rests, two that run the same are asked once', () => {
  const store = new Store('.', ':memory:')
  store.setKv('shadow_model', `${FLASH}:medium,${FLASH}:xhigh,${FLASH}:low,${HAIKU}:medium`)
  const runs = (model: string, effort: string): string[] => shadowRuns(shadowChoices(store, { model, effort })).map(r => `${r.model}:${r.effort}`)
  assert.deepEqual(runs(OPUS, 'high'), [`${FLASH}:high`, `${FLASH}:low`, `${HAIKU}:medium`])
  assert.deepEqual(runs(FLASH, 'high'), [`${FLASH}:low`, `${HAIKU}:medium`])
  assert.deepEqual(shadowModelsSet(store), [`${FLASH}:high`, `${FLASH}:low`, `${HAIKU}:medium`])
  const shadows = shadowModelsSet(store)
  assert.equal(agentAiNeedsPassword({ model: FLASH, effort: 'high' }, { model: FLASH, effort: 'low' }, shadows), true, 'leaving high starts the entry that rested')
})

interface Page { instance: { model: string; effort: string; aiAll: unknown; efforts: string[]; models: { id: string; off?: string }[] }; agents: { index: number; ai: { model: string; effort: string; own: { model: string | null; effort: string | null } }; settings: unknown }[]; retired: unknown[] }

test('DS-5 the dashboard offers low, high and max for a DeepSeek model and shows a saved medium as the high that runs', async () => {
  await wire(() => streamed(), async () => {
    const { svc } = await service(config(both), { agents: 3, own: { 1: { aiModel: FLASH, aiEffort: 'medium' }, 2: { aiModel: PRO } }, before: s => (s.setKv('strategist_model', FLASH), s.setKv('strategist_effort', 'xhigh')) })
    const { server, get } = await dashboard(svc)
    try {
      const S = await get<Page>('/api/state')
      assert.deepEqual([S.instance.model, S.instance.effort], [FLASH, 'high'])
      assert.deepEqual(S.agents.map(a => `${a.ai.model} ${a.ai.effort}`), [`${FLASH} high`, `${FLASH} high`, `${PRO} high`])
      assert.equal(S.agents[1]!.ai.own.effort, 'high', 'the form shows the effective one')
      const options = pageFunctions<(own?: string) => string[][]>(['sameEffort', 'aiEffortOptions'], { S })
      assert.deepEqual(options(PRO).map(o => o[0]), ['', 'low', 'high', 'max'])
      assert.deepEqual(options('').map(o => o[0]), ['', 'low', 'high', 'max'], 'the all-agents model is DeepSeek')
      assert.deepEqual(options(OPUS).map(o => o[0]), ['', ...EFFORTS])
      assert.equal(options(PRO)[0]![1], 'Same as all agents (high)')
      const hint = pageFunctions<(b: unknown, form: unknown) => string>(['ownAiHint'], { S })
      assert.match(hint(S.agents[2], { aiModel: FLASH, aiEffort: '' }), /After saving: DeepSeek Flash at high effort\./)
    } finally {
      server.close()
    }
  })
})

test('DS-5 the page asks for the password whenever the server does, over every pair with a DeepSeek model in it', async () => {
  await wire(() => streamed(), async () => {
    const { svc } = await service(config(both), { agents: 2 })
    const { server, get } = await dashboard(svc)
    try {
      const offered = (m: string): Effort[] => EFFORTS.filter(e => runEffort(m, e) === e)
      let checked = 0
      for (const shadow of ['', `${FLASH}:medium`, `${PRO},${HAIKU}:low`]) {
        svc.store.setKv('shadow_model', shadow)
        for (const from of [HAIKU, FLASH, PRO]) {
          for (const effort of ['low', 'medium', 'high'] as const) {
            svc.setStrategist(from, effort, 'test')
            const S = await get<Page>('/api/state')
            const page = pageFunctions<(b: unknown, form: unknown) => boolean>(['agentAiCostsMore'], { S })
            const box = pageFunctions<(m: string, e: string) => boolean>(['wakesShadow', 'aiCostsMore'], { S })
            for (const to of Object.keys(MODELS)) {
              for (const e of offered(to)) {
                const shadows = shadowModelsSet(svc.store, 0)
                const what = `${shadow || 'no shadow'}: ${from} ${effort} to ${to} ${e}`
                assert.equal(page(S.agents[0], { aiModel: to, aiEffort: e }), agentAiNeedsPassword(svc.aiOf(svc.store.agent(0)!), svc.aiOf({ settings: { ...svc.store.agent(0)!.settings, aiModel: to, aiEffort: e } }), shadows), what)
                const server = allAgentsAiNeedsPassword(svc.allAi(), { model: to, effort: e }, [...svc.store.agents().map(b => ({ settings: b.settings, shadows })), { settings: {}, shadows }])
                assert.equal(box(to, e), server, `the box, ${what}`)
                checked++
              }
            }
          }
        }
      }
      assert.ok(checked > 600, String(checked))
    } finally {
      server.close()
    }
  })
  assert.match(HTML, /fillStratEfforts\(\)/)
})
