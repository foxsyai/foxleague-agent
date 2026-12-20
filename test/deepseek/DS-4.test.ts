// DS-4: what a DeepSeek plan is booked at. Prices per million tokens from DeepSeek's page "Models & Pricing" (read
// 2026-12-20): twice as much in the peak hours, 01:00 to 04:00 and 06:00 to 10:00 UTC, Monday to Friday. The spend is
// never understated: where the hour is in doubt the peak price is booked.

import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { PRICES, Strategist, inPeakHours, priceRange, rateCards, usd } from '../../src/strategist/strategist.ts'
import { raisesAiSpend } from '../../src/web/server.ts'
import { DEEP_KEY, FLASH, HAIKU, OPUS, PRO, SONNET, config, planInput, service, streamed, wire } from './helpers.ts'

const at = (iso: string): number => Date.parse(iso)
// 2026-12-21 is a Monday.
const PEAK = ['2026-12-21T01:00:00Z', '2026-12-21T03:59:59.999Z', '2026-12-23T06:00:00Z', '2026-12-25T09:59:59.999Z']
const OFF = ['2026-12-21T00:59:59.999Z', '2026-12-21T04:00:00Z', '2026-12-22T05:59:59.999Z', '2026-12-25T10:00:00Z', '2026-12-26T02:00:00Z', '2026-12-27T08:00:00Z']
const near = (a: number, b: number, what: string): void => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}, expected ${b}`)

test('DS-4 the peak hours to the millisecond, weekends off, a time that cannot be read counts as peak', () => {
  for (const t of PEAK) assert.equal(inPeakHours(at(t)), true, t)
  for (const t of OFF) assert.equal(inPeakHours(at(t)), false, t)
  assert.equal(inPeakHours(Number.NaN), true)
  // A public holiday in China (1 October 2026, a Thursday) cannot be known here: booked at peak, never too low.
  assert.equal(inPeakHours(at('2026-10-01T02:00:00Z')), true)
})

test('DS-4 the two rate cards as DeepSeek lists them: cache miss, cache hit and output', () => {
  const u = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0 } as never
  const none = (): void => assert.fail('both models have a price')
  near(usd(FLASH, u, none, [at(OFF[0]!)]), 0.15 + 0.6 + 0.003, 'Flash off-peak')
  near(usd(FLASH, u, none, [at(PEAK[0]!)]), 0.3 + 1.2 + 0.006, 'Flash peak')
  near(usd(PRO, u, none, [at(OFF[0]!)]), 0.66 + 1.98 + 0.022, 'V4 Pro off-peak')
  near(usd(PRO, u, none, [at(PEAK[0]!)]), 1.32 + 3.96 + 0.044, 'V4 Pro peak')
  // Claude's price does not depend on the hour.
  for (const model of [HAIKU, SONNET, OPUS]) assert.equal(usd(model, u, none, [at(PEAK[0]!)]), usd(model, u, none, [at(OFF[0]!)]), model)
})

test('DS-4 a request that touches the peak hours at either end is booked at peak', async () => {
  const usage = { input_tokens: 200_000, output_tokens: 10_000, cache_read_input_tokens: 800_000 }
  const peak = (200_000 * 0.3 + 800_000 * 0.006 + 10_000 * 1.2) / 1e6
  const cases = [
    ['2026-12-21T00:58:00Z', '2026-12-21T01:02:00Z', peak], // ends inside
    ['2026-12-21T03:58:00Z', '2026-12-21T04:02:00Z', peak], // began inside
    ['2026-12-21T02:00:00Z', '2026-12-21T02:04:00Z', peak],
    ['2026-12-21T04:00:00Z', '2026-12-21T04:04:00Z', peak / 2],
    ['2026-12-26T02:00:00Z', '2026-12-26T02:04:00Z', peak / 2], // Saturday
  ] as const
  for (const [from, to, cost] of cases) {
    mock.timers.enable({ apis: ['Date'], now: at(from) })
    try {
      await wire(() => {
        mock.timers.setTime(at(to))
        return streamed({ model: FLASH, usage })
      }, async () => {
        const plan = await new Strategist(DEEP_KEY, FLASH, 'high').plan(planInput())
        near(plan.usage.usd, cost, `${from} to ${to}`)
      })
    } finally {
      mock.timers.reset()
    }
  }
})

test('DS-4 the chat and /ask are booked by the hour too', async () => {
  mock.timers.enable({ apis: ['Date'], now: at(PEAK[0]!) })
  try {
    await wire(() => streamed({ model: FLASH, text: 'ok', usage: { input_tokens: 1_000_000, output_tokens: 0 } }), async () => {
      const s = new Strategist(DEEP_KEY, FLASH, 'high')
      near((await s.discuss({ message: 'hi', source: 'test', defaultAgents: [0], agents: [], recent: [], digests: [] })).usd, 0.3, 'chat')
      near((await s.ask(planInput().snapshot, 'hi')).usd, 0.3, '/ask')
    })
  } finally {
    mock.timers.reset()
  }
})

test('DS-4 an answer without its token counts is an error: its cost is not known and the AI spend stays a number', async () => {
  const counts = [{}, { input_tokens: 1000 }, { output_tokens: 10 }, { input_tokens: null, output_tokens: 10 }, { input_tokens: '1000', output_tokens: 10 }, { input_tokens: -5, output_tokens: 10 }, { input_tokens: 1000, output_tokens: 10, cache_read_input_tokens: 'all' }]
  for (const usage of counts) {
    await wire(() => streamed({ model: FLASH, usage: usage as never }), async () => {
      const { svc, tick } = await service(config({ deepseekApiKey: DEEP_KEY, model: FLASH }))
      svc.store.setKv('model_usd_total', '1.5')
      assert.match(await tick(0), /DeepSeek did not say how many tokens its answer used/, JSON.stringify(usage))
      assert.equal(Number(svc.store.getKv('model_usd_total')), 1.5, `${JSON.stringify(usage)}: the total is still a number`)
    })
  }
})

test('DS-4 the password rule compares by the dearest card, in both directions', () => {
  assert.deepEqual(rateCards(FLASH), [PRICES[FLASH]!.price, PRICES[FLASH]!.peak])
  assert.deepEqual(priceRange(FLASH), { cheapest: [0.15, 0.6, 0.003], dearest: [0.3, 1.2, 0.006] })
  assert.deepEqual(priceRange(PRO), { cheapest: [0.66, 1.98, 0.022], dearest: [1.32, 3.96, 0.044] })
  const asks = (from: string, to: string): boolean => raisesAiSpend({ model: from, effort: 'high' }, { model: to, effort: 'high' })
  assert.equal(asks(HAIKU, FLASH), true, 'Haiku at its low card is cheaper than Flash at peak')
  assert.equal(asks(FLASH, HAIKU), true, 'Haiku on a long prompt is dearer than Flash off-peak')
  assert.equal(asks(FLASH, PRO), true)
  assert.equal(asks(PRO, FLASH), false)
  for (const model of [SONNET, OPUS]) {
    assert.equal(asks(model, FLASH), false, `${model} to Flash is cheaper on every price`)
    assert.equal(asks(model, PRO), false, `${model} to V4 Pro is cheaper on every price`)
    assert.equal(asks(PRO, model), true)
  }
})
