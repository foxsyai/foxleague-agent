// R129A-1 (low, AI spend, the review of PR #129, 20 Dec 2026): the check of a DeepSeek answer's token counts took any
// count of zero or more, so an answer whose prompt came as zero tokens (a placeholder `usage` that the real counts never
// replaced) was booked at $0 or at its output only. Every request carries the system prompt and the manual, so a prompt
// of zero tokens is a count that was not given: its cost is not known and nothing of the answer runs (rule 4). A prompt
// read wholly from DeepSeek's cache is a real count and is booked. R129A-1 failed on 58353ee.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEEP_KEY, FLASH, config, service, streamed, wire } from '../deepseek/helpers.ts'

test('R129A-1 a DeepSeek answer whose prompt counts zero tokens is refused: its cost is not known', async () => {
  const counts = [
    { input_tokens: 0, output_tokens: 10 },
    { input_tokens: 0, output_tokens: 0 },
    { input_tokens: 0, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  ]
  for (const usage of counts) {
    await wire(() => streamed({ model: FLASH, usage }), async () => {
      const { svc, tick } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }))
      svc.store.setKv('model_usd_total', '1.5')
      assert.match(await tick(0), /DeepSeek did not say how many tokens its answer used/, JSON.stringify(usage))
      assert.equal(Number(svc.store.getKv('model_usd_total')), 1.5, `${JSON.stringify(usage)}: nothing was booked`)
    })
  }
})

test('R129A-1 a prompt read wholly from the cache is a real count: the plan runs and its cost is booked', async () => {
  const usage = { input_tokens: 0, output_tokens: 10, cache_read_input_tokens: 120_000 }
  await wire(() => streamed({ model: FLASH, usage }), async () => {
    const { svc, tick } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }))
    svc.store.setKv('model_usd_total', '1.5')
    assert.doesNotMatch(await tick(0), /did not say how many tokens/)
    assert.ok(Number(svc.store.getKv('model_usd_total')) > 1.5, 'the cache read is booked')
  })
})
