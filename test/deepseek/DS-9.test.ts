// DS-9: the owner reads, next to the DeepSeek key, where the data goes, and what they read is true: every request of the
// service holds the team's data, their strategy and the chat, and nothing of the wallet's secrets.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Mnemonic } from '@multiversx/sdk-core'
import { CLAUDE_KEY, DEEP_KEY, FLASH, HAIKU, HTML, PRO, WORDS, config, dashboard, pageFunctions, service, streamed, wire } from './helpers.ts'

test('DS-9 what DeepSeek receives: the strategy, the team and the chat, never the recovery words, a wallet key or an AI key', async () => {
  await wire(() => streamed(), async sent => {
    const { svc, tick } = await service(config({ anthropicApiKey: CLAUDE_KEY, deepseekApiKey: DEEP_KEY, model: FLASH }))
    svc.store.updateSettings(0, { strategy: 'Grow slowly, strategymark.' })
    await tick(0)
    await svc.discuss('chatmark: how are we doing?', 'test')
    await svc.tick(0, 'ownermark: rest today', { scheduled: true })
    assert.deepEqual(sent.map(r => r.host), Array(3).fill('api.deepseek.com'))
    assert.match(sent[0]!.body, /strategymark/)
    assert.match(sent[0]!.body, /## Snapshot/)
    assert.match(sent[1]!.body, /chatmark/)
    assert.match(sent[2]!.body, /ownermark/)
    const key = Mnemonic.fromString(WORDS).deriveKey(0)
    assert.equal(key.generatePublicKey().toAddress('erd').toBech32(), svc.wallet(0).address, 'the key this wallet signs with')
    const raw = Buffer.from(key.hex(), 'hex')
    const secrets = [WORDS, WORDS.split(' ').slice(0, 2).join(' '), raw.toString('hex'), raw.toString('base64'), Buffer.from(raw.toString('hex')).toString('base64')]
    for (const r of sent) {
      for (const s of secrets) assert.ok(!r.body.includes(s), 'a wallet secret is in the request')
      assert.doesNotMatch(r.body, /claudemark|deepmark|BEGIN PRIVATE KEY/)
    }
  })
})

test('DS-9 the sentence stands next to the DeepSeek key, in plain words', async () => {
  const text = HTML.match(/const DEEPSEEK_DATA = '((?:[^'\\]|\\.)*)'/)?.[1]?.replaceAll("\\'", "'")
  assert.equal(text, "With a DeepSeek model, your team's data, your strategy text and the manager chat go to DeepSeek, a company in China, but never your wallet's keys or recovery words.")
  const load = HTML.match(/\nasync function loadKeys\(\) \{[\s\S]*?\n\}/)![0]
  assert.match(load, /if \(k\.key === 'DEEPSEEK_API_KEY'\) box\.append\(el\('div', \{ class: 'note', text: DEEPSEEK_DATA \}\)\)/)
  assert.match(HTML, /\n  key_DEEPSEEK_API_KEY: \['DeepSeek API key',/, 'its info bubble')
  // Owner-facing texts: no em dash, no comma right before the last "and" or "or".
  const mine = [text!, ...[...HTML.matchAll(/<p>[^`]*?DeepSeek[^`]*?<\/p>/g)].map(m => m[0])]
  for (const t of mine) assert.doesNotMatch(t, /\u2014|, (?:and|or) /, t)
})

test('DS-9 the models in the list: the two new ones first (DS-10), the price with its peak, the default unchanged', async () => {
  await wire(() => streamed(), async () => {
    const { svc } = await service(config({ anthropicApiKey: CLAUDE_KEY }))
    assert.deepEqual([svc.strategist!.model, svc.strategist!.effort], [HAIKU, 'high'], 'nothing switches by itself')
    const { server, get } = await dashboard(svc)
    try {
      const S = await get<{ instance: { models: Record<string, unknown>[] } }>('/api/state')
      assert.deepEqual(S.instance.models.map(m => m.label), ['DeepSeek Flash', 'DeepSeek V4 Pro', 'Haiku 5.5', 'Sonnet 5.5', 'Opus 5.5', 'Fable 5.2'])
      const options = pageFunctions<() => string[][]>(['aiModelOptions'], { S })()
      assert.deepEqual(options.slice(1, 3), [
        [FLASH, 'DeepSeek Flash · $0.15 / $0.6 per M tokens (peak $0.3 / $1.2), needs a key'],
        [PRO, 'DeepSeek V4 Pro · $0.66 / $1.98 per M tokens (peak $1.32 / $3.96), needs a key'],
      ])
      const hint = pageFunctions<(b: unknown, form: unknown) => string>(['ownAiHint'], { S })
      assert.match(hint({ ai: { model: HAIKU, effort: 'high', own: {} } }, { aiModel: FLASH, aiEffort: '' }), /DeepSeek Flash needs the DeepSeek API key: DEEPSEEK_API_KEY is not set\. Save that key first \(Keys on the dashboard\)\./)
    } finally {
      server.close()
    }
  })
})

test('DS-9 the security review has its section, with what stays open', () => {
  const review = readFileSync(new URL('../../docs/SECURITY-REVIEW.md', import.meta.url), 'utf8')
  const section = review.split(/\n(?=## )/).find(s => /^## DeepSeek/.test(s)) ?? ''
  assert.match(section, /\| Id \| Severity \| Finding \| Fix \|/)
  assert.match(section, /no live call to DeepSeek was made/i)
  for (let n = 1; n <= 9; n++) assert.match(section, new RegExp(`\\n\\| DS-${n} \\| `))
  assert.doesNotMatch(section.replace(/\s+/g, ' '), /\u2014|, (?:and|or) /, 'plain words: no em dash, no comma before and or or')
})
