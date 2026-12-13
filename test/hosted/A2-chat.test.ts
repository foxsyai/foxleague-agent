// A-2 of the Tier 5 plan (2026-12-12, sections 4.4 and 4.5; "Not built tonight" item 3 of the night's choices): the
// hosted chat. A player asks the team's manager in the app; the host answers on its next tick with one model call whose
// only tool acted on is propose_strategy (the player taps Apply), at most 10 a 14:00 UTC game day for each team, each
// call metered like a plan (kind chat). Past the slow band, at the stop band, at the fleet's cap or at the day's count
// the player gets a fixed answer and no model is asked. The backend's chat route is A-8 and not built yet: the host
// side is written against the shape in src/hosted/backend.ts (GET /api/agent/host/chat, POST .../chat/{id}/reply).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostTick, loadMemory, type HostWorld } from '../../src/hosted/process.ts'
import { HostBackendClient } from '../../src/hosted/backend.ts'
import { CHAT_PER_DAY } from '../../src/hosted/chat.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { Store } from '../../src/store/db.ts'
import type { HostedChatAnswer } from '../../src/strategist/strategist.ts'
import { ADDR, OTHER } from '../fixtures.ts'
import { BASE, SERVICE_TOKEN, fakeBackend, fakeChain, withFake, type FakeChat, type FakeWorld } from './fake-backend.ts'

const NOW = new Date('2026-12-12T10:00:00Z')

const usage = { inputTokens: 20_000, outputTokens: 900, cacheReadTokens: 55_000, cacheWriteTokens: 0, usd: 0.0051, servedBy: HOSTED.model }

/** A host world on the fake whose model answers every chat with `answer`; every plan is a moment old (none is due). */
function worldOf(fake: FakeWorld, answer: (request: string) => HostedChatAnswer, store = new Store('', ':memory:')) {
  const chats: string[] = []
  const plans: string[] = []
  const memory = loadMemory(store)
  for (const t of fake.teams) memory.askedAt.set(t.user_id, NOW.getTime())
  const w: HostWorld = {
    backend: new HostBackendClient({ baseUrl: BASE, serviceToken: SERVICE_TOKEN }),
    foxleagueUrl: BASE,
    chain: fakeChain,
    planner: {
      planFromRequest: async (request: string) => {
        plans.push(request)
        throw new Error('no plan in these tests')
      },
      chatFromRequest: async (request: string) => {
        chats.push(request)
        return answer(request)
      },
    },
    store,
    memory,
    now: () => NOW,
    log: () => {},
  }
  return { w, chats, plans, store }
}

const message = (id: number, text: string, user_id = 1): FakeChat => ({ id, user_id, at: NOW.toISOString(), text })

test('A2-13a a message gets one model call: the reply and the strategy it proposes go back, the call metered as chat', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }])
  fake.chatEnabled = true
  fake.chat.push({ ...message(5, 'Play more casual games and keep the old guys rested.'), recent: [{ from: 'manager', text: 'Earlier answer.' }] })
  const { w, chats, plans } = worldOf(fake, () => ({ reply: 'Will do: more casual games, the veterans rested.', proposal: { strategy: 'Hunter (level 3 of 6): play casual games daily; rest cards over 30 years.', changes: 'More casual games.' }, usage, outcome: 'reply' }))
  await withFake(fake, () => hostTick(w))
  assert.equal(chats.length, 1)
  assert.equal(plans.length, 0)
  const req = chats[0]!
  assert.match(req, /Play more casual games and keep the old guys rested\./)
  assert.match(req, /Earlier answer\./, 'the recent chat goes with it')
  assert.match(req, /propose_strategy/)
  assert.ok(!req.includes(ADDR), 'the wallet is never in the request')
  const usages = fake.calls('POST /api/agent/host/usage').map(s => s.body as { user_id: number; kind: string; usd_micro: number })
  assert.deepEqual(usages.map(u => [u.user_id, u.kind, u.usd_micro]), [[1, 'chat', 5_100]])
  const reply = fake.chat[0]!.reply as { user_id: number; text: string; strategy: string | null; changes: string | null; usage_id: number | null }
  assert.equal(reply.user_id, 1)
  assert.equal(reply.text, 'Will do: more casual games, the veterans rested.')
  assert.match(reply.strategy!, /^Hunter \(level 3 of 6\)/)
  assert.equal(reply.changes, 'More casual games.')
  assert.equal(reply.usage_id, 701)
  // A chat never plans, proposes an action or moves anything.
  assert.equal(fake.calls('POST /api/agent/host/plans').length, 0)
  assert.deepEqual(fake.sent.filter(s => s.method !== 'GET' && !s.url.pathname.startsWith('/api/agent/host/')), [])
})

test(`A2-13b ${CHAT_PER_DAY} messages a 14:00 UTC game day for each team: the next gets a fixed answer, no model asked`, async () => {
  assert.equal(CHAT_PER_DAY, 10)
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }, { user_id: 2, wallet: OTHER }])
  fake.chatEnabled = true
  for (let i = 1; i <= CHAT_PER_DAY + 1; i++) fake.chat.push(message(i, `question ${i}`))
  fake.chat.push(message(100, 'the other team asks', 2))
  const { w, chats, store } = worldOf(fake, () => ({ reply: 'An answer.', proposal: null, usage, outcome: 'reply' }))
  await withFake(fake, () => hostTick(w))
  assert.equal(chats.length, CHAT_PER_DAY + 1, 'ten for team 1, one for team 2')
  const eleventh = fake.chat.find(m => m.id === CHAT_PER_DAY + 1)!.reply as { text: string; usage_id: number | null; strategy: string | null }
  assert.match(eleventh.text, /10 messages/)
  assert.match(eleventh.text, /14:00 UTC/)
  assert.equal(eleventh.usage_id, null)
  assert.equal(eleventh.strategy, null)
  assert.equal(fake.calls('POST /api/agent/host/usage').length, CHAT_PER_DAY + 1)
  // The next game day (after 14:00 UTC) the count starts again.
  fake.chat.push(message(200, 'a new day'))
  const later = worldOf(fake, () => ({ reply: 'Fresh answer.', proposal: null, usage, outcome: 'reply' }), store)
  later.w.now = () => new Date('2026-12-12T14:30:00Z')
  await withFake(fake, () => hostTick(later.w))
  assert.equal(later.chats.length, 1)
  assert.equal((fake.chat.find(m => m.id === 200)!.reply as { text: string }).text, 'Fresh answer.')
})

test('A2-13c past the slow band, at the stop band and at the fleet\'s cap the player is told and no model is asked; with chat off nothing is read', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR, spend_usd_micro: 10_500_000 }, { user_id: 2, wallet: OTHER, spend_usd_micro: 15_000_000 }])
  fake.chatEnabled = true
  fake.chat.push(message(1, 'hello', 1), message(2, 'hello', 2))
  const { w, chats } = worldOf(fake, () => ({ reply: 'never', proposal: null, usage, outcome: 'reply' }))
  await withFake(fake, () => hostTick(w))
  assert.equal(chats.length, 0)
  for (const m of fake.chat) assert.match((m.reply as { text: string }).text, /budget/)
  const capped = fakeBackend([{ user_id: 1, wallet: ADDR }])
  capped.chatEnabled = true
  capped.fleetCapReached = true
  capped.chat.push(message(3, 'hello'))
  const c = worldOf(capped, () => ({ reply: 'never', proposal: null, usage, outcome: 'reply' }))
  await withFake(capped, () => hostTick(c.w))
  assert.equal(c.chats.length, 0)
  assert.match((capped.chat[0]!.reply as { text: string }).text, /today/)
  const off = fakeBackend([{ user_id: 1, wallet: ADDR }])
  off.chat.push(message(4, 'hello'))
  const o = worldOf(off, () => ({ reply: 'never', proposal: null, usage, outcome: 'reply' }))
  await withFake(off, () => hostTick(o.w))
  assert.equal(o.chats.length, 0)
  assert.equal(off.calls('GET /api/agent/host/chat').length, 0, 'the switch off: the host does not even read the messages')
})

test('A2-13d a strategy over 1,500 characters is not offered, the reply says so; a refused or cut-off answer offers none', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }])
  fake.chatEnabled = true
  fake.chat.push(message(1, 'rewrite everything'), message(2, 'again'), message(3, 'once more'))
  const answers: HostedChatAnswer[] = [
    { reply: 'Here it is.', proposal: { strategy: 'x'.repeat(1_501), changes: 'all' }, usage, outcome: 'reply' },
    { reply: 'The manager cannot answer that.', proposal: null, usage, outcome: 'refused' },
    { reply: 'Partial', proposal: null, usage, outcome: 'cut_off' },
  ]
  const { w } = worldOf(fake, () => answers.shift()!)
  await withFake(fake, () => hostTick(w))
  const r1 = fake.chat[0]!.reply as { text: string; strategy: string | null }
  assert.equal(r1.strategy, null)
  assert.match(r1.text, /1,500/)
  for (const m of fake.chat.slice(1)) assert.equal((m.reply as { strategy: string | null }).strategy, null)
  assert.equal(fake.calls('POST /api/agent/host/usage').length, 3, 'every answered call is metered, a refused one too')
})

test('A2-13e a reply the backend did not take is sent again without asking twice; usage it could not record holds the team\'s next message', async () => {
  const fake = fakeBackend([{ user_id: 1, wallet: ADDR }])
  fake.chatEnabled = true
  fake.chat.push(message(1, 'first'))
  let down = true
  fake.routes.set('POST /api/agent/host/chat/1/reply', s => {
    if (down) return { status: 503, body: { success: false, error: 'busy' } }
    fake.chat[0]!.reply = s.body
    return { body: { success: true, data: { id: 1 } } }
  })
  const store = new Store('', ':memory:')
  const one = worldOf(fake, () => ({ reply: 'Only once.', proposal: null, usage, outcome: 'reply' }), store)
  await withFake(fake, () => hostTick(one.w))
  assert.equal(one.chats.length, 1)
  assert.equal(fake.chat[0]!.reply, undefined)
  down = false
  const two = worldOf(fake, () => ({ reply: 'Asked again!', proposal: null, usage, outcome: 'reply' }), store)
  await withFake(fake, () => hostTick(two.w))
  assert.equal(two.chats.length, 0, 'the model is not asked twice for one message')
  const delivered: unknown = fake.chat[0]!.reply
  assert.equal((delivered as { text: string }).text, 'Only once.')
  // Usage the backend could not record: kept, and the team's next message waits until it is.
  const lost = fakeBackend([{ user_id: 1, wallet: ADDR }])
  lost.chatEnabled = true
  lost.chat.push(message(1, 'one'), message(2, 'two'))
  lost.routes.set('POST /api/agent/host/usage', () => ({ status: 503, body: { success: false, error: 'busy' } }))
  const s3 = new Store('', ':memory:')
  const three = worldOf(lost, () => ({ reply: 'Answer.', proposal: null, usage, outcome: 'reply' }), s3)
  await withFake(lost, () => hostTick(three.w))
  assert.equal(three.chats.length, 1, 'the second message waits: the first call is not recorded yet')
  assert.equal((lost.chat[0]!.reply as { usage_id: number | null }).usage_id, null)
  assert.equal(lost.chat[1]!.reply, undefined)
  assert.equal(loadMemory(s3).unrecorded.get(1)?.kind, 'chat')
})
