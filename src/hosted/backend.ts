// The host's client of FoxLeague's backend (next-foxleague backend/src/routes/agent_host.rs, stream A-3): the service
// routes behind the service token, machine to machine. It calls only the routes below, on the one origin it was given
// (https, or http on a name of the internal network), sends the token in its header and never follows a redirect, so
// the token cannot reach another host. The token is never written into a message, a log line or an error.
//
// The answers are FoxLeague's envelope ({success, data, error, code}); a refusal keeps its HTTP status and its code
// (AGENT_NOT_ACTING: the agent does not run for the team now). A team of the entitlements that is not of the expected
// shape is left out (fail closed): its plan waits until the backend answers it whole.

import { readCapped } from '../util/http.ts'
import { cut } from '../util/text.ts'
import { hostedOrigin } from './api.ts'
import type { PlanBody, UsageBody } from './backend-body.ts'

/** The header the backend reads the service token from (agent::host SERVICE_TOKEN_HEADER). */
export const SERVICE_TOKEN_HEADER = 'x-agent-service-token'
/** The shortest service token the backend takes (agent::host SERVICE_TOKEN_MIN_LEN). */
export const SERVICE_TOKEN_MIN_LEN = 32

/** The only routes the host calls on the backend. */
export const HOST_ROUTES = [
  'GET /api/agent/host/entitlements',
  'POST /api/agent/host/teams/{user_id}/token',
  'POST /api/agent/host/plans',
  'POST /api/agent/host/usage',
  'POST /api/agent/host/proposals/{id}/outcome',
  // The hosted chat (stream A-8, not built yet in the backend): the shape the host is written against.
  'GET /api/agent/host/chat',
  'POST /api/agent/host/chat/{id}/reply',
] as const

/** A refusal or an answer the backend's routes do not give: the call failed, nothing of it is data. */
export class HostBackendError extends Error {
  readonly status: number
  readonly code: string | undefined
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** One proposal as the backend shows it (routes/agent.rs ProposalView). */
export interface ProposalView {
  id: number
  plan_id: number
  action: unknown
  reason: string
  paid: boolean
  price_foxsy: number
  urgent: boolean
  state: string
  created_at: string
  expires_at: string
  decided_at: string | null
  tx_hash: string | null
  refusal: string | null
}

/** One team the host plans for (agent_host.rs HostTeam). */
export interface HostTeamView {
  user_id: number
  wallet: string
  right: string
  settings: { limits: Record<string, unknown>; strategy: string | null; window_start_hour: number; auto_free: boolean; points_per_week: number; digest_hours: number[] }
  period_start: string
  period_end: string
  period_spend_usd_micro: number
  slowed: boolean
  stopped: boolean
  approved: ProposalView[]
}

/** GET /api/agent/host/entitlements (agent_host.rs HostTeams). */
export interface HostTeams {
  teams: HostTeamView[]
  bands: { period_ai_cap_usd: number; period_ai_stop_usd: number; chat_per_day: number; relay_tx_per_day: number; fleet_ai_day_cap_usd: number }
  fleet_spend_today_usd_micro: number
  fleet_cap_reached: boolean
  chat_enabled: boolean
  /** Teams of the answer left out for their shape, by position (never data of the team itself). */
  leftOut: number
}

/**
 * A player's message to the team's manager that has no reply yet (GET /api/agent/host/chat, stream A-8). `recent`: the
 * team's last lines of chat before it, oldest first. Its texts are the player's: data for the request, cut to size.
 */
export interface HostChatMessage {
  id: number
  user_id: number
  at: string
  text: string
  recent: { from: 'player' | 'manager'; text: string }[]
}

/** The reply to one message (POST /api/agent/host/chat/{id}/reply): the strategy offered with Apply, or none. */
export interface ChatReplyBody {
  user_id: number
  text: string
  strategy: string | null
  changes: string | null
  /** The metered call it came from; null for a fixed answer (no model asked) or usage not recorded yet. */
  usage_id: number | null
}

/** The most characters of a player's message the host reads, of each recent line, and of the recent lines. */
export const CHAT_TEXT_MAX = 2_000
const RECENT_TEXT_MAX = 1_000
const RECENT_MAX = 6
/** The most messages one read hands the host. */
const INBOX_MAX = 200

const ADDRESS = /^erd1[02-9ac-hj-np-z]{58}$/
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A proposal of the answer, or null when it is not of the shape the backend writes. */
function proposalOf(v: unknown): ProposalView | null {
  if (!isObject(v) || !isId(v.id) || !isObject(v.action) || typeof v.paid !== 'boolean' || typeof v.state !== 'string' || typeof v.expires_at !== 'string') return null
  return {
    id: v.id,
    plan_id: isId(v.plan_id) ? v.plan_id : 0,
    action: v.action,
    reason: typeof v.reason === 'string' ? v.reason : '',
    paid: v.paid,
    price_foxsy: isCount(v.price_foxsy) ? v.price_foxsy : 0,
    urgent: v.urgent === true,
    state: v.state,
    created_at: typeof v.created_at === 'string' ? v.created_at : '',
    expires_at: v.expires_at,
    decided_at: typeof v.decided_at === 'string' ? v.decided_at : null,
    tx_hash: typeof v.tx_hash === 'string' ? v.tx_hash : null,
    refusal: typeof v.refusal === 'string' ? v.refusal : null,
  }
}

/** A team of the answer, or null when it is not of the shape the backend writes. */
function teamOf(v: unknown): HostTeamView | null {
  if (!isObject(v) || !isId(v.user_id) || typeof v.wallet !== 'string' || !ADDRESS.test(v.wallet) || !isObject(v.settings)) return null
  const s = v.settings
  const hour = s.window_start_hour
  if (!isObject(s.limits) || !(typeof hour === 'number' && Number.isInteger(hour) && hour >= 0 && hour <= 23)) return null
  if (!isCount(v.period_spend_usd_micro) || typeof v.period_end !== 'string') return null
  const approved = Array.isArray(v.approved) ? v.approved.map(proposalOf) : []
  return {
    user_id: v.user_id,
    wallet: v.wallet,
    right: typeof v.right === 'string' ? v.right : '',
    settings: {
      limits: s.limits,
      strategy: typeof s.strategy === 'string' ? s.strategy : null,
      window_start_hour: hour,
      auto_free: s.auto_free === true,
      points_per_week: isCount(s.points_per_week) ? s.points_per_week : 0,
      digest_hours: Array.isArray(s.digest_hours) ? s.digest_hours.filter((h): h is number => Number.isInteger(h)) : [],
    },
    period_start: typeof v.period_start === 'string' ? v.period_start : '',
    period_end: v.period_end,
    period_spend_usd_micro: v.period_spend_usd_micro,
    slowed: v.slowed === true,
    stopped: v.stopped === true,
    // A proposal of another shape is never carried out: left out here.
    approved: approved.filter((p): p is ProposalView => p !== null),
  }
}

export interface HostBackendOptions {
  baseUrl: string
  serviceToken: string
  fetch?: (url: string, init: RequestInit) => Promise<Response>
  timeoutMs?: number
}

export class HostBackendClient {
  private readonly origin: string
  private readonly serviceToken: string
  private readonly fetcher: (url: string, init: RequestInit) => Promise<Response>
  private readonly timeoutMs: number

  constructor(o: HostBackendOptions) {
    this.origin = hostedOrigin(o.baseUrl)
    if (typeof o.serviceToken !== 'string' || o.serviceToken.length < SERVICE_TOKEN_MIN_LEN) throw new Error(`the service token must be at least ${SERVICE_TOKEN_MIN_LEN} characters`)
    this.serviceToken = o.serviceToken
    // The global fetch at the time of each call (a test may put its own in place for a run).
    this.fetcher = o.fetch ?? ((url, init) => fetch(url, init))
    this.timeoutMs = o.timeoutMs ?? 30_000
  }

  /** One call of a listed route: the backend's `data`. */
  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const listed = HOST_ROUTES.some(r => {
      const [m, p] = r.split(' ') as [string, string]
      return m === method && new RegExp(`^${p.replace(/\{\w+\}/g, '[0-9]{1,19}')}$`).test(path)
    })
    if (!listed) throw new HostBackendError(`${method} ${path.slice(0, 80)} is not a route of the host`, 0)
    const url = `${this.origin}${path}`
    const res = await this.fetcher(url, {
      method,
      redirect: 'error',
      headers: { accept: 'application/json', [SERVICE_TOKEN_HEADER]: this.serviceToken, 'user-agent': 'foxleague-agent-host', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    const text = await readCapped(res, url)
    let json: unknown
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      throw new HostBackendError(`unexpected answer from ${method} ${path} (HTTP ${res.status})`, res.status)
    }
    const env = json as { success?: unknown; data?: unknown; error?: unknown; code?: unknown } | null
    if (!env || typeof env !== 'object' || typeof env.success !== 'boolean') throw new HostBackendError(`unexpected answer from ${method} ${path} (HTTP ${res.status})`, res.status)
    if (!env.success) throw new HostBackendError(`${method} ${path}: ${typeof env.error === 'string' ? cut(env.error, 300) : 'refused'} (HTTP ${res.status})`, res.status, typeof env.code === 'string' ? env.code : undefined)
    return env.data as T
  }

  /** The teams to plan for, with the bands and the fleet's spend; a team of another shape is left out. */
  async entitlements(): Promise<HostTeams> {
    const d = await this.call<unknown>('GET', '/api/agent/host/entitlements')
    if (!isObject(d) || !Array.isArray(d.teams) || !isObject(d.bands)) throw new HostBackendError('unexpected answer from GET /api/agent/host/entitlements', 200)
    const teams = d.teams.map(teamOf)
    const b = d.bands
    const band = (v: unknown, fallback: number) => (isCount(v) ? v : fallback)
    return {
      teams: teams.filter((t): t is HostTeamView => t !== null),
      leftOut: teams.filter(t => t === null).length,
      bands: { period_ai_cap_usd: band(b.period_ai_cap_usd, 10), period_ai_stop_usd: band(b.period_ai_stop_usd, 15), chat_per_day: band(b.chat_per_day, 10), relay_tx_per_day: band(b.relay_tx_per_day, 10), fleet_ai_day_cap_usd: band(b.fleet_ai_day_cap_usd, 0) },
      fleet_spend_today_usd_micro: isCount(d.fleet_spend_today_usd_micro) ? d.fleet_spend_today_usd_micro : 0,
      // Unread is reached: no new plan (unknown is not zero).
      fleet_cap_reached: d.fleet_cap_reached !== false,
      chat_enabled: d.chat_enabled === true,
    }
  }

  /** A new agent token of the team (180 minutes); AGENT_NOT_ACTING when the agent does not run for it now. */
  async mintToken(userId: number): Promise<{ token: string; expiresAt: number }> {
    const d = await this.call<{ token?: unknown; expires_at?: unknown }>('POST', `/api/agent/host/teams/${userId}/token`)
    const expiresAt = typeof d?.expires_at === 'string' ? Date.parse(d.expires_at) : NaN
    if (typeof d?.token !== 'string' || !/^fla_[0-9A-Za-z]{1,128}$/.test(d.token) || !Number.isFinite(expiresAt)) throw new HostBackendError('unexpected answer from the token mint', 200)
    return { token: d.token, expiresAt }
  }

  async postPlan(body: PlanBody): Promise<{ plan_id: number; proposal_ids: number[] }> {
    return this.call('POST', '/api/agent/host/plans', body)
  }

  /** One metered AI call: the backend's row id. */
  async postUsage(body: UsageBody): Promise<{ usage_id: number }> {
    const d = await this.call<{ usage_id?: unknown }>('POST', '/api/agent/host/usage', body)
    if (!isId(d?.usage_id)) throw new HostBackendError('unexpected answer from POST /api/agent/host/usage', 200)
    return { usage_id: d.usage_id }
  }

  /** The players' messages without a reply yet, oldest first; a message of another shape is left out. */
  async chatInbox(): Promise<HostChatMessage[]> {
    const d = await this.call<{ messages?: unknown }>('GET', '/api/agent/host/chat')
    if (!isObject(d) || !Array.isArray(d.messages)) throw new HostBackendError('unexpected answer from GET /api/agent/host/chat', 200)
    const out: HostChatMessage[] = []
    for (const m of d.messages.slice(0, INBOX_MAX)) {
      if (!isObject(m) || !isId(m.id) || !isId(m.user_id) || typeof m.text !== 'string' || !m.text.trim()) continue
      const recent = (Array.isArray(m.recent) ? m.recent : [])
        .filter((r): r is { from: 'player' | 'manager'; text: string } => isObject(r) && (r.from === 'player' || r.from === 'manager') && typeof r.text === 'string')
        .slice(-RECENT_MAX)
        .map(r => ({ from: r.from, text: cut(r.text, RECENT_TEXT_MAX) }))
      out.push({ id: m.id, user_id: m.user_id, at: typeof m.at === 'string' ? m.at : '', text: cut(m.text, CHAT_TEXT_MAX), recent })
    }
    return out
  }

  /** The manager's reply to one message. AGENT_CHAT_ANSWERED: it has its reply already. */
  async postChatReply(id: number, body: ChatReplyBody): Promise<void> {
    await this.call('POST', `/api/agent/host/chat/${id}/reply`, body)
  }

  /** An approved proposal carried out (`done`) or not (`refused`, with why, at most 500 characters). */
  async postOutcome(id: number, body: { outcome: 'done' | 'refused'; refusal: string | null }): Promise<void> {
    await this.call('POST', `/api/agent/host/proposals/${id}/outcome`, { outcome: body.outcome, refusal: body.refusal === null ? null : cut(body.refusal, 500) })
  }
}
