// One plan of a team FoxLeague hosts, end to end (plan of 2026-12-12, sections 4.5, 5.1 and 5.10). FoxLeague's backend
// (stream A-3, coded against here as an interface) says whether the team has a right to the agent, its settings, its
// AI spend in the paid period, its budget and its history; the right is read again at plan time. The runs-less guard
// (meter.ts) and the size guard (request.ts) stop a plan before the model is asked. The AI usage goes to the backend
// as soon as the model answered, in its own call, so a plan that fails after that is still metered; the plan's actions
// then become proposals (proposals.ts), and the proposals and the refusals go to the backend. Nothing is signed here.
//
// Plans start by the clock only (the golden rule, section 5.8): nextPlanAt spreads the teams over their window by a
// hash of the team, 120 minutes apart give or take 10. A plan that failed after the model was asked waits for the
// schedule like any other (the host remembers when it asked), never for the next host tick (tier5-agent-3).

import { createHash } from 'node:crypto'
import type { Action } from '../executor/actions.ts'
import type { RulesContext } from '../executor/rules.ts'
import type { BudgetView, Prices } from '../executor/budget.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import type { ActivityRow } from '../store/db.ts'
import type { Plan, PlanOutcome } from '../strategist/strategist.ts'
import { insideActiveHours } from '../store/settings.ts'
import { HOSTED } from './constants.ts'
import { planGate, type PeriodUsage } from './meter.ts'
import { proposePlan, type Proposal } from './proposals.ts'
import { HostedRequestTooLarge, renderHostedRequest } from './request.ts'
import { hostedSettings } from './settings.ts'

/** What FoxLeague's backend holds about a team, read at plan time. */
export interface TeamState {
  /** Tier 5 in a paid period, not banned, the agent on (or the allowlist while its switch is on). */
  entitled: boolean
  /** The player's settings body (limits and strategy only). */
  settings: Record<string, unknown>
  /** The Admin bands of the runs-less guard. */
  bands: { slowAfterUsd?: unknown; stopAfterUsd?: unknown }
  usage: PeriodUsage
  view: BudgetView
  history: ActivityRow[]
  /** Set while the team's spend this game day and month cannot be read: nothing that pays FOXSY is proposed, and why. */
  paidRefusal?: string
}

/** One AI call of a team, metered per team per paid period (the backend's POST /api/agent/host/usage). */
export interface UsageReport {
  kind: 'plan' | 'chat'
  model: string
  effort: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  usd: number
}

/** What one plan reports to the backend. */
export interface PlanReport {
  at: Date
  outcome: PlanOutcome
  summary: string
  proposals: Proposal[]
  refusals: { action: Action; reason: string; refusal: string }[]
  /** The backend's row of the plan's AI usage, recorded before this report; null while it is not recorded yet. */
  usageId: number | null
  /** The request's size: estimated tokens of the whole prompt, and whether it went over its share. */
  requestTokens: number
  overShare: boolean
}

/** FoxLeague's backend as the host uses it (stream A-3's service routes). */
export interface HostedBackend {
  /** The team's state at plan time; null when it has no agent row. */
  team(userId: number): Promise<TeamState | null>
  /** One AI call, recorded as soon as the model answered: the backend's row id. */
  usage(userId: number, u: UsageReport): Promise<number>
  report(userId: number, r: PlanReport): Promise<void>
  /** A plan that did not run, and why (told to the player once and to the Admin card). */
  held(userId: number, why: string): Promise<void>
}

/** What the host remembers between its ticks, in its own process. */
export interface HostMemory {
  /** When the host last asked the model for each team, in ms: a plan that failed after it waits for the schedule. */
  askedAt: Map<number, number>
  /** AI usage the backend has not recorded yet, per team: no new plan for the team until it is (unknown is not zero). */
  unrecorded: Map<number, UsageReport>
}

export function hostMemory(): HostMemory {
  return { askedAt: new Map(), unrecorded: new Map() }
}

export interface HostDeps {
  backend: HostedBackend
  planner: { planFromRequest(request: string): Promise<{ plan: Plan; outcome: PlanOutcome }> }
  /** The team's snapshot, read through the hosted API with its agent token. */
  snapshot(userId: number): Promise<AgentSnapshot>
  /** The fresh details the rules need for an action (a tournament, an auction, a quote). */
  rules(s: AgentSnapshot, a: Action): Promise<Omit<RulesContext, 'settings' | 'now'>>
  now(): Date
  memory: HostMemory
}

export type TeamOutcome = 'planned' | 'not entitled' | 'held' | 'bad settings' | 'too large'

/** The USD prices of a snapshot, null when unread. */
function pricesOf(s: AgentSnapshot): Prices | null {
  const p = s.prices
  return p && p.foxsyUsd > 0 && p.egldUsd > 0 && Number.isFinite(p.foxsyUsd) && Number.isFinite(p.egldUsd) ? { foxsyUsd: p.foxsyUsd, egldUsd: p.egldUsd } : null
}

/** Records a team's usage the backend has not recorded yet: whether none is left. */
async function recordUnrecorded(deps: HostDeps, userId: number): Promise<boolean> {
  const u = deps.memory.unrecorded.get(userId)
  if (!u) return true
  try {
    await deps.backend.usage(userId, u)
  } catch {
    return false
  }
  deps.memory.unrecorded.delete(userId)
  return true
}

/** One plan of one team: what became of it. */
export async function planTeam(deps: HostDeps, userId: number): Promise<TeamOutcome> {
  if (!(await recordUnrecorded(deps, userId))) {
    await deps.backend.held(userId, 'the AI usage of its last plan is not recorded yet: no plan until it is (unknown is not zero)')
    return 'held'
  }
  const team = await deps.backend.team(userId)
  if (!team || team.entitled !== true) return 'not entitled'
  let settings
  try {
    settings = hostedSettings(team.settings)
  } catch (err) {
    await deps.backend.held(userId, `the team's settings were refused: ${err instanceof Error ? err.message : String(err)}`)
    return 'bad settings'
  }
  const planAt = deps.now()
  const gate = planGate(team.usage, team.bands, planAt.getTime())
  if (!gate.plan) {
    await deps.backend.held(userId, gate.why ?? 'held')
    return 'held'
  }
  const snapshot = await deps.snapshot(userId)
  let request
  try {
    request = renderHostedRequest({ snapshot, settings, budget: team.view, recent: team.history, dryRun: false })
  } catch (err) {
    if (!(err instanceof HostedRequestTooLarge)) throw err
    await deps.backend.held(userId, err.message)
    return 'too large'
  }
  // Asked from here on: whatever fails later, the next plan waits for the schedule (a call may be paid even when it
  // fails), never for the next host tick.
  deps.memory.askedAt.set(userId, planAt.getTime())
  const { plan, outcome } = await deps.planner.planFromRequest(request.text)
  // Metered before anything else can fail (the fresh reads, the rules, the report). Not recorded now: recorded on a
  // later tick, and no new plan for the team until it is.
  const usage: UsageReport = { kind: 'plan', model: HOSTED.model, effort: HOSTED.effort, inputTokens: plan.usage.inputTokens, outputTokens: plan.usage.outputTokens, cacheReadTokens: plan.usage.cacheReadTokens, cacheWriteTokens: plan.usage.cacheWriteTokens, usd: plan.usage.usd }
  let usageId: number | null = null
  try {
    usageId = await deps.backend.usage(userId, usage)
  } catch {
    deps.memory.unrecorded.set(userId, usage)
  }
  // The fresh details of each action, read before the rules run (the rules themselves read nothing).
  const contexts = new Map<Action, Omit<RulesContext, 'settings' | 'now'>>()
  for (const { action } of plan.actions) contexts.set(action, await deps.rules(snapshot, action))
  const proposed = proposePlan(plan.actions, { snapshot, settings, view: team.view, prices: pricesOf(snapshot), planAt, now: deps.now(), rules: a => contexts.get(a) ?? {}, ...(team.paidRefusal ? { paidRefusal: team.paidRefusal } : {}) })
  await deps.backend.report(userId, {
    at: planAt,
    outcome,
    summary: plan.summary,
    proposals: proposed.flatMap(p => (p.ok ? [p.proposal] : [])),
    refusals: proposed.flatMap(p => (p.ok ? [] : [{ action: p.action, reason: p.reason, refusal: p.refusal }])),
    usageId,
    requestTokens: request.totalTokens,
    overShare: request.overShare,
  })
  return 'planned'
}

/** A number from 0 to 1 from the team and a salt: the same every time, different between teams. */
function spread(userId: number, salt: string): number {
  return createHash('sha256').update(`${userId}:${salt}`).digest().readUInt32BE(0) / 2 ** 32
}

/** The start of the window that holds `at`, or the next one when `at` is outside every window, in ms. */
function windowStart(window: [number, number], at: number): number {
  const day = Math.floor(at / 86_400_000) * 86_400_000
  for (const d of [day - 86_400_000, day, day + 86_400_000]) {
    const start = d + window[0] * 3600_000
    const end = start + HOSTED.windowHours * 3600_000
    if (at >= start && at < end) return start
    if (at < start) return start
  }
  return day + 86_400_000 + window[0] * 3600_000
}

/** Whether `at` is inside the team's window: the window that holds it has started, and its hours hold it. */
function insideWindow(window: [number, number], at: number): boolean {
  return windowStart(window, at) <= at && insideActiveHours(window, new Date(at))
}

/**
 * When a team's next plan is due: two ticks are 120 minutes apart, give or take 10 by a hash of the team and the last
 * plan; the first of a window comes at its start plus up to 120 minutes by a hash of the team, so the teams spread
 * over the tick. A plan that would fall outside the window waits for the first of the next one. The window is read at
 * that next time, never at the last plan: a last plan just after the window closed (a late tick), before it opened (a
 * night catch-up) or in a window the player has moved since costs no day of plans (tier5-agent-2). A due time of a
 * window already over is not carried into a later one: the first plan of the window `now` is in is due then, so
 * nothing is ever due outside the window.
 */
export function nextPlanAt(userId: number, lastPlanAt: number | null, window: [number, number], now: number): number {
  const tick = HOSTED.tickMinutes * 60_000
  const firstOf = (at: number): number => {
    const start = windowStart(window, at)
    return start + Math.floor(spread(userId, 'first') * HOSTED.tickMinutes) * 60_000
  }
  let due: number
  if (lastPlanAt === null) due = firstOf(now)
  else {
    const jitter = Math.round((spread(userId, String(lastPlanAt)) * 2 - 1) * HOSTED.tickJitterMinutes) * 60_000
    const next = lastPlanAt + tick + jitter
    due = insideWindow(window, next) ? next : firstOf(next)
  }
  if (due < now && windowStart(window, due) !== windowStart(window, now)) due = firstOf(now)
  return Math.max(due, now)
}

/** A team the backend lists for a tick: its window and when its last plan was asked. */
export interface DueTeam {
  userId: number
  window: [number, number]
  lastPlanAt: number | null
}

/**
 * One tick of the host: usage the backend has not recorded yet is recorded first (also of a team no longer listed);
 * then every listed team whose next plan is due is planned, one at a time (plans start by the clock only), and only
 * inside its window. The last plan is the later of the backend's and the host's own last ask. A plan that fails is told
 * to the backend and stops no other team's. The outcome of each team planned.
 */
export async function runDue(deps: HostDeps, teams: DueTeam[]): Promise<Record<number, TeamOutcome | 'failed'>> {
  const out: Record<number, TeamOutcome | 'failed'> = {}
  for (const userId of [...deps.memory.unrecorded.keys()]) await recordUnrecorded(deps, userId)
  for (const t of teams) {
    const now = deps.now().getTime()
    const asked = deps.memory.askedAt.get(t.userId)
    const last = asked === undefined ? t.lastPlanAt : Math.max(asked, t.lastPlanAt ?? asked)
    if (!insideWindow(t.window, now) || nextPlanAt(t.userId, last, t.window, now) > now) continue
    try {
      out[t.userId] = await planTeam(deps, t.userId)
    } catch (err) {
      out[t.userId] = 'failed'
      await deps.backend.held(t.userId, `the plan failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`).catch(() => undefined)
    }
  }
  return out
}
