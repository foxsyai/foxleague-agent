// DS-6: an install with one of the two keys works for the models of that provider. A model whose provider has no key is
// refused with a plain sentence; nothing ever falls back to the other provider by itself.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLAUDE_KEY, DEEP_KEY, FLASH, HAIKU, OPUS, PRO, SONNET, config, dashboard, pageFunctions, service, streamed, wire } from './helpers.ts'

const hosts = (sent: { host: string }[]): string[] => sent.map(r => r.host)

test('DS-6 only a DeepSeek key: plans and the chat go to DeepSeek; a Claude model is refused and nothing changes', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, tick } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }), { agents: 2 })
    await tick(0)
    await tick(1)
    await svc.discuss('hello', 'test')
    assert.deepEqual(hosts(sent), Array(3).fill('api.deepseek.com'))
    assert.throws(() => svc.setStrategist(SONNET, 'high', 'test'), /^Error: Sonnet 5\.6 needs the Anthropic API key: ANTHROPIC_API_KEY is not set\. Save that key first \(Keys on the dashboard\)\. Nothing was changed\.$/)
    assert.equal(svc.store.getKv('strategist_model'), undefined)
    assert.equal(svc.strategist!.model, FLASH)
    svc.setStrategist(PRO, 'max', 'test')
    await tick(0)
    assert.equal(hosts(sent).at(-1), 'api.deepseek.com')
  })
})

test('DS-6 only a Claude key: the dashboard refuses a DeepSeek model for all agents and for one, before it asks for a password', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, tick } = await service(config({ anthropicApiKey: CLAUDE_KEY }))
    const { server, post, get, password } = await dashboard(svc)
    try {
      const says = /DeepSeek Flash needs the DeepSeek API key: DEEPSEEK_API_KEY is not set\. Save that key first \(Keys on the dashboard\)\. Nothing was changed\./
      for (const body of [{ model: FLASH, effort: 'high' }, { model: FLASH, effort: 'high', password }]) {
        const r = await post('/api/strategist', body)
        assert.equal(r.status, 409, r.text)
        assert.match(r.text, says)
        const own = await post('/api/agents/0/settings', { aiModel: FLASH, ...(body.password ? { password } : {}) })
        assert.equal(own.status, 409, own.text)
        assert.match(own.text, says)
      }
      assert.equal(svc.strategist!.model, HAIKU)
      assert.equal(svc.store.agent(0)!.settings.aiModel, '')
      const s = await get<{ instance: { models: { id: string; needsKey?: string }[] } }>('/api/state')
      assert.deepEqual(s.instance.models.filter(m => m.needsKey).map(m => m.id), [FLASH, PRO])
      assert.match(s.instance.models.find(m => m.id === FLASH)!.needsKey!, says)
      // With the key saved both are accepted, with the password (a dearer card at peak).
      svc.updateKeys({ DEEPSEEK_API_KEY: DEEP_KEY }, 'test')
      assert.equal((await post('/api/agents/0/settings', { aiModel: FLASH })).status, 403)
      const own = await post('/api/agents/0/settings', { aiModel: FLASH, password })
      assert.equal(own.status, 200, own.text)
      const after = await get<{ instance: { models: { id: string; needsKey?: string }[] } }>('/api/state')
      assert.equal(after.instance.models.some(m => m.needsKey), false)
      await tick(0)
      assert.deepEqual(hosts(sent), ['api.deepseek.com'])
    } finally {
      server.close()
    }
  })
})

test('DS-6 a saved DeepSeek model without its key: that agent takes a snapshot only, one with its own Claude model still plans', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, said, tick } = await service(config({ anthropicApiKey: CLAUDE_KEY, model: FLASH }), { agents: 3, own: { 1: { aiModel: HAIKU } } })
    assert.equal(svc.strategist, null)
    assert.equal(await tick(0), 'snapshot only (no strategist key)')
    assert.equal(sent.length, 0, 'no model is asked in its place')
    assert.match(svc.store.activity(0, 5).map(r => r.summary).join('\n'), /no strategist \(no DEEPSEEK_API_KEY\)/)
    assert.equal(await tick(1), 'nothing to do')
    assert.deepEqual(hosts(sent), ['api.anthropic.com'])
    await assert.rejects(svc.discuss('hi', 'test'), /the strategist is off \(no DEEPSEEK_API_KEY\)/)
    assert.equal(sent.length, 1)
    // The other provider's key starts nothing; its own does, at once and at the model that was saved.
    svc.updateKeys({ ANTHROPIC_API_KEY: CLAUDE_KEY }, 'test')
    assert.equal(svc.strategist, null)
    svc.updateKeys({ DEEPSEEK_API_KEY: DEEP_KEY }, 'test')
    assert.equal(svc.allAi().model, FLASH)
    assert.equal(svc.strategistOff(), null)
    await tick(2)
    assert.deepEqual(hosts(sent), ['api.anthropic.com', 'api.deepseek.com'])
    assert.ok(said.every(t => !t.includes(DEEP_KEY) && !t.includes(CLAUDE_KEY)), 'no message holds a key')
  })
})

test('DS-6 a model with a key starts a strategist that was off, and that asks for the password: every agent plans from then on', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, tick } = await service(config({ anthropicApiKey: CLAUDE_KEY, model: FLASH }))
    const { server, post, password } = await dashboard(svc)
    try {
      const bare = await post('/api/strategist', { model: HAIKU, effort: 'low' })
      assert.equal(bare.status, 403, bare.text)
      assert.equal(svc.strategist, null)
      const r = await post('/api/strategist', { model: HAIKU, effort: 'low', password })
      assert.equal(r.status, 200, r.text)
      assert.equal(svc.strategist!.model, HAIKU)
      await tick(0)
      assert.deepEqual(hosts(sent), ['api.anthropic.com'])
    } finally {
      server.close()
    }
  })
})

test('DS-6 an agent off for the lack of a key starts planning with another model only with the password', async () => {
  await wire(() => streamed(), async () => {
    // Flash at low costs less than Opus at high on every price: only that the plans start asks for the password.
    const { svc } = await service(config({ deepseekApiKey: DEEP_KEY, model: OPUS }))
    const { server, post, get, password } = await dashboard(svc)
    try {
      const S = await get<{ agents: unknown[] }>('/api/state')
      const page = pageFunctions<(b: unknown, form: unknown) => boolean>(['agentAiCostsMore'], { S })
      assert.equal(page(S.agents[0], { aiModel: FLASH, aiEffort: 'low' }), true, 'the page asks too')
      assert.equal((await post('/api/agents/0/settings', { aiModel: FLASH, aiEffort: 'low' })).status, 403)
      const r = await post('/api/agents/0/settings', { aiModel: FLASH, aiEffort: 'low', password })
      assert.equal(r.status, 200, r.text)
    } finally {
      server.close()
    }
  })
})

test('DS-6 no AI key at all: a Claude model is refused as before, a DeepSeek one says which key it needs', async () => {
  await wire(() => streamed(), async () => {
    const { svc } = await service(config())
    assert.throws(() => svc.setStrategist(OPUS, 'high', 'test'), /^Error: the strategist is off \(no ANTHROPIC_API_KEY\)$/)
    assert.throws(() => svc.setStrategist(FLASH, 'high', 'test'), /DeepSeek Flash needs the DeepSeek API key: DEEPSEEK_API_KEY is not set/)
  })
})

test('DS-6 a shadow entry whose provider has no key does not run; the log says why once', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, tick, shadows } = await service(config({ anthropicApiKey: CLAUDE_KEY }))
    svc.store.setKv('shadow_model', `${FLASH}:low,${SONNET}:low`)
    const lines: string[] = []
    const log = console.log
    console.log = (t: string) => void lines.push(t)
    try {
      await tick(0)
      await shadows()
      await tick(0)
      await shadows()
    } finally {
      console.log = log
    }
    assert.deepEqual(hosts(sent), Array(4).fill('api.anthropic.com'))
    const why = lines.filter(l => l.includes('deepseek-flash:low cannot run: no DEEPSEEK_API_KEY'))
    assert.equal(why.length, 1, lines.join('\n'))
  })
})
