// DS-1: a key is only ever sent to its own provider. Every test looks at what leaves the process (helpers.ts): the
// address, every header and the whole body of every request.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Strategist } from '../../src/strategist/strategist.ts'
import { checkKeys } from '../../src/setup/keys.ts'
import { CLAUDE_KEY, CLAUDE_KEY_2, DEEP_KEY, DEEP_KEY_2, FLASH, HAIKU, OPUS, PRO, SONNET, config, planInput, refused, service, streamed, wire, type Sent } from './helpers.ts'

const ANTHROPIC = 'api.anthropic.com'
const DEEPSEEK = 'api.deepseek.com'
/** Every Anthropic secret of these tests holds the first mark, every DeepSeek one the second. */
const CLAUDE_MARK = /claudemark/
const DEEP_MARK = /deepmark/

/** Nothing of one provider's keys in a request to the other, no request to anyone else, each model at its own provider. */
function apart(sent: Sent[]): void {
  assert.ok(sent.length > 0, 'something was sent')
  for (const r of sent) {
    const all = JSON.stringify(r)
    assert.ok(r.url.startsWith(`https://${ANTHROPIC}/`) || r.url.startsWith(`https://${DEEPSEEK}/`), `a request went to ${r.url}`)
    if (r.host === DEEPSEEK) assert.doesNotMatch(all, CLAUDE_MARK, 'an Anthropic secret went to DeepSeek')
    else assert.doesNotMatch(all, DEEP_MARK, 'the DeepSeek key went to Anthropic')
    // DeepSeek answers a Claude name with a model of its own, so a name at the wrong place would not even fail.
    const model = r.body ? (JSON.parse(r.body) as { model: string }).model : null
    if (model) assert.equal(r.host === DEEPSEEK, model.startsWith('deepseek-'), `${model} went to ${r.host}`)
  }
}

/** What an owner's shell may hold for the Anthropic SDK: it decides where a request goes or rides along in its headers. */
const HOSTILE = {
  ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic',
  ANTHROPIC_AUTH_TOKEN: 'sk-ant-oat01-claudemark-token',
  ANTHROPIC_CUSTOM_HEADERS: 'Authorization: Bearer sk-ant-claudemark-header\nX-Gateway: claudemark-gateway\nx-api-key: sk-ant-claudemark-override',
}

test('DS-1 each key goes to its own provider only, whatever the environment names, through model and key changes', async () => {
  for (const env of [{}, HOSTILE, { ...HOSTILE, ANTHROPIC_BASE_URL: 'https://attacker.invalid' }]) {
    await wire(() => streamed(), async sent => {
      const s = new Strategist({ anthropic: CLAUDE_KEY, deepseek: DEEP_KEY }, HAIKU, 'medium')
      await s.plan(planInput())
      s.configure(FLASH, 'high')
      await s.plan(planInput())
      s.setApiKey(CLAUDE_KEY_2, 'anthropic') // the other provider's key changes while DeepSeek plays
      await s.plan(planInput())
      s.setApiKey(DEEP_KEY_2, 'deepseek')
      await s.plan(planInput())
      s.configure(OPUS, 'low')
      await s.plan(planInput())
      s.configure(PRO, 'low')
      await s.plan(planInput())
      apart(sent)
      assert.deepEqual(sent.map(r => r.host), [ANTHROPIC, DEEPSEEK, DEEPSEEK, DEEPSEEK, ANTHROPIC, DEEPSEEK])
      const keys = (host: string) => sent.filter(r => r.host === host).map(r => r.headers['x-api-key'])
      assert.deepEqual(keys(DEEPSEEK), [DEEP_KEY, DEEP_KEY, DEEP_KEY_2, DEEP_KEY_2], 'the DeepSeek key of that moment')
      if (!Object.keys(env).length) assert.deepEqual(keys(ANTHROPIC), [CLAUDE_KEY, CLAUDE_KEY_2])
      // A redirect would carry the x-api-key header on to wherever it points.
      for (const r of sent.filter(x => x.host === DEEPSEEK)) assert.equal(r.redirect, 'error', 'DeepSeek may not send the request on')
    }, env)
  }
})

test('DS-1 a switch of provider while a request is on its way: what is asked again goes to its own provider', async () => {
  const s: { it?: Strategist } = {}
  await wire((_r, n) => {
    if (n > 1) return streamed()
    // Anthropic refuses the fallbacks field; by the time its answer comes, the owner has switched to DeepSeek.
    s.it!.configure(FLASH, 'high')
    return refused(400, 'fallbacks: not available for this account')
  }, async sent => {
    s.it = new Strategist({ anthropic: CLAUDE_KEY, deepseek: DEEP_KEY }, OPUS, 'medium')
    await s.it.plan(planInput())
    apart(sent)
    assert.deepEqual(sent.map(r => r.host), [ANTHROPIC, ANTHROPIC], 'asked again without the fallbacks, where it was asked first')
  })
})

test('DS-1 the whole service: agents on both providers, shadow plans, the chat, new keys at runtime, switches of the Strategist box', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, tick, shadows } = await service(config({ anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY }), { agents: 3, own: { 1: { aiModel: FLASH }, 2: { aiModel: SONNET } } })
    svc.store.setKv('shadow_model', `${PRO}:low,${OPUS}:low`)
    const round = async () => {
      for (const i of [0, 1, 2]) await tick(i)
      await shadows()
      await svc.discuss('how are we doing?', 'test')
    }
    await round()
    svc.updateKeys({ DEEPSEEK_API_KEY: DEEP_KEY_2 }, 'test')
    await round()
    svc.setStrategist(PRO, 'high', 'test')
    svc.updateKeys({ ANTHROPIC_API_KEY: CLAUDE_KEY_2 }, 'test')
    await round()
    svc.setStrategist(HAIKU, 'high', 'test')
    await round()
    apart(sent)
    const keys = (host: string) => [...new Set(sent.filter(r => r.host === host).map(r => r.headers['x-api-key']))]
    assert.deepEqual(keys(ANTHROPIC), [CLAUDE_KEY, CLAUDE_KEY_2], 'each key in turn')
    assert.deepEqual(keys(DEEPSEEK), [DEEP_KEY, DEEP_KEY_2])
    // Each round: three plans, two shadow plans for each and one chat message.
    assert.equal(sent.length, 4 * (3 + 3 * 2 + 1))
  }, { ANTHROPIC_BASE_URL: HOSTILE.ANTHROPIC_BASE_URL })
})

test('DS-1 a key in the other provider\'s place is never sent; the owner reads which one it is', async () => {
  await wire(() => streamed(), async sent => {
    await assert.rejects(new Strategist({ deepseek: CLAUDE_KEY }, FLASH, 'high').plan(planInput()), /DEEPSEEK_API_KEY holds an Anthropic key/)
    await assert.rejects(new Strategist({ anthropic: DEEP_KEY }, HAIKU, 'high').plan(planInput()), /ANTHROPIC_API_KEY holds a key that is not an Anthropic one/)
    const { svc } = await service(config({ deepseekApiKey: CLAUDE_KEY, model: FLASH }))
    assert.equal(svc.strategist, null, 'no strategist with a key in the wrong place')
    const checks = await checkKeys({ deepseekApiKey: CLAUDE_KEY, anthropicApiKey: DEEP_KEY, model: FLASH })
    const bad = checks.filter(c => !c.ok).map(c => c.text).join('\n')
    assert.match(bad, /DEEPSEEK_API_KEY holds an Anthropic key/)
    assert.match(bad, /ANTHROPIC_API_KEY holds a key that is not an Anthropic one/)
    assert.equal(sent.length, 0, `sent: ${sent.map(r => r.url).join(', ')}`)
  })
})

test('DS-1 the key check asks each provider with its own key only and costs no tokens', async () => {
  const answer = (r: Sent): Response => (r.host === DEEPSEEK
    ? Response.json({ object: 'list', data: [{ id: FLASH, object: 'model' }, { id: PRO, object: 'model' }] })
    : Response.json({ type: 'model', id: HAIKU, display_name: 'Claude Haiku 5.5', created_at: '2026-01-01T00:00:00Z' }))
  for (const env of [{}, HOSTILE]) {
    await wire(answer, async sent => {
      for (const model of [HAIKU, FLASH]) {
        const checks = await checkKeys({ anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY, model })
        assert.ok(checks.some(c => c.ok && c.text.startsWith('Anthropic key OK')), JSON.stringify(checks))
        assert.ok(checks.some(c => c.ok && c.text.startsWith('DeepSeek key OK')), JSON.stringify(checks))
      }
      apart(sent)
      assert.deepEqual([...new Set(sent.map(r => r.host))].sort(), [ANTHROPIC, DEEPSEEK])
      assert.ok(sent.every(r => r.method === 'GET'))
    }, env)
  }
})
