// A fake of FoxLeague's backend for the host process tests: the host's service routes (next-foxleague
// backend/src/routes/agent_host.rs) and the documented routes a snapshot reads, on one origin, with every request kept.
// Nothing here talks to a network: the tests put `fetch` in place of the global one for the run.
import { snapshot, ADDR } from '../fixtures.ts'
import type { PlayerView } from '../../src/snapshot/snapshot.ts'
import type { PlayerCard } from '../../src/foxleague/types.ts'

export const BASE = 'http://backend:8080'
export const SERVICE_TOKEN = 'service-token-for-the-host-tests-only-0123456789'

export interface Sent {
  method: string
  url: URL
  headers: Record<string, string>
  redirect?: string
  body: unknown
}

export interface FakeTeam {
  user_id: number
  wallet: string
  window_start_hour?: number
  limits?: Record<string, unknown>
  strategy?: string | null
  auto_free?: boolean
  spend_usd_micro?: number
  approved?: unknown[]
  /** The token mint answers 403 AGENT_NOT_ACTING (the team lost the agent since the list was read). */
  notActing?: boolean
  /** Every FoxLeague call made with this team's token answers 401. */
  tokenRefused?: boolean
  /** The team's shop status (GET /api/shop/status) in place of the fixture's. */
  shop?: unknown
}

/** A player's message to the manager as the backend's chat route (A-8, not built yet) would hand it to the host. */
export interface FakeChat {
  id: number
  user_id: number
  at: string
  text: string
  recent?: { from: 'player' | 'manager'; text: string }[]
  /** The host's reply, once posted. */
  reply?: unknown
}

export interface FakeWorld {
  sent: Sent[]
  teams: FakeTeam[]
  fleetCapReached: boolean
  chatEnabled: boolean
  /** The players' messages; the route lists those without a reply. */
  chat: FakeChat[]
  /** Answers of routes a test sets itself, by `METHOD path` (the path without the query). */
  routes: Map<string, (s: Sent) => { status?: number; body: unknown }>
  fetch: typeof fetch
  /** Requests sent to a route, by `METHOD path`. */
  calls(route: string): Sent[]
}

/**
 * The kinds of approved proposal each move of the agent token may name in `x-agent-proposal-id`, as the backend checks
 * it (audit finding tier5-agent-10): the route's own kind; the lineup save also for a formation with its eleven and for
 * a casual test (its eleven saved before the start, the team's own put back after); the cancel for leaving an own
 * challenge. Written here by hand, not imported: the runner must meet the contract, not its own copy of it.
 */
const MOVE_KINDS: [RegExp, string[]][] = [
  [/^\/api\/training\/train$/, ['train']],
  [/^\/api\/teams\/formation$/, ['set_formation']],
  [/^\/api\/teams\/lineup$/, ['set_formation', 'set_lineup', 'play_match']],
  [/^\/api\/matches\/play$/, ['play_match']],
  [/^\/api\/tournaments\/\d+\/join$/, ['join_tournament']],
  [/^\/api\/tournaments\/\d+\/leave$/, ['leave_tournament']],
  [/^\/api\/tournaments\/\d+\/cancel$/, ['leave_tournament']],
  [/^\/api\/tournaments\/\d+\/ovr-range$/, ['widen_range']],
]

/** FoxLeague's answer of a move of the agent token that the backend let through. */
function moveAnswer(path: string, body: unknown): unknown {
  const ok = (data: unknown) => ({ success: true, data })
  const s = snapshot()
  if (path === '/api/training/train') return ok({ ok: true })
  if (path === '/api/teams/formation') return ok({ ...s.team, formation: (body as { formation?: string })?.formation })
  if (path === '/api/teams/lineup') {
    const b = body as { lineup?: number[]; substitutes?: number[]; formation?: string }
    return ok({ ...s.team, ...(b.formation ? { formation: b.formation } : {}), lineup: b.lineup, substitutes: b.substitutes })
  }
  if (path === '/api/matches/play') return ok({ match_id: 5001 })
  if (/\/join$/.test(path)) return ok({ participant_id: 1 })
  if (/\/leave$/.test(path)) return ok({ message: 'Left the tournament.' })
  if (/\/cancel$/.test(path)) return ok({ message: 'Cancelled.' })
  return ok({})
}

/** A card of the fixture squad as FoxLeague serves it (GET /api/players/{wallet}). */
function rawCard(p: PlayerView, wallet: string): PlayerCard {
  const stats = Object.fromEntries(Object.entries(p.live).flatMap(([k, v]) => [[k, v], [`${k}_synced`, p.synced[k] ?? v], [`${k}_xp`, 0]]))
  return {
    id: p.nonce, nft_nonce: p.nonce, owner_address: wallet, name: p.name, position: p.position, rarity: p.rarity, shirt_number: p.nonce, level: 1, experience: 0,
    ...stats, condition: p.condition, condition_updated_at: '2026-12-01T00:00:00Z', stats_dirty: false, matches_played: p.competitiveMatches, competitive_matches: p.competitiveMatches,
    fusion_match_credit: 0, fusion_ready_at: null, goals: 0, assists: 0, listed_for_sale: false, sale_price: null, transferred_at: null, transfer_cooldown_hours: null,
    minted_at: '2026-12-01T00:00:00Z', yellow_cards: 0, fouls_suffered: 0, ban_yellow_cards: 0, bans_pending: 0, injured_until: null, created_at: '2026-12-01T00:00:00Z',
  } as PlayerCard
}

/** FoxLeague's answer of a documented read, in its envelope (GET /api/config without it). */
function foxAnswer(url: URL, wallet: string, userId: number, team?: FakeTeam): unknown {
  const s = snapshot()
  const path = url.pathname
  if (path === '/api/config') return s.config
  const ok = (data: unknown) => ({ success: true, data })
  const profile = { ...s.profile, id: userId, wallet_address: wallet }
  if (path.startsWith('/api/users/')) return ok(path.endsWith(wallet) ? profile : { ...s.profile, id: 9000, wallet_address: path.slice('/api/users/'.length), team_name: 'Rival' })
  if (path.startsWith('/api/teams/') && path !== '/api/teams/best-xi-ovr') return ok({ ...s.team, user_id: userId })
  if (path.startsWith('/api/players/')) return ok(path.endsWith(wallet) ? s.players.map(p => rawCard(p, wallet)) : [])
  if (path === '/api/tournaments' || path === '/api/marketplace/listings' || path === '/api/marketplace/floor-prices' || path === '/api/marketplace/recent-sales' || path === '/api/matches/history') return ok([])
  if (path === '/api/leaderboard') return ok({ users: [profile], total: 1, limit: 200, offset: 0 })
  if (path === '/api/tournaments/my') return ok({ active: [], completed: [] })
  if (path === '/api/tournaments/upcoming-matches') return ok({ lead_minutes: 30, my_team_name: 'Agent', matches: [] })
  if (path === '/api/notifications/challenges-for-me' || path === '/api/tournaments/invitations') return ok([])
  if (path === '/api/matches/active') return ok(null)
  if (path === '/api/matches/daily-allowance') return ok({ today_count: 0, daily_limit: 5, reset_hour_utc: 14 })
  if (path === '/api/shop/status') return ok(team?.shop ?? (s.auth as { shop: unknown }).shop)
  if (path === '/api/teams/best-xi-ovr') return ok({ best_xi_ovr: 40 })
  return ok(null)
}

export function fakeBackend(teams: FakeTeam[] = [{ user_id: 1, wallet: ADDR }]): FakeWorld {
  const sent: Sent[] = []
  const world: FakeWorld = {
    sent,
    teams,
    fleetCapReached: false,
    chatEnabled: false,
    chat: [],
    routes: new Map(),
    calls: route => sent.filter(s => `${s.method} ${s.url.pathname}` === route),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input))
      const headers = (init?.headers ?? {}) as Record<string, string>
      let body: unknown = undefined
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body)
        } catch {
          body = init.body
        }
      }
      const s: Sent = { method: init?.method ?? 'GET', url, headers, redirect: init?.redirect, body }
      sent.push(s)
      const json = (data: unknown, status = 200) => Response.json(data, { status })
      // A move of the agent token: the backend lets it through only for the team's own approved free proposal of a kind
      // that matches the route (tier5-agent-10), and answers 403 otherwise.
      if (s.method !== 'GET' && !url.pathname.startsWith('/api/agent/host/')) {
        const team = world.teams.find(t => headers.authorization === `Bearer fla_team${t.user_id}`)
        if (!team) return new Response('unknown token', { status: 401 })
        const id = Number(headers['x-agent-proposal-id'])
        const kinds = MOVE_KINDS.find(([re]) => re.test(url.pathname))?.[1] ?? []
        const p = (team.approved ?? []).find(x => (x as { id?: number }).id === id) as { action?: { type?: string }; paid?: boolean; expires_at?: string } | undefined
        if (!p || p.paid || !kinds.includes(p.action?.type ?? '') || !(Date.parse(p.expires_at ?? '') > Date.now())) return json({ success: false, error: 'This move needs the team\'s own approved free proposal of its kind.', code: 'AGENT_PROPOSAL_REQUIRED' }, 403)
      }
      const own = world.routes.get(`${s.method} ${url.pathname}`)
      if (own) {
        const r = own(s)
        return json(r.body, r.status ?? 200)
      }
      if (url.pathname.startsWith('/api/agent/host/')) {
        if (headers['x-agent-service-token'] !== SERVICE_TOKEN) return json({ success: false, error: 'Not the agent\'s host.', code: 'AGENT_HOST_UNAUTHORIZED' }, 401)
        if (s.method === 'GET' && url.pathname === '/api/agent/host/entitlements') {
          return json({
            success: true,
            data: {
              teams: world.teams.map(t => ({
                user_id: t.user_id,
                wallet: t.wallet,
                right: 'allowlist',
                settings: { limits: t.limits ?? { level: 'hunter' }, strategy: t.strategy ?? null, window_start_hour: t.window_start_hour ?? 6, auto_free: t.auto_free ?? false, points_per_week: 0, digest_hours: [] },
                period_start: '2026-12-01T00:00:00Z',
                period_end: '2027-01-01T00:00:00Z',
                period_spend_usd_micro: t.spend_usd_micro ?? 1_200_000,
                slowed: false,
                stopped: false,
                approved: t.approved ?? [],
              })),
              bands: { period_ai_cap_usd: 10, period_ai_stop_usd: 15, chat_per_day: 10, relay_tx_per_day: 10, fleet_ai_day_cap_usd: 100 },
              fleet_spend_today_usd_micro: 0,
              fleet_cap_reached: world.fleetCapReached,
              chat_enabled: world.chatEnabled,
            },
          })
        }
        const mint = /^\/api\/agent\/host\/teams\/(\d+)\/token$/.exec(url.pathname)
        if (s.method === 'POST' && mint) {
          const t = world.teams.find(x => x.user_id === Number(mint[1]))
          if (!t || t.notActing) return json({ success: false, error: 'The agent does not run for this team now.', code: 'AGENT_NOT_ACTING' }, 403)
          return json({ success: true, data: { token: `fla_team${t.user_id}`, expires_at: new Date(Date.now() + 180 * 60_000).toISOString() } })
        }
        if (s.method === 'POST' && url.pathname === '/api/agent/host/usage') return json({ success: true, data: { usage_id: 700 + world.calls('POST /api/agent/host/usage').length, period_spend_usd_micro: 0, slowed: false, stopped: false, fleet_cap_reached: false } })
        if (s.method === 'POST' && url.pathname === '/api/agent/host/plans') {
          const n = (body as { proposals?: unknown[] })?.proposals?.length ?? 0
          return json({ success: true, data: { plan_id: 800 + world.calls('POST /api/agent/host/plans').length, proposal_ids: Array.from({ length: n }, (_, i) => 900 + i), auto_approved: 0, withdrawn: 0 } })
        }
        if (s.method === 'GET' && url.pathname === '/api/agent/host/chat') return json({ success: true, data: { messages: world.chat.filter(m => m.reply === undefined).map(({ reply: _, ...m }) => m) } })
        const reply = /^\/api\/agent\/host\/chat\/(\d+)\/reply$/.exec(url.pathname)
        if (s.method === 'POST' && reply) {
          const m = world.chat.find(x => x.id === Number(reply[1]))
          if (!m) return json({ success: false, error: 'No such message.' }, 404)
          if (m.reply !== undefined) return json({ success: false, error: 'This message has its reply.', code: 'AGENT_CHAT_ANSWERED' }, 409)
          m.reply = body
          return json({ success: true, data: { id: m.id } })
        }
        if (s.method === 'POST' && /^\/api\/agent\/host\/proposals\/\d+\/outcome$/.test(url.pathname)) return json({ success: true, data: { id: Number(url.pathname.split('/')[5]), state: (body as { outcome?: string })?.outcome } })
        return json({ success: false, error: 'not found' }, 404)
      }
      // A documented FoxLeague read or move: the team is the one whose token came with it, or the first one.
      const auth = headers.authorization
      const team = auth ? world.teams.find(t => auth === `Bearer fla_team${t.user_id}`) : undefined
      if (auth && !team) return new Response('unknown token', { status: 401 })
      if (team?.tokenRefused) return new Response('token refused', { status: 401 })
      const me = team ?? world.teams[0]!
      if (s.method !== 'GET') return json(moveAnswer(url.pathname, body))
      // The upcoming matches come with FoxLeague's count of them (X-Total-Count): none here.
      if (url.pathname === '/api/tournaments/upcoming-matches') return Response.json(foxAnswer(url, me.wallet, me.user_id, team), { headers: { 'x-total-count': '0' } })
      return json(foxAnswer(url, me.wallet, me.user_id, team))
    }) as typeof fetch,
  }
  return world
}

/** Runs `fn` with the fake in place of the global fetch, and puts the real one back. */
export async function withFake<T>(w: FakeWorld, fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch
  globalThis.fetch = w.fetch
  try {
    return await fn()
  } finally {
    globalThis.fetch = real
  }
}

/** A chain whose reads answer at once: the team's EGLD and nonce, no tokens, the EGLD price; no pool. */
export const fakeChain = { account: async (address: string) => ({ address, nonce: 1, balance: 10n ** 19n }), esdts: async () => [], egldUsd: async () => 4.5, query: async () => { throw new Error('no pool in this test') } }
