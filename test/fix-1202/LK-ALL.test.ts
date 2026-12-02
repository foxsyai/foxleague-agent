// LK-ALL (the owner, 2026-12-02): FoxLeague pays the prize of its Champions FoxLeague to the top 24 of the 36 teams
// (4 / 2 / 1 shares), so the owner wants every invitation taken. Edition I (T4122, invitations of 1 Dec): 9 of the
// owner's 10 teams were invited and only 5 kept a seat. Agent 4 was refused by the rule that kept a team out when 24
// or more invited teams were clearly stronger, agents 1 and 8 judged the fee above the prize they could expect, and
// agent 9 accepted and then left, which closes an invitation for good (FoxLeague's join gate: "You left this
// tournament, so your invitation is closed.").
// Now: plain code puts the accept first in each plan of an agent with an invitation it can accept; the executor
// checks it like any join (the owner's limits, the funds, a fresh read of the invitation); the invited field and the
// schedule no longer refuse it; and the agent never leaves such a seat (the owner still may).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { ACCEPT_REASON, withInvitationAccepts } from '../../src/executor/invitations.ts'
import type { PlannedAction } from '../../src/executor/actions.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const lk = (more: Record<string, unknown> = {}) => tournament(3001, { format: 'league_knockout', max_teams: 36, min_teams: 36, tier: 'gold', entry_fee_foxsy: 5000, round_interval_minutes: 60, deadline: new Date(Date.now() + 48 * H).toISOString(), starts_at: new Date(Date.now() + 49 * H).toISOString(), ...more }) as TournamentDetail
const invitation = (more: Record<string, unknown> = {}) => ({ tournament_id: 3001, title: 'Champions FoxLeague', tier: 'gold', entry_fee_foxsy: 5000, wave: 1, expires_at: new Date(Date.now() + 24 * H).toISOString(), seats_lock_at: new Date(Date.now() + 36 * H).toISOString(), can_accept: true, refusal: null, prize_atomic: null, ...more })
const join = { type: 'join_tournament' as const, tournament_id: 3001 }
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS, maxEntryFeeFoxsy: 10_000, entryFeesGold: [5000] }, now: new Date(), tournament: lk(), invitation: invitation(), ...more } as RulesContext)
/** The owner's limits of the owner's agents: Gold on, 5,000 FOXSY within the maximum entry. */
const ALLOWS = { ...TEST_SETTINGS, maxEntryFeeFoxsy: 10_000, entryFeesGold: [5000] }
const strong = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: 5000 + i, strength: 1e9, elo: 3000 }))

test('LKALL-1 an invited team accepts however strong the invited teams are and with no field read at all', () => {
  const s = snapshot()
  const all = checkAction(join, s, ctx({ field: strong(35) }))
  assert.equal(all.ok, true, all.refusal)
  const none = checkAction(join, s, ctx({ field: undefined }))
  assert.equal(none.ok, true, none.refusal)
  // The money and the invitation still decide: the owner's entry limit, Gold off, no invitation, an unread invitation.
  assert.match(checkAction(join, s, ctx({ settings: { ...TEST_SETTINGS, maxEntryFeeFoxsy: 4000, entryFeesGold: [5000] } })).refusal!, /exceeds the per-action maximum 4000/)
  assert.match(checkAction(join, s, ctx({ settings: { ...TEST_SETTINGS, maxEntryFeeFoxsy: 10_000, entryFeesGold: [] } })).refusal!, /Gold is off/)
  assert.match(checkAction(join, s, ctx({ invitation: 'not invited' })).refusal!, /by invitation only/)
  assert.match(checkAction(join, s, ctx({ invitation: null })).refusal!, /invitations could not be read: not paying blind/)
})

test('LKALL-2 the schedule of a Champions FoxLeague no longer refuses the invitation', () => {
  const s = snapshot()
  for (const p of s.players) { p.condition = 100; p.ageYears = 33 }
  // Old and at a 30-minute interval: the knockout check refused this before (R31F-3).
  const r = checkAction(join, s, ctx({ tournament: lk({ round_interval_minutes: 30 }) }))
  assert.equal(r.ok, true, r.refusal)
})

test('LKALL-3 the agent never leaves a Champions FoxLeague seat, its own included; the owner still may', () => {
  const seated = lk()
  seated.participants = [{ user_id: snapshot().profile!.id }]
  const leave = { type: 'leave_tournament' as const, tournament_id: 3001 }
  // Its own seat, before the seats lock: the case the agent could leave from 2026-10-24.
  const r = checkAction(leave, snapshot(), ctx({ tournament: seated }))
  assert.equal(r.ok, false)
  assert.match(r.refusal!, /the owner keeps every Champions FoxLeague seat \(LK-ALL\): only the owner leaves one/)
  assert.equal(checkAction(leave, snapshot(), ctx({ tournament: seated, byOwner: true })).ok, true)
})

test('LKALL-4 the plan gets the accept first for each invitation the agent can accept, once; never for one it cannot', () => {
  const s = snapshot()
  const now = new Date()
  const other: PlannedAction = { action: { type: 'sync' }, reason: 'sync' }
  s.auth!.invitations = [invitation(), invitation({ tournament_id: 3002, can_accept: false }), invitation({ tournament_id: 3003, expires_at: new Date(Date.now() + 20 * 60_000).toISOString() })] as never
  const out = withInvitationAccepts(s, [other], now, ALLOWS)
  assert.deepEqual(out.map(p => p.action), [join, { type: 'sync' }], 'only T3001: FoxLeague says T3002 cannot be accepted now and T3003 expires within 30 minutes')
  assert.equal(out[0]!.reason, ACCEPT_REASON)
  assert.equal(out[0]!.byOwner, undefined, 'the agent\'s own join: every limit holds')
  // The model's own accept of it is not doubled: the code's goes first in its place (R104A-2); no invitation, nothing added.
  assert.deepEqual(withInvitationAccepts(s, [other, { action: join, reason: 'mine' }], now, ALLOWS).map(p => p.reason), [ACCEPT_REASON, 'sync'])
  s.auth!.invitations = []
  assert.deepEqual(withInvitationAccepts(s, [other], now, ALLOWS), [other])
})

test('LKALL-5 a tick puts the accept into the plan it runs, even when the model planned nothing', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join: pathJoin } = await import('node:path')
  const { Mnemonic } = await import('@multiversx/sdk-core')
  const { Service } = await import('../../src/service.ts')
  const dir = mkdtempSync(pathJoin(tmpdir(), 'lkall-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const svc = new Service({ mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9', gatewayRps: 5, apiRps: 1, foxleagueRps: 5, isServer: false, defaultDryRun: true, maxAgents: 3 } as never)
  svc.ensureAgents()
  const store = (svc as unknown as { store: { updateSettings: (i: number, p: Record<string, unknown>) => void } }).store
  // Inside its hours, with limits that let the 5,000 FOXSY Gold entry through (the owner's agents).
  store.updateSettings(0, { activeHoursUtc: [0, 24], maxEntryFeeFoxsy: 10_000, entryFeesGold: [5000] })
  const s = snapshot()
  s.auth!.invitations = [invitation()] as never
  let ran: PlannedAction[] | undefined
  const stub = svc as unknown as Record<string, unknown>
  svc.notify = () => undefined
  stub.strategist = {}
  stub.snapshot = async () => s
  stub.makePlan = async () => ({ summary: 'nothing worth doing', actions: [] })
  stub.runPlan = async (_a: unknown, actions: PlannedAction[]) => { ran = actions }
  stub.startShadow = () => undefined
  await svc.tick(0)
  assert.deepEqual(ran?.map(p => p.action), [join])
  assert.equal(ran?.[0]?.reason, ACCEPT_REASON)
})

test('LKALL-6 the plan is told the owner accepts every invitation and keeps every seat', () => {
  const s = snapshot()
  s.auth!.invitations = [{ ...invitation(), tournament: lk().tournament }] as never
  s.auth!.leagueSeats = [{ tournamentId: 3001, seatsLockAt: new Date(Date.now() + 10 * H).toISOString(), accepted: 20 }]
  const text = renderDigest(s)
  assert.match(text, /the owner accepts every invitation: the agent accepts each one it can at its tick, within the owner's limits, so you need not plan it/)
  assert.match(text, /Your League \+ Knockout T3001: 20 of 36 seats taken; seats lock .* UTC; the owner keeps every seat: no leaving/)
  assert.doesNotMatch(text, /you may leave a seat|no real chance of the top 24/)
})

test('LKALL-7 the owner hears the agent accepts each invitation within the limits', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join: pathJoin } = await import('node:path')
  const { Mnemonic } = await import('@multiversx/sdk-core')
  const { Service } = await import('../../src/service.ts')
  const dir = mkdtempSync(pathJoin(tmpdir(), 'lkall-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const svc = new Service({ mnemonic: Mnemonic.generate().toString(), dataDir: dir, gatewayUrl: 'http://127.0.0.1:9', apiUrl: 'http://127.0.0.1:9', foxleagueUrl: 'http://127.0.0.1:9', gatewayRps: 5, apiRps: 1, foxleagueRps: 5, isServer: false, defaultDryRun: true, maxAgents: 3 } as never)
  svc.ensureAgents()
  const told: string[] = []
  svc.notify = (text: string) => void told.push(text)
  const s = snapshot()
  s.auth!.invitations = [{ ...invitation(), tournament: lk().tournament }] as never
  await (svc as unknown as { noticeInvitations: (i: number, s: unknown) => Promise<void> }).noticeInvitations(0, s)
  assert.match(told[0]!, /: the agent accepts it at its next plan within your limits \(max entry \d+ FOXSY\); you can also accept or decline it in FoxLeague yourself/)
})

test('LKALL-8 a Champions FoxLeague accept reads no invited field (up to 35 squads and the leaderboard before)', async () => {
  let views = 0
  let boards = 0
  const m = setup({ fox: { tournament: async () => lk(), leagueInvitations: async () => [invitation()], leagueInvitationsView: async () => { views++; return { invitations: [] } }, leaderboard: async () => { boards++; return { users: [], total: 0, limit: 200, offset: 0 } } } })
  // A daily cap above the entry (the test agent's $10 refuses 5,000 FOXSY: the caps hold for the accept too).
  m.store.updateSettings(0, { maxEntryFeeFoxsy: 10_000, entryFeesGold: [5000], dailyCapUsd: 100 })
  const [r] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: join, reason: ACCEPT_REASON }])
  assert.equal(r!.status, 'dry_run', r!.summary)
  assert.equal(views + boards, 0)
})

// The executor refuses a join the FOXSY held cannot pay ("swap first"); the model used to plan the swap. An agent short
// of FOXSY would be refused at every tick until its invitation lapsed.
test('LKALL-9 with too little FOXSY for the entries the accept swaps EGLD for what is missing first (to the next 100)', async () => {
  const { wholeToAtomic } = await import('../../src/util/encoding.ts')
  const now = new Date()
  const s = snapshot()
  s.auth!.invitations = [invitation()] as never
  s.chain!.foxsy = wholeToAtomic(1234)
  assert.deepEqual(withInvitationAccepts(s, [], now, ALLOWS).map(p => p.action), [{ type: 'swap_egld_for_foxsy', foxsy: 3800 }, join])
  s.chain!.foxsy = wholeToAtomic(5000)
  assert.deepEqual(withInvitationAccepts(s, [], now, ALLOWS).map(p => p.action), [join], 'enough held: no swap')
  // An unread wallet: no swap from a guess (the executor reads the wallet again before the join and judges it).
  s.chain = null as never
  assert.deepEqual(withInvitationAccepts(s, [], now, ALLOWS).map(p => p.action), [join])
})

// The owner's FoxLeague plan of 2026-12-02: an invitation left unanswered stays open until the seats are taken, a last
// wave invites the whole leaderboard and an edition that does not fill plays with fewer teams, refunding the last to
// join. A seat may go to whoever accepts first, so the accept no longer waits for a random moment of the plan's window.
test('LKALL-10 the accept of an invitation runs at the start of the plan, like taking another team\'s open 1v1', async () => {
  const { actionDeadline } = await import('../../src/executor/deadlines.ts')
  const s = snapshot()
  s.auth!.invitations = [{ ...invitation(), tournament: lk().tournament }] as never
  assert.equal(actionDeadline(join, s), 'now')
  // An expiry that cannot be read: early as well.
  s.auth!.invitations = [{ ...invitation({ expires_at: 'soon' }), tournament: lk().tournament }] as never
  assert.equal(actionDeadline(join, s), 'unread')
})

// R104A-1 (medium, the agent review of PR #104): the swap was added for an invitation the owner's limits refuse (Gold
// off or an entry above the maximum), so each plan swapped EGLD up to the entry and the join was refused, over and over.
test('R104A-1 an invitation the owner\'s limits refuse gets no accept and no swap', async () => {
  const { wholeToAtomic } = await import('../../src/util/encoding.ts')
  const now = new Date()
  const s = snapshot()
  s.auth!.invitations = [invitation()] as never
  s.chain!.foxsy = wholeToAtomic(100)
  const none = (settings: typeof ALLOWS) => withInvitationAccepts(s, [], now, settings).map(p => p.action)
  assert.deepEqual(none({ ...ALLOWS, entryFeesGold: [] }), [], 'Gold off')
  assert.deepEqual(none({ ...ALLOWS, maxEntryFeeFoxsy: 4000 }), [], 'an entry above the maximum')
  // Gold off holds by the amount too, as in the rules: a Silver label at a Gold amount or a Gold bound not read.
  s.auth!.invitations = [invitation({ tier: 'silver' })] as never
  const bound = s.config!.tournament_fee_bounds
  s.config!.tournament_fee_bounds = { ...bound, gold_min: 5000 } as never
  assert.deepEqual(none({ ...ALLOWS, entryFeesGold: [] }), [], 'a Gold amount under a Silver label')
  s.config!.tournament_fee_bounds = { ...bound, gold_min: undefined } as never
  assert.deepEqual(none({ ...ALLOWS, entryFeesGold: [] }), [], 'the Gold bound could not be read')
  s.config!.tournament_fee_bounds = { ...bound, gold_min: 10_000 } as never
  assert.deepEqual(none({ ...ALLOWS, entryFeesGold: [] }), [{ type: 'swap_egld_for_foxsy', foxsy: 4900 }, join], 'a Silver amount under the bound')
})

// R104A-2 (low, the agent review of PR #104): a join the model planned itself kept its place and got no swap to fund it.
test('R104A-2 the model\'s own accept is funded and goes first; a swap the model placed after it is not counted on', async () => {
  const { wholeToAtomic } = await import('../../src/util/encoding.ts')
  const now = new Date()
  const s = snapshot()
  s.auth!.invitations = [invitation()] as never
  s.chain!.foxsy = wholeToAtomic(1234)
  const theirs: PlannedAction[] = [{ action: { type: 'sync' }, reason: 'sync' }, { action: { type: 'swap_egld_for_foxsy', foxsy: 5000 }, reason: 'model swap' }, { action: join, reason: 'model accept' }]
  const out = withInvitationAccepts(s, theirs, now, ALLOWS)
  assert.deepEqual(out.map(p => p.action), [{ type: 'swap_egld_for_foxsy', foxsy: 3800 }, join, { type: 'sync' }, { type: 'swap_egld_for_foxsy', foxsy: 5000 }])
})
