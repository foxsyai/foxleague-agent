// DS-10: the owner's order of the model list (20 Dec 2026). First the greyed-out "Local model (coming soon)", then the
// two DeepSeek models, then the Claude models from the least to the most capable. The default stays Haiku 5.5 at high:
// the order picks nothing. The password still follows the prices, never the place in the list (LIST-7, DS-4).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MODELS } from '../../src/strategist/strategist.ts'
import { DEFAULT_AI } from '../../src/store/settings.ts'

test('DS-10 the list: Local model (coming soon), DeepSeek Flash, DeepSeek V4 Pro, then Haiku 5.5, Sonnet 5.6, Opus 5.6 and Fable 5.2', () => {
  assert.deepEqual(Object.keys(MODELS), ['deepseek-flash', 'deepseek-v4-pro', 'claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6', 'claude-fable-5-2'])
  const page = readFileSync(new URL('../../src/web/dashboard.html', import.meta.url), 'utf8')
  const local = page.indexOf("text: 'Local model (coming soon)'")
  const models = page.indexOf('for (const m of i.models) sm.append(')
  assert.ok(local > 0 && models > local, 'the greyed-out entry goes in before the models')
})

test('DS-10 the order picks nothing: a new install still plays Haiku 5.5 at high', () => {
  assert.deepEqual(DEFAULT_AI, { model: 'claude-haiku-5-5', effort: 'high' })
})
