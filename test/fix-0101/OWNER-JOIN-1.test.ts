// OWNER-JOIN-1 (the owner, 1 Jan 2027): a join the owner asks for themselves takes its seat even when the field check
// would stay out. The owner created a private Bronze round robin (100 FOXSY), invited the team of agent 7 to it and sent
// `/do 7 join tournament T7854`. That team had 3 Legendaries injured and 5 starters banned that day, so 3 seated teams
// read clearly stronger and the join rule refused the seat: "no real chance of the top three". Whether that chance is
// worth 100 FOXSY is the owner's own choice. The field check alone steps aside, for the owner's own action only
// (`byOwner`, which the JSON form of Telegram /do carries): the schedule, the invitation, the limits, the caps, the 1v1
// rules and the kill switch hold as before, and a join of the agent's own keeps the field check.
// OWNER-JOIN-2: the answer and the log say what the check read. A live join dropped the notes of its rules.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as pathJoin } from 'node:path'
import { Mnemonic } from '@multiversx/sdk-core'
import type { Config } from '../../src/config.ts'
import { parseAction, type PlannedAction } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { Service } from '../../src/service.ts'
import { parseCommand } from '../../src/telegram/telegram.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { TEST_SETTINGS, dryWallet, liveWallet, rivalSquad, setup, snapshot, tournament, withLive } from '../fixtures.ts'

const H = 3600_000
const ID = 7854
const join = { type: 'join_tournament' as const, tournament_id: ID }
const seated = [501, 502, 503, 504].map(id => ({ user_id: id, wallet_address: `erd1seat${id}` }))
/** T7854: a private Bronze round robin of up to 8 teams at 100 FOXSY, 4 seated, our team invited. */
const cup = (more: Record<string, unknown> = {}, detail: Record<string, unknown> = {}) => ({
  ...(tournament(ID, { tier: 'bronze', format: 'round_robin', is_private: true, max_teams: 8, min_teams: 4, entry_fee_foxsy: 100, round_interval_minutes: 60, ...more }, seated) as object),
  user_can_join_private: true, ...detail,
}) as unknown as TournamentDetail
/** Our eleven is 11 x 140 = 1540 at full condition, our ELO 1200: three seats clearly stronger, one even. */
const STRONG = seated.map((p, i) => ({ userId: p.user_id, ...(i < 3 ? { strength: 1900, elo: 1300 } : { strength: 1500, elo: 1190 }) }))
const UNREAD = seated.map(p => ({ userId: p.user_id, strength: null, elo: null }))
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: TEST_SETTINGS, now: new Date(), tournament: cup(), field: STRONG, ...more })
const owner = (more: Partial<RulesContext> = {}) => ctx({ byOwner: true, ...more })

test('OWNER-JOIN-1 three clearly stronger seated teams: refused for the agent, a seat for the owner', () => {
  const s = snapshot()
  const own = checkAction(join, s, ctx())
  assert.equal(own.ok, false)
  assert.match(own.refusal!, /^3 seated teams are clearly stronger \(.*\): no real chance of the top three$/)
  const v = checkAction(join, s, owner())
  assert.equal(v.ok, true, v.refusal)
  assert.equal(v.foxsy, wholeToAtomic(100), 'the entry is counted like any other')
  // What the check read stays with the verdict.
  assert.equal(v.notes.length, 1)
  assert.match(v.notes[0]!, /^the field check was skipped for the owner's own join: 3 seated teams are clearly stronger \(/)
  // A free Bronze seat is the owner's too.
  const free = checkAction(join, s, owner({ tournament: cup({ entry_fee_foxsy: 0 }) }))
  assert.equal(free.ok, true, free.refusal)
  assert.deepEqual([free.facts.free, free.notes.length], [true, 1])
  // A field the check takes anyway: nothing was skipped, nothing is said, for either.
  const even = { field: STRONG.slice(1) }
  assert.deepEqual([checkAction(join, s, ctx(even)).ok, checkAction(join, s, owner(even)).ok, checkAction(join, s, owner(even)).notes], [true, true, []])
})

test('OWNER-JOIN-1 a field that could not be read does not refuse the owner either', () => {
  const noElo = snapshot()
  noElo.profile!.elo_rating = undefined as never
  const cases: [string, ReturnType<typeof snapshot>, Partial<RulesContext>, RegExp, RegExp][] = [
    ['no field', snapshot(), { field: undefined }, /^the seated teams could not be read: no field is entered blind$/, /own join: the seated teams could not be read$/],
    ['unread seats', snapshot(), { field: UNREAD }, /^4 seated teams could not be read: no field is entered blind$/, /own join: 4 seated teams could not be read$/],
    ['our own ELO', noElo, {}, /^your own ELO could not be read: no field is judged blind$/, /own join: your own ELO could not be read$/],
  ]
  for (const [what, s, more, refused, said] of cases) {
    assert.match(checkAction(join, s, ctx(more)).refusal ?? '', refused, what)
    const v = checkAction(join, s, owner(more))
    assert.equal(v.ok, true, `${what}: ${v.refusal}`)
    assert.equal(v.notes.length, 1, what)
    assert.match(v.notes[0]!, said, what)
  }
})

test('OWNER-JOIN-1 everything else still refuses the owner\'s join, with the same strong field', () => {
  const s = snapshot()
  const why = (more: Partial<RulesContext>, at = s) => checkAction(join, at, owner(more)).refusal ?? 'ok'
  // The schedule: a squad at the floor and a match of the tournament every 5 minutes.
  const tired = snapshot()
  for (const p of tired.players) p.condition = 30
  assert.match(why({ tournament: cup({ min_teams: 8, round_interval_minutes: 5 }) }, tired), /^the schedule would wear the squad down/)
  const blind = snapshot()
  blind.auth!.myTournaments = null as never
  assert.match(why({}, blind), /^your current tournaments could not be read: not taking on another schedule blind$/)
  // The invitation: none, and unread.
  for (const no of [false, undefined]) assert.match(why({ tournament: cup({}, { user_can_join_private: no }) }), /is private and this team is not invited/)
  // The owner's money: the largest entry, Gold off and the FOXSY in the wallet.
  assert.match(why({ settings: { ...TEST_SETTINGS, maxEntryFeeFoxsy: 99 } }), /^entry fee 100 exceeds the per-action maximum 99$/)
  assert.match(why({ tournament: cup({ tier: 'gold' }), settings: { ...TEST_SETTINGS, entryFeesGold: [] } }), /^Gold is off for this agent/)
  const poor = snapshot()
  poor.chain!.foxsy = wholeToAtomic(99)
  assert.match(why({}, poor), /^needs 100 FOXSY, wallet holds less/)
  // FoxLeague's gates and what is paid only once.
  assert.match(why({ pendingJoin: true }), /already paid and waiting for FoxLeague's confirmation/)
  assert.match(why({ tournament: cup({ deadline: new Date(Date.now() + 60_000).toISOString() }) }), /registration deadline is in/)
  assert.match(why({ tournament: cup({ max_teams: 4 }) }), /is full$/)
  assert.match(why({ tournament: cup({ ovr_min: null, ovr_max: 20 }), bestXiOvr: null }), /best XI OVR could not be read/)
  assert.match(why({ tournament: cup({ sc_tournament_id: null }) }), /is not on chain yet/)
  // A squad that cannot play at the start: eight of the 18 out past it leave ten.
  const thin = snapshot()
  for (const p of thin.players.slice(0, 8)) p.injuredUntil = new Date(Date.now() + 48 * H).toISOString()
  assert.notEqual(why({}, thin), 'ok')
  assert.equal(why({}, thin), checkAction(join, thin, ctx({ field: [] })).refusal)
})

test('OWNER-JOIN-1 guard: a 1v1 and a Champions FoxLeague answer the owner as they answer the agent', () => {
  const s = snapshot()
  const duel = tournament(ID, { max_teams: 2, min_teams: 2, creator_user_id: 501 }, [seated[0]!]) as TournamentDetail
  const rivals = [{ userId: 501, elo: 1150, strength: 1400 }, { userId: 501, elo: 1400, strength: 1400 }, { userId: 501, elo: 1200, strength: 1900 }, { userId: 501, elo: 1250, strength: 1600 }, { userId: 501, elo: null, strength: null }]
  const said = rivals.map(opponent => {
    const both = [false, true].map(byOwner => checkAction(join, s, ctx({ tournament: duel, opponent, field: undefined, byOwner })))
    assert.deepEqual(both[1], both[0])
    return both[1]!.ok ? 'ok' : both[1]!.refusal!
  })
  assert.equal(said[0], 'ok')
  for (const [i, words] of [/far stronger/, /squad is stronger/, /win chance/, /could not be read/].entries()) assert.match(said[i + 1]!, words)

  const lk = tournament(ID, { format: 'league_knockout', max_teams: 36, min_teams: 36, tier: 'gold', entry_fee_foxsy: 5000, deadline: new Date(Date.now() + 48 * H).toISOString(), starts_at: new Date(Date.now() + 49 * H).toISOString() }, seated) as TournamentDetail
  const invitation = { tournament_id: ID, can_accept: true, expires_at: new Date(Date.now() + 24 * H).toISOString() } as never
  for (const inv of [invitation, 'not invited' as const, null]) {
    const both = [false, true].map(byOwner => checkAction(join, s, ctx({ tournament: lk, invitation: inv, byOwner })))
    assert.deepEqual(both[1], both[0])
    assert.equal(both[1]!.ok, inv === invitation)
  }
})

/** An executor over T7854 with four seated teams far above ours (25 a stat against 20, ELO 1300), and what it sent and asked. */
function world(more: Record<string, unknown> = {}) {
  const sent: string[] = []
  const seats: unknown[] = []
  const m = setup({
    chain: { send: async (tx: { data?: string }) => { sent.push(Buffer.from(String(tx.data ?? ''), 'base64').toString()); return 'hash1' } },
    fox: { tournament: async () => cup(), user: async () => ({ elo_rating: 1300 }), ...rivalSquad(25), joinTournament: async (_w: unknown, id: number, hash?: string) => { seats.push([id, hash]); return {} }, ...more },
  })
  const run = async (wallet: typeof liveWallet, byOwner: boolean) => {
    const [r] = await m.exec.run(m.agent(), wallet, snapshot(), [{ action: join, reason: byOwner ? 'owner (Telegram /do)' : 'plan', ...(byOwner ? { byOwner: true as const } : {}) }])
    return r!
  }
  const row = () => m.store.activity(0, 1)[0]!
  return { ...m, sent, seats, run, row }
}

test('OWNER-JOIN-1 through the executor, live: the agent\'s join is refused with nothing signed, the owner\'s is paid once and seated', async () => {
  const w = world()
  await withLive(w.store, async () => {
    const own = await w.run(liveWallet, false)
    assert.equal(own.status, 'refused')
    assert.match(own.summary, /4 seated teams are clearly stronger/)
    assert.deepEqual([w.sent.length, w.seats.length], [0, 0])
    const r = await w.run(liveWallet, true)
    assert.equal(r.status, 'confirmed', r.summary)
    assert.equal(w.sent.length, 1)
    assert.deepEqual(w.seats, [[ID, 'hash1']])
    assert.ok(r.costUsd > 0, 'booked against the caps')
    assert.equal((JSON.parse(w.row().detail!) as { byOwner?: boolean }).byOwner, true)
  })
})

test('OWNER-JOIN-2 the owner\'s answer and the log say what the skipped check read, live as in a dry run', async () => {
  const live = world()
  await withLive(live.store, async () => {
    const r = await live.run(liveWallet, true)
    assert.match(r.summary, /: seated; cost ~\$[\d.]+ \(100 FOXSY \+ fees\); the field check was skipped for the owner's own join: 4 seated teams are clearly stronger \(/)
    assert.equal(live.row().summary, r.summary)
  })
  // The payment reverted: the same words, since the seat was asked for with them.
  const reverted = world()
  Object.assign((reverted.exec as unknown as { d: { chain: object } }).d.chain, { waitForOutcome: async () => ({ kind: 'failed', reason: 'x' }) })
  await withLive(reverted.store, async () => {
    const r = await reverted.run(liveWallet, true)
    assert.equal(r.status, 'failed')
    assert.match(r.summary, /the field check was skipped for the owner's own join/)
  })
  const dry = await world().run(dryWallet, true)
  assert.equal(dry.status, 'dry_run', dry.summary)
  assert.match(dry.summary, /the field check was skipped for the owner's own join: 4 seated teams are clearly stronger/)
  // Nobody of the field could be read.
  const fail = async () => { throw new Error('offline') }
  const unread = await world({ user: fail, team: fail, players: fail }).run(dryWallet, true)
  assert.equal(unread.status, 'dry_run', unread.summary)
  assert.match(unread.summary, /own join: 4 seated teams could not be read/)
  // A free seat is told too.
  const free = world({ tournament: async () => cup({ entry_fee_foxsy: 0 }) })
  await withLive(free.store, async () => assert.match((await free.run(liveWallet, true)).summary, /: seated \(free\); the field check was skipped/))
})

test('OWNER-JOIN-1 through the executor: the daily cap, the kill switch and a pause still stop the owner\'s join before a signature', async () => {
  const w = world()
  await withLive(w.store, async () => {
    w.store.updateSettings(0, { ...TEST_SETTINGS, dailyCapUsd: 0.01 })
    const cap = await w.run(liveWallet, true)
    assert.equal(cap.status, 'refused')
    assert.match(cap.summary, /daily/)
    w.store.updateSettings(0, TEST_SETTINGS)
    w.store.setPaused(0, true)
    assert.match((await w.run(liveWallet, true)).summary, /the agent is paused/)
    w.store.setPaused(0, false)
    w.store.setKillSwitch(true)
    assert.match((await w.run(liveWallet, true)).summary, /kill switch is on/)
  })
  assert.deepEqual([w.sent.length, w.seats.length], [0, 0])
})

/** A service whose executor and tick only keep what they are handed. */
function svcOf(t: TestContext) {
  const dir = mkdtempSync(pathJoin(tmpdir(), 'foxagent-owner-join-'))
  const svc = new Service({
    mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9',
    gatewayRps: 5, apiRps: 1, foxleagueRps: 5, anthropicApiKey: 'test-key', model: 'claude-haiku-5-5', telegramToken: undefined, telegramChatId: undefined,
    isServer: false, defaultDryRun: true, maxAgents: 5,
  } as Config)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  svc.ensureAgents()
  const ran: PlannedAction[] = []
  const asked: unknown[][] = []
  const unread = new Proxy({}, { get: () => () => { throw new Error('not read in this test') } })
  Object.assign(svc as object, {
    chain: unread, fox: unread, tickRefusal: () => null, tick: async (...args: unknown[]) => void asked.push(args),
    executor: { liveEnabled: false, run: async (_a: unknown, _w: unknown, _s: unknown, p: PlannedAction[]) => (ran.push(...p), p.map(x => ({ action: x.action, reason: x.reason, status: 'dry_run', summary: 'x', costUsd: 0 }))) },
  })
  const send = (text: string) => {
    const c = parseCommand(text)!
    return svc.command(c.command, c.args, c.rawArgs)
  }
  return { ran, asked, send }
}

test('OWNER-JOIN-3 /help names the JSON form as the one for a join the field check would refuse', async t => {
  const { send } = svcOf(t)
  const line = (await send('/help')).split('\n').find(l => l.startsWith('/do N'))!
  assert.match(line, /one-off action \(same executor and caps\)/)
  const json = line.match(/\/do N (\{.*?\})/)?.[1]
  assert.ok(json, line)
  assert.deepEqual(parseAction(JSON.parse(json)), { type: 'join_tournament', tournament_id: 1234 }, 'an action as it stands')
  assert.match(line, /stronger/)
})

test('OWNER-JOIN-1 guard: a /do in words goes to the model and carries no mark of the owner; the JSON one does', async t => {
  const { ran, asked, send } = svcOf(t)
  await send(`/do 1 join tournament T${ID}`)
  assert.equal(ran.length, 0)
  assert.deepEqual(asked, [[0, `join tournament T${ID}`, { loud: true }]])
  await send(`/do 1 ${JSON.stringify(join)}`)
  assert.deepEqual(ran, [{ action: join, reason: 'owner (Telegram /do)', byOwner: true }])
  // The mark is the service's own: a field of that name in an action's JSON is never read.
  await send(`/do 1 ${JSON.stringify({ ...join, byOwner: false })}`)
  assert.deepEqual(ran[1], ran[0])
})
