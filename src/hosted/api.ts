// The hosted agent's HTTP client for FoxLeague (plan of 2026-12-12, section 5.8, the golden rule). It reads only the
// documented routes the app reads, which the reveal pin calls before and after a simulation, and makes only the free
// moves the team's agent token allows (section 5.3). Every path is checked against the list below before anything is
// sent: a path off the list, an /api/admin path in any spelling, an encoded or dotted path, another host or a query
// with a path in it is refused with HostedRouteRefused. A redirect is never followed, since it could lead off the
// list. The client holds no wallet and signs nothing: the agent token comes from FoxLeague's backend.

import { RateLimiter, readCapped } from '../util/http.ts'

/** The routes a hosted agent may call: FoxLeague's documented reads and the free moves of the agent token. */
export const HOSTED_ROUTES = [
  'GET /api/config',
  'GET /api/marketplace/recent-sales',
  'GET /api/matches/history',
  'GET /api/public/tournament-match/{id}/stats',
  'GET /api/matches/{id}/stats',
  'GET /api/users/{address}',
  'GET /api/teams/{address}',
  'GET /api/players/{address}',
  'GET /api/players/nonce/{nonce}',
  'GET /api/tournaments',
  'GET /api/tournaments/{id}',
  'GET /api/leaderboard',
  'GET /api/tournaments/availability',
  'GET /api/shop/status',
  'GET /api/matches/daily-allowance',
  'GET /api/matches/active',
  'GET /api/tournaments/my',
  'GET /api/tournaments/upcoming-matches',
  'GET /api/notifications/challenges-for-me',
  'GET /api/tournaments/invitations',
  'GET /api/teams/best-xi-ovr',
  'GET /api/matches/elo-pair/{user_id}',
  'GET /api/tournaments/{id}/invitations',
  'GET /api/shop/ranked-ticket',
  'GET /api/shop/medicine/quote',
  'GET /api/players/nonce/{nonce}/match-waiver-quote',
  'GET /api/fusion/can-fuse',
  'GET /api/marketplace/can-list',
  'GET /api/marketplace/listings',
  'GET /api/marketplace/floor-prices',
  // The free moves (section 5.3): lineup, formation, training, matches, a free join, leaving, cancelling, a range.
  'POST /api/training/train',
  'POST /api/teams/formation',
  'POST /api/teams/lineup',
  'POST /api/matches/play',
  'POST /api/tournaments/{id}/join',
  'POST /api/tournaments/{id}/leave',
  'POST /api/tournaments/{id}/cancel',
  'POST /api/tournaments/{id}/ovr-range',
] as const

export type HostedMethod = 'GET' | 'POST'

/** A path the hosted agent may not call: nothing was sent. */
export class HostedRouteRefused extends Error {}

/** A refusal or an answer FoxLeague's routes do not give: the call failed, nothing of it is data. */
export class HostedApiError extends Error {
  readonly code: string | undefined
  readonly status: number
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** What each parameter of a route may be: a whole number, or a MultiversX address. */
const PARAM: Record<string, RegExp> = {
  id: /^[0-9]{1,19}$/,
  nonce: /^[0-9]{1,19}$/,
  user_id: /^[0-9]{1,19}$/,
  address: /^erd1[02-9ac-hj-np-z]{58}$/,
}

/** One listed route as a method and a pattern of whole segments. */
const MATCHERS = HOSTED_ROUTES.map(r => {
  const [method, path] = r.split(' ') as [HostedMethod, string]
  return { method, segments: path.split('/') }
})

/** Routes FoxLeague answers without its envelope (only GET /api/config): a 2xx answer's body is the data. */
const RAW = new Set<string>(['GET /api/config'])

/**
 * A query: at most 12 `key=value` pairs. A key is letters, digits and `_`. A value as sent is letters, digits, `_`,
 * `.`, `,`, `-`, `+` and `%` with two hex digits; decoded it is letters, digits, `_`, `.`, `,`, `:`, `-` and spaces
 * (an encoded time, a list of nonces), never a path.
 */
function queryOk(query: string): boolean {
  const pairs = query.split('&')
  if (pairs.length > 12) return false
  return pairs.every(pair => {
    const m = /^([A-Za-z0-9_]{1,40})=((?:[A-Za-z0-9_.,+-]|%[0-9A-Fa-f]{2}){0,200})$/.exec(pair)
    if (!m) return false
    let value: string
    try {
      value = decodeURIComponent(m[2]!.replace(/\+/g, ' '))
    } catch {
      return false
    }
    return /^[A-Za-z0-9_.,: -]*$/.test(value)
  })
}

/** A query decoded, for the admin check; '' when it cannot be decoded (then queryOk refuses it). */
function decodedQuery(query: string): string {
  try {
    return decodeURIComponent(query.replace(/\+/g, ' '))
  } catch {
    return ''
  }
}

/** Throws HostedRouteRefused unless `method path` is a listed route with well-formed parameters. */
export function checkRoute(method: string, path: string): void {
  const refuse = (why: string): never => {
    throw new HostedRouteRefused(`${method} ${path.slice(0, 120)}: ${why}`)
  }
  if (typeof path !== 'string' || !path.startsWith('/api/')) refuse('not a path of FoxLeague\'s API')
  const [route, query, ...more] = path.split('?')
  if (/admin/i.test(path) || (query !== undefined && /admin/i.test(decodedQuery(query)))) refuse('an admin path is never the hosted agent\'s')
  if (more.length) refuse('two queries')
  // Only plain characters in the route: no encoding, no backslash, no fragment, no spaces, nothing read another way.
  if (!/^[A-Za-z0-9/_.-]+$/.test(route!)) refuse('characters a listed route never has')
  if (query !== undefined && (method !== 'GET' || !queryOk(query))) refuse('a query of a shape the list does not take')
  const segments = route!.split('/')
  if (segments.some((s, i) => i > 0 && (s === '' || s === '.' || s === '..'))) refuse('an empty or dotted segment')
  const ok = MATCHERS.some(m => {
    if (m.method !== method || m.segments.length !== segments.length) return false
    return m.segments.every((s, i) => {
      const param = /^\{(\w+)\}$/.exec(s)?.[1]
      return param ? PARAM[param]!.test(segments[i]!) : s === segments[i]
    })
  })
  if (!ok) refuse('not on the hosted agent\'s list of routes')
}

/**
 * FoxLeague's origin from a base URL: https, or http on a name of the internal network (no dot), with no user, path,
 * query or fragment. Throws otherwise, without repeating the URL (a base may carry a secret in its user part).
 */
export function hostedOrigin(baseUrl: string): string {
  let u: URL
  try {
    u = new URL(baseUrl)
  } catch {
    throw new Error('the hosted API base is not a URL')
  }
  const internal = u.protocol === 'http:' && !u.hostname.includes('.')
  if ((u.protocol !== 'https:' && !internal) || u.username || u.password || (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash) {
    throw new Error('the hosted API base must be an https origin with no path (http only on a name of the internal network)')
  }
  return u.origin
}

export interface HostedApiOptions {
  /** FoxLeague's origin: https, or http on a name of the internal network (no dot). No path, no user. */
  baseUrl: string
  /** The team's agent token, from FoxLeague's backend. */
  token: () => string | Promise<string>
  /** Requests a second (all teams together). */
  rps?: number
  fetch?: (url: string, init: RequestInit) => Promise<Response>
  timeoutMs?: number
}

export class HostedApi {
  private readonly origin: string
  private readonly token: () => string | Promise<string>
  private readonly limiter: RateLimiter
  private readonly fetcher: (url: string, init: RequestInit) => Promise<Response>
  private readonly timeoutMs: number

  constructor(o: HostedApiOptions) {
    this.origin = hostedOrigin(o.baseUrl)
    this.token = o.token
    this.limiter = new RateLimiter(o.rps ?? 5, Math.max(2, Math.floor(o.rps ?? 5)))
    this.fetcher = o.fetch ?? ((url, init) => fetch(url, init))
    this.timeoutMs = o.timeoutMs ?? 20_000
  }

  /** One call of a listed route: FoxLeague's `data` on success; HostedRouteRefused, HostedApiError or a network error otherwise. */
  async request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    checkRoute(method, path)
    const url = new URL(path, this.origin)
    // What the URL parser made of it must be exactly what was checked.
    if (url.origin !== this.origin || `${url.pathname}${url.search}` !== path) throw new HostedRouteRefused(`${method} ${path}: the URL reads differently from the path checked`)
    await this.limiter.take()
    const res = await this.fetcher(url.href, {
      method,
      redirect: 'error',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${await this.token()}`,
        'user-agent': 'foxleague-hosted-agent',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    })
    const text = await readCapped(res, url.href)
    if (res.status === 401) throw new HostedApiError('agent token refused (401): the next plan asks the backend for a new one', 401)
    let json: unknown
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      throw new HostedApiError(`unexpected answer from ${method} ${path} (HTTP ${res.status})`, res.status)
    }
    // A route without the envelope has only its status to say it failed: an error status is no answer of the route.
    if (RAW.has(`${method} ${url.pathname}`)) {
      if (res.status < 200 || res.status > 299 || json === null || typeof json !== 'object') throw new HostedApiError(`unexpected answer from ${method} ${path} (HTTP ${res.status})`, res.status)
      return json as T
    }
    const env = json as { success?: unknown; data?: unknown; error?: unknown; code?: unknown } | null
    if (!env || typeof env !== 'object' || typeof env.success !== 'boolean') throw new HostedApiError(`unexpected answer from ${method} ${path} (HTTP ${res.status})`, res.status)
    if (!env.success) throw new HostedApiError(typeof env.error === 'string' ? env.error.slice(0, 300) : 'refused', res.status, typeof env.code === 'string' ? env.code : undefined)
    return env.data as T
  }
}
