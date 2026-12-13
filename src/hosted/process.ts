// The host process of the agent FoxLeague runs for its Tier 5 teams (plan of 2026-12-12, sections 5.1, 5.10 and 5.12).
// Its environment names FoxLeague's backend, the service token, the Anthropic key and the observing squad; a variable
// that is missing or of the wrong shape stops it before anything is built, naming the variable and never a value.
//
// Each tick (every few minutes): the backend says which teams have the agent now, with their settings, their AI spend
// of the period and the bands. A team due by the schedule (host.ts nextPlanAt: the stagger by a hash of the team, 120
// minutes apart inside its window) gets a fresh agent token at plan time (the mint is the backend's own check of the
// right), its snapshot read with that token, and the existing runDue and planTeam: the plan and its AI usage go to the
// host's routes. The public reads of a tick are made once for all its teams (and each team gets its own copy). One
// team's failure stops no other team. What the host remembers (when it last asked the model for each team, usage the
// backend could not record yet) is kept in its own store, so a restart keeps the schedule and the meter.
//
// The free proposals the player approved (or auto-approve did) are carried out first on every tick, one move a team a
// tick (runner.ts): they cost no AI, so neither the schedule nor the fleet's cap holds them.
//
// What the backend does not serve yet is never made up: the team's spend of the game day and the month is unread, so
// nothing that pays FOXSY is proposed (unknown is not zero); "held" has no route, so it goes to the host's log only.

import { describeAction, type Action } from '../executor/actions.ts'
import type { BudgetView } from '../executor/budget.ts'
import { gameDayKey } from '../executor/budget.ts'
import { casualStartsSince, gameDayStart, lastMatchStarts } from '../executor/match-starts.ts'
import type { Chain } from '../chain/gateway.ts'
import type { MatchFormations } from '../foxleague/types.ts'
import type { HostedChatAnswer } from '../strategist/strategist.ts'
import { takeSnapshot, type AgentSnapshot } from '../snapshot/snapshot.ts'
import type { MarketSale } from '../snapshot/market.ts'
import type { Store } from '../store/db.ts'
import { cut } from '../util/text.ts'
import { hostedOrigin } from './api.ts'
import { HostBackendError, SERVICE_TOKEN_MIN_LEN, type HostBackendClient, type HostTeams, type HostTeamView } from './backend.ts'
import { planBody, usageBody } from './backend-body.ts'
import { hostedRulesContext } from './context.ts'
import { hostedFoxLeague, teamWallet } from './fox.ts'
import { hostMemory, runDue, type HostDeps, type HostMemory, type HostedBackend, type PlanReport, type TeamOutcome, type TeamState, type UsageReport } from './host.ts'
import { runApproved, type RunState } from './runner.ts'
import { answerChats, type ChatOutcome } from './chat.ts'
import { bandsOf, planGate } from './meter.ts'
import { hostedSettings, windowFrom } from './settings.ts'

/** How often the host looks for teams that are due (the schedule decides when each one plans). */
export const HOST_TICK_MS = 5 * 60_000

/** A token minted this recently is used again for a team's reads and moves (the backend keeps 3 live a grant, 180 minutes each). */
const TOKEN_REUSE_MS = 120 * 60_000

/** Why nothing that pays FOXSY is proposed while the backend serves no spend of the team. */
export const SPEND_UNREAD = "the team's spend this game day and month is not served by FoxLeague's backend yet: nothing that pays FOXSY is proposed until it is (unknown is not zero)"

// ---- the environment ----

export interface HostEnv {
  /** FoxLeague's backend: the host's routes and the documented routes the snapshot reads, on one origin. */
  backendUrl: string
  serviceToken: string
  anthropicKey: string
  /** The observing squad's gateway: the team's balances. */
  gatewayUrl: string
  /** The MultiversX API for the EGLD price. */
  apiUrl: string
  /** The host's own store (its schedule, its meter, the public match facts). */
  dataDir: string
}

/** A variable missing or of the wrong shape: the message names it, never a value. */
export class HostEnvError extends Error {}

/** The host's environment, checked; throws HostEnvError at the first variable that is missing or wrong. */
export function readHostEnv(env: Record<string, string | undefined>): HostEnv {
  const need = (name: string): string => {
    const v = env[name]?.trim()
    if (!v) throw new HostEnvError(`${name} is not set: the agent host does not start without it`)
    return v
  }
  const url = (name: string, v: string): string => {
    let u: URL
    try {
      u = new URL(v)
    } catch {
      throw new HostEnvError(`${name} is not a URL (its value is not repeated here)`)
    }
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.search || u.hash) throw new HostEnvError(`${name} must be an http or https URL with no user, query or fragment (its value is not repeated here)`)
    return v.replace(/\/+$/, '')
  }
  const backendRaw = need('AGENT_HOST_FOXLEAGUE_URL')
  let backendUrl: string
  try {
    backendUrl = hostedOrigin(backendRaw)
  } catch {
    throw new HostEnvError("AGENT_HOST_FOXLEAGUE_URL must be FoxLeague's backend origin: https or http on a name of the internal network, with no path (its value is not repeated here)")
  }
  const serviceToken = need('AGENT_SERVICE_TOKEN')
  if (serviceToken.length < SERVICE_TOKEN_MIN_LEN) throw new HostEnvError(`AGENT_SERVICE_TOKEN must be at least ${SERVICE_TOKEN_MIN_LEN} characters, as the backend requires`)
  const anthropicKey = need('ANTHROPIC_API_KEY')
  const gatewayUrl = url('AGENT_HOST_GATEWAY_URL', need('AGENT_HOST_GATEWAY_URL'))
  const apiUrl = url('AGENT_HOST_API_URL', env.AGENT_HOST_API_URL?.trim() || 'https://api.multiversx.com')
  const dataDir = env.AGENT_HOST_DATA_DIR?.trim() || 'data-host'
  return { backendUrl, serviceToken, anthropicKey, gatewayUrl, apiUrl, dataDir }
}

// ---- what the host remembers ----

const MEMORY_KEY = 'hosted_memory'

/** The host's memory as its store keeps it: when it asked the model for each team, and usage not recorded yet. */
export function loadMemory(store: Store): HostMemory {
  const memory = hostMemory()
  let raw: { askedAt?: Record<string, unknown>; unrecorded?: Record<string, unknown> } = {}
  try {
    raw = JSON.parse(store.getKv(MEMORY_KEY) ?? '{}') as typeof raw
  } catch {
    // A memory that cannot be read is no memory: the backend's figures and the schedule decide from here.
  }
  for (const [k, v] of Object.entries(raw.askedAt ?? {})) if (Number.isSafeInteger(Number(k)) && typeof v === 'number' && Number.isFinite(v)) memory.askedAt.set(Number(k), v)
  for (const [k, v] of Object.entries(raw.unrecorded ?? {})) {
    const u = v as UsageReport
    if (Number.isSafeInteger(Number(k)) && u && typeof u === 'object' && typeof u.usd === 'number') memory.unrecorded.set(Number(k), u)
  }
  return memory
}

export function saveMemory(store: Store, memory: HostMemory): void {
  store.setKv(MEMORY_KEY, JSON.stringify({ askedAt: Object.fromEntries(memory.askedAt), unrecorded: Object.fromEntries(memory.unrecorded) }))
}

// ---- agent tokens ----

/** Whether the backend said the agent does not run for the team now. */
export function notActing(err: unknown): boolean {
  return err instanceof HostBackendError && err.code === 'AGENT_NOT_ACTING'
}

/** The teams' agent tokens: minted fresh at plan time, used again for the team's reads and moves for a while. */
export class TokenCache {
  private readonly backend: Pick<HostBackendClient, 'mintToken'>
  private readonly now: () => Date
  private readonly tokens = new Map<number, { token: string; expiresAt: number; mintedAt: number }>()

  constructor(backend: Pick<HostBackendClient, 'mintToken'>, now: () => Date) {
    this.backend = backend
    this.now = now
  }

  /** The team's token; `fresh` mints a new one (the backend checks the right as it mints). */
  async get(userId: number, fresh = false): Promise<string> {
    const now = this.now().getTime()
    const t = this.tokens.get(userId)
    if (!fresh && t && now - t.mintedAt < TOKEN_REUSE_MS && t.expiresAt - now > 30 * 60_000) return t.token
    this.tokens.delete(userId)
    const m = await this.backend.mintToken(userId)
    this.tokens.set(userId, { token: m.token, expiresAt: m.expiresAt, mintedAt: now })
    return m.token
  }

  drop(userId: number): void {
    this.tokens.delete(userId)
  }
}

// ---- one tick ----

export interface HostWorld {
  backend: HostBackendClient
  /** FoxLeague's origin for the documented routes (the backend's own, on the internal network). */
  foxleagueUrl: string
  chain: Pick<Chain, 'account' | 'esdts' | 'egldUsd' | 'query'>
  /** The model: plans, and the chat when FoxLeague's chat switch is on (a planner without it answers no chat). */
  planner: HostDeps['planner'] & { chatFromRequest?(request: string): Promise<HostedChatAnswer> }
  store: Store
  memory: HostMemory
  now(): Date
  /** One line for the host's log: never a token, a key or a wallet address. */
  log(line: string): void
  /** Kept between ticks; made on the first. */
  tokens?: TokenCache
  /** The last "held" reason told for each team, so the same one is not logged on every tick. */
  heldSaid?: Map<number, string>
}

/** The budget a plan sees while the team's spend is unread: no money (the caps cannot be applied to an unknown spend). */
function unreadView(now: Date): BudgetView {
  return {
    gameDay: gameDayKey(now),
    month: now.toISOString().slice(0, 7),
    dailyCapUsd: 0, spentTodayUsd: 0, remainingTodayUsd: 0, monthlyBudgetUsd: 0, spentMonthUsd: 0, remainingMonthUsd: 0,
    setupBudgetUsd: 0, spentSetupUsd: 0, remainingSetupUsd: 0,
    swappedTodayUsd: 0, swapAllowanceTodayUsd: 0, remainingSwapTodayUsd: 0, swappedMonthUsd: 0, swapAllowanceMonthUsd: 0, remainingSwapMonthUsd: 0,
    dryRun: false,
  }
}

/** A team of the entitlements as planTeam reads it: its settings body, its period's spend, the bands, its history. */
export function teamStateOf(t: HostTeamView, ents: Pick<HostTeams, 'bands'>, w: Pick<HostWorld, 'store' | 'memory' | 'now'>): TeamState {
  const end = Date.parse(t.period_end)
  return {
    entitled: true,
    settings: { ...t.settings.limits, ...(t.settings.strategy ? { strategy: t.settings.strategy } : {}), windowStartHourUtc: t.settings.window_start_hour },
    bands: { slowAfterUsd: ents.bands.period_ai_cap_usd, stopAfterUsd: ents.bands.period_ai_stop_usd },
    usage: { usd: t.period_spend_usd_micro / 1_000_000, lastPlanAt: w.memory.askedAt.get(t.user_id) ?? null, periodEndsAt: Number.isFinite(end) ? end : null },
    view: unreadView(w.now()),
    history: w.store.planHistory(t.user_id, 20),
    paidRefusal: SPEND_UNREAD,
  }
}

/** The plan as the team's own history keeps it: the summary, then what became a proposal and what was refused. */
function planText(r: PlanReport, left: { action: Action; why: string }[]): string {
  const lines = [r.summary || '(no summary)']
  const proposed = r.proposals.filter(p => !left.some(l => l.action === p.action))
  if (proposed.length) lines.push(`Proposed: ${proposed.map((p, i) => `${i + 1}. ${describeAction(p.action)} (${p.signed ? 'for the owner to sign' : 'free'}, until ${p.expiresAt.toISOString().slice(0, 16)} UTC)`).join('; ')}`)
  const refused = [...r.refusals.map(x => ({ action: x.action, why: x.refusal })), ...left]
  if (refused.length) lines.push(`Refused: ${refused.map((x, i) => `${i + 1}. ${describeAction(x.action)}: ${x.why}`).join('; ')}`)
  return cut(lines.join('\n'), 2000)
}

/** The host's own record of the public facts the snapshot reads (the match facts, the market's sales). */
function caches(store: Store) {
  return {
    matchFacts: { get: (k: string) => store.matchFacts(k), put: (k: string, f: MatchFormations) => store.putMatchFacts(k, f) },
    marketSales: { has: (id: number) => store.hasSale(id), put: (rows: MarketSale[]) => store.putSales(rows), since: (iso: string) => store.salesSince(iso), complete: () => store.salesComplete, markComplete: () => store.markSalesComplete(), markIncomplete: () => store.markSalesIncomplete() },
  }
}

/** The chain of one tick: the team's own balances read each time, the EGLD price and the pool read once for all. */
function tickChain(chain: HostWorld['chain']): Chain {
  let price: Promise<number> | undefined
  const queries = new Map<string, Promise<string[]>>()
  return {
    account: (a: string) => chain.account(a),
    esdts: (a: string) => chain.esdts(a),
    egldUsd: () => {
      price ??= chain.egldUsd()
      price.catch(() => (price = undefined))
      return price
    },
    query: (...args: Parameters<Chain['query']>) => {
      const key = JSON.stringify(args)
      let q = queries.get(key)
      if (!q) {
        q = chain.query(...args)
        queries.set(key, q)
        q.catch(() => queries.delete(key))
      }
      return q
    },
  } as unknown as Chain
}

/** A snapshot whose reads met a refused token is no snapshot: nothing is asked of the model on it. */
const TOKEN_REFUSED = /session rejected \(401\)|the session was not recognised|may not call this route/

export interface TickReport {
  planned: Record<number, TeamOutcome | 'failed'>
  /** What became of each team's approved free proposals this tick, by proposal id; 'failed' when its run could not start. */
  moves?: Record<number, Record<number, RunState> | 'failed'>
  /** What became of each player's message this tick, by message id. */
  chats?: Record<number, ChatOutcome>
  /** Why no team was planned this tick, when none could be. */
  skipped?: string
}

/** One tick of the host. Never throws for one team: its failure is logged and the next team goes on. */
export async function hostTick(w: HostWorld): Promise<TickReport> {
  let ents: HostTeams
  try {
    ents = await w.backend.entitlements()
  } catch (err) {
    w.log(`the entitlements could not be read: no plan this tick (${err instanceof Error ? cut(err.message, 300) : String(err)})`)
    return { planned: {}, skipped: 'entitlements unread' }
  }
  if (ents.leftOut) w.log(`${ents.leftOut} team(s) of the entitlements were not of the expected shape: left out this tick`)
  const tokens = (w.tokens ??= new TokenCache(w.backend, () => w.now()))
  const heldSaid = (w.heldSaid ??= new Map())
  const teams = new Map(ents.teams.map(t => [t.user_id, t]))
  const shared = new Map<string, Promise<unknown>>()
  const chain = tickChain(w.chain)
  const foxOf = (t: HostTeamView) => hostedFoxLeague({ baseUrl: w.foxleagueUrl, token: () => tokens.get(t.user_id), shared })
  const backend: HostedBackend = {
    team: async userId => {
      const t = teams.get(userId)
      if (!t) return null
      try {
        await tokens.get(userId, true)
      } catch (err) {
        if (notActing(err)) return null
        throw err
      }
      return teamStateOf(t, ents, w)
    },
    usage: async (userId, u) => (await w.backend.postUsage(usageBody(userId, u))).usage_id,
    report: async (userId, r) => {
      const { body, left } = planBody(userId, r, w.now())
      await w.backend.postPlan(body)
      w.store.log({ agentIndex: userId, kind: 'plan', status: 'info', summary: planText(r, left), detail: { outcome: r.outcome, usageId: r.usageId, requestTokens: r.requestTokens, overShare: r.overShare } })
    },
    held: async (userId, why) => {
      // The backend has no route for it yet: the host's log, once for each new reason.
      if (heldSaid.get(userId) === why) return
      heldSaid.set(userId, why)
      w.log(`team ${userId}: no plan: ${cut(why, 300)}`)
    },
  }
  /**
   * A fresh snapshot of a team, read with its token; a read the token was refused for, or no team, is no snapshot. A
   * plan's snapshot also reads the records, each the team's own (plan section 5.9: each team plays as if it were
   * alone): its casual test bench and casual games today, and the league table without the team itself (built from
   * public matches only, so no other team is left out or marked).
   */
  const snapshotOf = async (userId: number, plan: boolean): Promise<AgentSnapshot> => {
    const t = teams.get(userId)
    if (!t) throw new Error('the team left the entitlements during the tick')
    const itself = () => new Set([userId])
    const snap = await takeSnapshot({ chain, fox: foxOf(t) }, { wallet: teamWallet(t.wallet) }, w.now(), { research: plan, ...caches(w.store), ...(plan ? { league: w.store.leagueCache(itself) } : {}) })
    const refused = snap.warnings.find(x => TOKEN_REFUSED.test(x))
    if (refused) {
      tokens.drop(userId)
      throw new Error("the team's agent token was refused while its snapshot was read: nothing done")
    }
    if (!snap.profile || !snap.team) throw new Error('the team or its lineup could not be read: nothing done (every action would be refused)')
    if (plan) {
      if (snap.formationRecord?.casual) w.store.putCasualResults(userId, snap.formationRecord.casual)
      snap.casualBench = w.store.casualBench(userId)
      snap.casualToday = casualStartsSince(w.store, userId, gameDayStart(w.now(), snap.gameDay.resetHourUtc))
      snap.leagueFormations = w.store.leagueFormations(itself())
    }
    return snap
  }
  const rulesOf = (t: HostTeamView) => (s: AgentSnapshot, a: Action) => hostedRulesContext(foxOf(t), teamWallet(t.wallet), s, a, w.now(), lastMatchStarts(w.store, t.user_id, w.now()))
  const deps: HostDeps = {
    backend,
    planner: w.planner,
    snapshot: userId => snapshotOf(userId, true),
    rules: async (s: AgentSnapshot, a: Action) => {
      const t = [...teams.values()].find(x => x.wallet === s.agent.address)
      if (!t) return {}
      return rulesOf(t)(s, a)
    },
    now: () => w.now(),
    memory: w.memory,
  }
  // The approved free moves first: one team's failure stops no other, and its proposals wait for the next tick.
  const moves: NonNullable<TickReport['moves']> = {}
  for (const t of ents.teams) {
    if (!t.approved.length) continue
    try {
      const settings = hostedSettings(teamStateOf(t, ents, w).settings)
      try {
        await tokens.get(t.user_id)
      } catch (err) {
        if (notActing(err)) continue
        throw err
      }
      const done = await runApproved(t.approved, {
        backend: w.backend,
        userId: t.user_id,
        mover: proposalId => hostedFoxLeague({ baseUrl: w.foxleagueUrl, token: () => tokens.get(t.user_id), proposalId }),
        wallet: teamWallet(t.wallet),
        snapshot: () => snapshotOf(t.user_id, false),
        rules: rulesOf(t),
        settings,
        view: unreadView(w.now()),
        paidRefusal: SPEND_UNREAD,
        store: w.store,
        now: () => w.now(),
        log: line => w.log(line),
      })
      moves[t.user_id] = Object.fromEntries(done)
    } catch (err) {
      moves[t.user_id] = 'failed'
      w.log(`team ${t.user_id}: its approved moves wait for the next tick (${err instanceof Error ? cut(err.message, 300) : String(err)})`)
    }
  }
  // The players' messages next (with FoxLeague's chat switch on): they wait for an answer, the plans for the schedule.
  let chats: TickReport['chats']
  const chatter = w.planner.chatFromRequest ? { chatFromRequest: (r: string) => w.planner.chatFromRequest!(r) } : null
  if (ents.chat_enabled && chatter) {
    try {
      chats = await answerChats({
        backend: w.backend,
        ents,
        chatter,
        snapshot: userId => snapshotOf(userId, false),
        meter: t => {
          const s = teamStateOf(t, ents, w)
          const usd = s.usage.usd
          if (t.stopped || !(typeof usd === 'number' && Number.isFinite(usd)) || usd >= bandsOf(s.bands).stopAfterUsd) return 'stopped'
          return planGate(s.usage, s.bands, w.now().getTime()).chat && !t.slowed ? 'open' : 'slowed'
        },
        strategy: t => hostedSettings(teamStateOf(t, ents, w).settings).strategy,
        memory: w.memory,
        store: w.store,
        now: () => w.now(),
        log: line => w.log(line),
      })
    } catch (err) {
      w.log(`the chat waits for the next tick (${err instanceof Error ? cut(err.message, 300) : String(err)})`)
    } finally {
      saveMemory(w.store, w.memory)
    }
  }
  if (ents.fleet_cap_reached) {
    w.log("the fleet reached its day's AI cap: no new plan until the day ends")
    saveMemory(w.store, w.memory)
    return { planned: {}, moves, ...(chats ? { chats } : {}), skipped: 'fleet cap' }
  }
  let planned: TickReport['planned'] = {}
  try {
    planned = await runDue(deps, ents.teams.map(t => ({ userId: t.user_id, window: windowFrom(t.settings.window_start_hour), lastPlanAt: null })))
  } finally {
    saveMemory(w.store, w.memory)
  }
  for (const [id, outcome] of Object.entries(planned)) if (outcome === 'failed') tokens.drop(Number(id))
  return { planned, moves, ...(chats ? { chats } : {}) }
}

/** Ticks until `signal` ends it; a tick that throws is logged and the next one comes on time. */
export async function runHost(w: HostWorld, o: { intervalMs?: number; signal?: AbortSignal } = {}): Promise<void> {
  const every = o.intervalMs ?? HOST_TICK_MS
  while (!o.signal?.aborted) {
    const started = Date.now()
    try {
      const r = await hostTick(w)
      const counts = new Map<string, number>()
      for (const v of Object.values(r.planned)) counts.set(v, (counts.get(v) ?? 0) + 1)
      if (counts.size) w.log(`tick: ${[...counts].map(([k, n]) => `${n} ${k}`).join(', ')}`)
    } catch (err) {
      w.log(`the tick failed: ${err instanceof Error ? cut(err.message, 300) : String(err)}`)
    }
    const wait = Math.max(5_000, every - (Date.now() - started))
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, wait)
      o.signal?.addEventListener('abort', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
    })
  }
}
