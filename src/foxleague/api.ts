// FoxLeague public HTTP API, as the web app calls it (frontend/src/lib/api.ts). A refusal is HTTP
// 200 with success:false (docs/FOXLEAGUE-INTEGRATION.md 1.3); the auth extractor answers 401 in
// plain text, and the client signs a fresh login once and replays, like the web app.

import { HttpError, MAX_RETRY_AFTER_S, RateLimiter, requestJson, sleep } from '../util/http.ts'
import { MAINNET } from '../config.ts'
import type { AgentWallet } from '../wallet/wallet.ts'
import type {
  DailyAllowance,
  EloPairStatus,
  FoxConfig,
  PlayerCard,
  MatchWaiverQuote,
  OrganizerFeeQuote,
  RankedTicketView,
  ShopStatus,
  Team,
  Tournament,
  TournamentDetail,
  UpcomingMatch,
  UpcomingMatches,
  UserProfile,
  ChallengeForMe,
  PendingLeagueInvitation,
  LeagueInvitationsView,
  BestXiOvr,
  ActiveMatch,
  MyTournaments,
  LeaderboardPage,
  CanFuse,
  CanList,
  FusionPrepared,
  FloorPrice,
  MarketListing,
  MedicineQuote,
  StadiumQuote,
  MatchFormations,
  MatchHistoryRow,
} from './types.ts'
import { STATS } from './types.ts'
import type { MarketSale } from '../snapshot/market.ts'
import type { AvailabilityQuery, TournamentAvailability } from '../snapshot/calendar.ts'

export class ApiRefusal extends Error {
  readonly code: string | undefined
  readonly data: unknown
  /**
   * The HTTP status of a refusal FoxLeague gave in its own envelope (success false), where the status says which gate
   * refused. Not set on an answer that is not its envelope ("unexpected answer", which counts as no answer) nor on a
   * refusal made here: a rule that needs the status then takes the careful side.
   */
  readonly httpStatus: number | undefined
  constructor(message: string, code?: string, data?: unknown, httpStatus?: number) {
    super(message)
    this.code = code
    this.data = data
    this.httpStatus = httpStatus
  }
  /** The payment was not refused, only not verifiable yet: keep the hash, confirm it again later. */
  get isTxPending(): boolean {
    return this.code === 'tx_pending'
  }
}

/**
 * Nothing of the request was sent: the sign-in it needs failed (refused, no answer, a text that is not FoxLeague's), or
 * the code and the text check before a Champions leave did (R135A-2). A refusal, so no caller reads it as an answer
 * lost after the request went out (a match that may have started, a create that may exist); a confirm after a payment
 * asks again with the same hash, as it does after a lost answer. Never FoxLeague's answer about the request itself
 * either: no reader takes its words, code or status for a refusal of that request, a final word about a payment or
 * "not found" (R135C-1).
 */
export class NotSent extends ApiRefusal {}

/**
 * A failure before the request was sent, as a NotSent: FoxLeague's own refusal keeps its words, code and status. A page
 * that is not JSON gives its status only, never its text (R135C-1), as `call()` does for an answer without the envelope.
 */
function notSent(err: unknown, what: string): NotSent {
  if (err instanceof NotSent) return err
  const why = err instanceof HttpError ? `HTTP ${err.status}` : err instanceof Error ? err.message : String(err)
  return err instanceof ApiRefusal ? new NotSent(`${what}: ${why}`, err.code, err.data, err.httpStatus) : new NotSent(`${what}: ${why}`)
}

/** FoxLeague's own words of a refusal in its envelope; null for any other answer, whose text is not repeated (R135C-1). */
function envelopeError(json: unknown): string | null {
  if (json === null || typeof json !== 'object' || !('success' in json) || json.success !== false) return null
  const { error } = json as { error?: unknown }
  return typeof error === 'string' ? error : null
}

interface Envelope<T> {
  success: boolean
  data?: T
  error?: string
  code?: string
}

/** How long a Play may take to answer: FoxLeague's slot wait (at most 35 s) and the match start, with room to spare. */
const PLAY_MATCH_TIMEOUT_MS = 95_000

/** The rows asked for in one page of the upcoming matches (FoxLeague's UPCOMING_MAX_LIMIT), and the most pages read. */
export const UPCOMING_LIMIT = 200
export const UPCOMING_MAX_PAGES = 5

/**
 * A one-time code FoxLeague issues with the text a wallet signs (auth_codes.rs SignCode, FoxLeague #931 of 21 Dec 2026):
 * POST /api/auth/challenge for a sign-in, POST /api/auth/action-challenge for an action that cannot be undone.
 */
export interface SignCode {
  /** 32 lower-case hexadecimal characters. */
  code: string
  /** The exact text to sign. */
  message: string
  /** Unix seconds, FoxLeague's own clock. */
  issued_at: number
  expires_at: number
}

/**
 * The moment FoxLeague stops taking its old sign-in text `foxleague:chain={chain}:auth-{second}` (auth.rs
 * OLD_SIGN_IN_TEXT_UNTIL). Before it the old text is signed only for a FoxLeague without the code route (HTTP 404: a
 * backend older than #931, such as a rollback); never after it.
 */
export const OLD_SIGN_IN_TEXT_UNTIL = Date.parse('2027-01-06T14:00:00Z')

/**
 * How long a wallet's failed sign-in is not asked again (R135A-1): the calls in that time get its refusal without asking
 * FoxLeague. FoxLeague gives one machine 30 sign-in codes a minute (POST /api/auth/challenge); ten wallets that each
 * ask at most once in 20 seconds stay within it, during a fault too.
 */
export const SIGN_IN_PAUSE_MS = 20_000

/**
 * The site FoxLeague's signed texts name for a FoxLeague address, as its auth_codes.rs site_of builds it from its own
 * address: the host in lower case, without the scheme, a port, a path or a leading `www.`. Empty when the address has
 * no host: then no text names it and nothing is signed.
 */
export function siteOf(url: string): string {
  let host: string
  try {
    host = new URL(url.trim()).hostname.toLowerCase()
  } catch {
    return ''
  }
  return host.startsWith('www.') ? host.slice(4) : host
}

const CODE_SHAPE = /^[0-9a-f]{32}$/
const ISSUED_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
/** One line of plain printable ASCII: what FoxLeague's texts are, so every wallet shows them whole. */
const PLAIN_LINE = /^[\x20-\x7e]+$/

/**
 * The code and the text of FoxLeague's answer, when the text is exactly `{first} Only sign this on {site} or in the
 * FoxLeague app. Chain: {chain}. Code: {code}. Issued: {YYYY-MM-DDTHH:MM:SSZ}.` (auth_codes.rs) with the answer's own
 * code; anything else throws and nothing is signed. `first` is the one sentence the caller means to sign, so a sign-in
 * never signs an action and an action never signs a sign-in or another action. The issue time is FoxLeague's own and
 * is not held to this machine's clock. FoxLeague's text is never repeated in an error, which is a NotSent: what the
 * text was for is not sent either.
 */
export function checkedSignCode(answer: unknown, first: string, site: string, chain: string): { code: string; message: string } {
  const a = answer !== null && typeof answer === 'object' ? (answer as Partial<Record<keyof SignCode, unknown>>) : {}
  const { code, message } = a
  if (!site) throw new NotSent('the FoxLeague address has no site to sign for: nothing signed')
  if (typeof code !== 'string' || !CODE_SHAPE.test(code)) throw new NotSent('FoxLeague\'s answer has no code of 32 lower-case hexadecimal characters: nothing signed')
  if (typeof message !== 'string' || !PLAIN_LINE.test(message)) throw new NotSent('the text FoxLeague asks to sign is not one line of plain ASCII: nothing signed')
  const head = `${first} Only sign this on ${site} or in the FoxLeague app. Chain: ${chain}. Code: ${code}. Issued: `
  const issued = message.startsWith(head) && message.endsWith('.') ? message.slice(head.length, -1) : ''
  if (!ISSUED_SHAPE.test(issued) || Number.isNaN(Date.parse(issued))) {
    throw new NotSent(`the text FoxLeague asks to sign is not "${first}" for ${site}, chain ${chain} and its own code: nothing signed`)
  }
  return { code, message }
}

export class FoxLeague {
  private readonly base: string
  private readonly limiter: RateLimiter
  private readonly sessions = new Map<string, { token: string; at: number }>()
  /** The site FoxLeague's signed texts must name: the host of the configured address (siteOf). */
  private readonly site: string
  /** The chain FoxLeague's signed texts must name: the agent's own. */
  private readonly chain: string = MAINNET.chainId

  constructor(baseUrl: string, rps: number) {
    this.base = `${baseUrl}/api`
    this.site = siteOf(baseUrl)
    this.limiter = new RateLimiter(rps, Math.max(2, Math.floor(rps)))
  }

  // ---- plumbing ----

  private async call<T>(path: string, opts: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; wallet?: AgentWallet; timeoutMs?: number; raw?: boolean; headers?: Record<string, string>; seen?: (headers: Headers) => void } = {}): Promise<T> {
    const doCall = async (): Promise<{ status: number; json: unknown }> => {
      const headers: Record<string, string> = { ...opts.headers }
      if (opts.wallet) headers.authorization = `Bearer ${await this.token(opts.wallet)}`
      try {
        return await requestJson<unknown>(this.limiter, `${this.base}${path}`, {
          method: opts.method,
          body: opts.body,
          headers,
          timeoutMs: opts.timeoutMs,
          // The headers of the answer read last: a 401 asked again gives those of the second answer.
          onHeaders: opts.seen,
        })
      } catch (err) {
        // The auth extractor's 401 has a plain-text body, which requestJson reports as HttpError.
        if (err instanceof HttpError && err.status === 401) return { status: 401, json: null }
        throw err
      }
    }
    let res = await doCall()
    if (res.status === 401 && opts.wallet) {
      this.sessions.delete(opts.wallet.address)
      res = await doCall()
    }
    if (res.status === 401) throw new ApiRefusal('session rejected (401)')
    if (opts.raw) {
      // A route answered without the envelope has only its HTTP status to say it failed: an error status with a JSON
      // body (FoxLeague's own, or an edge in front of it) is no answer of the route (audit 2026-11-11, EDGE-6). The
      // body is not repeated: it may be text of a server that is not FoxLeague.
      if (res.status < 200 || res.status > 299) throw new ApiRefusal(`unexpected answer from ${path} (HTTP ${res.status})`)
      return res.json as T
    }
    const env = res.json as Envelope<T> | null
    if (!env || typeof env !== 'object' || !('success' in env)) {
      throw new ApiRefusal(`unexpected answer from ${path} (HTTP ${res.status})`)
    }
    if (!env.success) throw new ApiRefusal(env.error ?? 'refused', env.code, env.data, res.status)
    return env.data as T
  }

  /**
   * Session token for an agent: sign FoxLeague's one-time sign-in code (docs/FOXLEAGUE-INTEGRATION.md section 2). Logins
   * in flight: calls made together share one, since a code and a signature sign in once.
   */
  private readonly logins = new Map<string, Promise<string>>()
  /** Each wallet's last failed sign-in: its refusal, given again without asking FoxLeague until `until` (R135A-1). */
  private readonly signInFailed = new Map<string, { until: number; why: string }>()
  /** Until when FoxLeague's sign-in codes for this machine are spent (the Retry-After of its 429): no wallet asks one. */
  private codesSpentUntil = 0

  private token(wallet: AgentWallet): Promise<string> {
    const cached = this.sessions.get(wallet.address)
    // Sessions last 24 h by default; re-sign well before.
    if (cached && Date.now() - cached.at < 12 * 3600_000) return Promise.resolve(cached.token)
    let login = this.logins.get(wallet.address)
    if (!login) {
      const held = this.signInHeld(wallet.address)
      if (held) return Promise.reject(held)
      login = this.login(wallet).finally(() => this.logins.delete(wallet.address))
      this.logins.set(wallet.address, login)
    }
    return login
  }

  /**
   * The refusal of a sign-in that is not asked again yet (R135A-1): the wallet's own failure, for SIGN_IN_PAUSE_MS, or
   * FoxLeague's budget of codes for this machine spent, until its Retry-After. Null when the wallet may ask FoxLeague.
   */
  private signInHeld(address: string): NotSent | null {
    const now = Date.now()
    const failed = this.signInFailed.get(address)
    const until = Math.max(failed?.until ?? 0, this.codesSpentUntil)
    if (now >= until) return null
    const why = failed && now < failed.until ? failed.why : 'login failed: FoxLeague\'s sign-in codes for this machine are spent'
    return new NotSent(`${why}; the sign-in is asked again from ${new Date(until).toISOString().replace(/\.\d{3}Z$/, 'Z')}`)
  }

  /**
   * FoxLeague's 429 on a sign-in code: its budget counts every request of this machine, so no wallet asks a code before
   * its Retry-After (seconds or a date). One over a minute is held to a minute, as the reads hold it: a header never
   * parks the agents (ATTACK-4). Without a readable one the wallet's own pause applies to all.
   */
  private codesSpent(retryAfter: string | null): void {
    const header = retryAfter?.trim() ?? ''
    const askedS = /^\d+(\.\d+)?$/.test(header) ? Number(header) : header ? (Date.parse(header) - Date.now()) / 1000 : Number.NaN
    const waitMs = Number.isFinite(askedS) && askedS > 0 ? Math.min(Math.ceil(askedS * 1000), MAX_RETRY_AFTER_S * 1000) : SIGN_IN_PAUSE_MS
    this.codesSpentUntil = Math.max(this.codesSpentUntil, Date.now() + waitMs)
  }

  /** The second each wallet last signed the old text: a signature logs in once, so the next one waits for a newer second. */
  private readonly lastLoginSecond = new Map<string, number>()

  /**
   * A new session. Whatever fails (a refusal, no answer, a text that is not FoxLeague's) is a NotSent: the call that
   * needed the session was not sent (R135A-2). The failure is held for SIGN_IN_PAUSE_MS (R135A-1).
   */
  private async login(wallet: AgentWallet): Promise<string> {
    try {
      const body = await this.signIn(wallet)
      const { status, json } = await requestJson<Envelope<{ token: string }>>(this.limiter, `${this.base}/auth/verify`, { method: 'POST', body })
      if (!json?.success || !json.data?.token) throw new NotSent(`login failed: ${envelopeError(json) ?? `no token (HTTP ${status})`}`)
      this.sessions.set(wallet.address, { token: json.data.token, at: Date.now() })
      this.signInFailed.delete(wallet.address)
      return json.data.token
    } catch (err) {
      const refusal = notSent(err, 'login failed')
      this.signInFailed.set(wallet.address, { until: Date.now() + SIGN_IN_PAUSE_MS, why: refusal.message })
      throw refusal
    }
  }

  /**
   * What POST /api/auth/verify is sent: {address, code, signature}, the signature of the text FoxLeague answered to POST
   * /api/auth/challenge with that code, once checkedSignCode found it to be exactly FoxLeague's sign-in text for this
   * site, chain and code (FoxLeague #931). Only a FoxLeague without that route (HTTP 404) gets the old text, before
   * OLD_SIGN_IN_TEXT_UNTIL only; any other failure (a refusal, its budget of 30 codes a minute, an error, no answer)
   * signs nothing. A 429 holds every wallet's next code until its Retry-After (codesSpent).
   */
  private async signIn(wallet: AgentWallet): Promise<Record<string, unknown>> {
    let answer: { status: number; json: unknown }
    let retryAfter: string | null = null
    try {
      answer = await requestJson<unknown>(this.limiter, `${this.base}/auth/challenge`, { method: 'POST', onHeaders: h => { retryAfter = h.get('retry-after') } })
    } catch (err) {
      // A 404 page that is not JSON (an edge in front of FoxLeague) is still no such route.
      if (!(err instanceof HttpError && err.status === 404)) throw err
      answer = { status: 404, json: null }
    }
    if (answer.status === 404) return this.oldSignIn(wallet)
    if (answer.status === 429) this.codesSpent(retryAfter)
    const env = answer.json as Envelope<unknown> | null
    if (answer.status < 200 || answer.status > 299 || !env || typeof env !== 'object' || env.success !== true) {
      throw new NotSent(`login failed: no sign-in code (${envelopeError(env) ?? `HTTP ${answer.status}`})`)
    }
    const { code, message } = checkedSignCode(env.data, `Sign in to FoxLeague at ${this.site}.`, this.site, this.chain)
    return { address: wallet.address, code, signature: wallet.signMessage(message) }
  }

  /** The old sign-in text, for a FoxLeague without the code route: refused from OLD_SIGN_IN_TEXT_UNTIL on. */
  private async oldSignIn(wallet: AgentWallet): Promise<Record<string, unknown>> {
    let timestamp = Math.floor(Date.now() / 1000)
    const last = this.lastLoginSecond.get(wallet.address) ?? 0
    if (timestamp <= last) {
      await sleep((last + 1) * 1000 - Date.now() + 10)
      timestamp = last + 1
    }
    if (timestamp * 1000 >= OLD_SIGN_IN_TEXT_UNTIL) {
      throw new NotSent('login failed: FoxLeague answers no sign-in code (HTTP 404) and has refused its old sign-in text since 2027-01-06 14:00 UTC: nothing signed')
    }
    this.lastLoginSecond.set(wallet.address, timestamp)
    return { address: wallet.address, timestamp, signature: wallet.signMessage(`foxleague:chain=${this.chain}:auth-${timestamp}`) }
  }

  // ---- public reads ----

  /**
   * The game settings (GET /api/config, the one route FoxLeague answers without its envelope). Only an answer that is
   * the settings is returned: an object with the registration fee in atomic units, a field every answer carries and the
   * registration pays by. Anything else throws, so the snapshot keeps `config` null with a warning and the rules refuse
   * ("live config unavailable"), never run on an object with none of the fields (audit 2026-11-11, EDGE-6).
   */
  async config(): Promise<FoxConfig> {
    const c = await this.call<unknown>('/config', { raw: true })
    const fee = c !== null && typeof c === 'object' && !Array.isArray(c) ? (c as { registration_fee_wei?: unknown }).registration_fee_wei : undefined
    if (typeof fee !== 'string' || !/^\d+$/.test(fee)) throw new ApiRefusal('unexpected answer from /config (not the game settings: no registration fee in it)')
    return c as FoxConfig
  }

  /** Marketplace sales, newest first (public; at most 100 a page). */
  recentSales(limit = 100, offset = 0): Promise<MarketSale[]> {
    return this.call<MarketSale[]>(`/marketplace/recent-sales?limit=${limit}&offset=${offset}`)
  }

  /** A team's revealed matches, newest first (public for any wallet). */
  matchHistory(address: string, limit = 50): Promise<MatchHistoryRow[]> {
    return this.call<MatchHistoryRow[]>(`/matches/history?wallet_address=${encodeURIComponent(address)}&limit=${limit}`)
  }

  /**
   * Both formations of a revealed match and each eleven's strength, from its public statistics (about 120 KB:
   * GET /api/public/tournament-match/{id}/stats for a tournament or 1v1 match, /api/matches/{id}/stats for ranked
   * and casual). null while FoxLeague still hides them (before the reveal) or the match has no such id.
   */
  async matchFormations(m: Pick<MatchHistoryRow, 'id' | 'tournament_match_id'>): Promise<MatchFormations | null> {
    const path = typeof m.tournament_match_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(m.tournament_match_id)
      ? `/public/tournament-match/${m.tournament_match_id}/stats`
      : Number.isSafeInteger(m.id) && (m.id as number) > 0 ? `/matches/${m.id}/stats` : null
    if (!path) return null
    const s = await this.call<{ gated?: boolean; home_formation?: unknown; away_formation?: unknown; home_lineup?: unknown; away_lineup?: unknown } | null>(path)
    if (!s || s.gated || typeof s.home_formation !== 'string' || typeof s.away_formation !== 'string') return null
    return { home: s.home_formation, away: s.away_formation, homeStrength: elevenStrength(s.home_lineup), awayStrength: elevenStrength(s.away_lineup) }
  }

  /** null when the wallet never logged in (`User not found`). */
  async user(address: string): Promise<UserProfile | null> {
    try {
      return await this.call<UserProfile>(`/users/${address}`)
    } catch (err) {
      if (err instanceof ApiRefusal && /not found/i.test(err.message)) return null
      throw err
    }
  }

  /**
   * A team. Its formation, eleven, bench and overall are answered to the team's own session only: pass the
   * agent's `wallet` for its own team. Anyone else's team comes back `hidden`, with those fields empty.
   */
  async team(address: string, wallet?: AgentWallet): Promise<Team | null> {
    try {
      const t = await this.call<Partial<Team> & Pick<Team, 'id' | 'user_id' | 'name'>>(`/teams/${address}`, wallet && wallet.address === address ? { wallet } : {})
      const hidden = !Array.isArray(t.lineup)
      return { ...t, coach_name: t.coach_name ?? null, badge: t.badge ?? null, formation: t.formation ?? '', lineup: t.lineup ?? [], substitutes: t.substitutes ?? [], team_overall: t.team_overall ?? 0, ...(hidden ? { hidden } : {}) }
    } catch (err) {
      // The own team's sign-in failed: the team is unread, never "no team", whatever the words (R135C-1).
      if (err instanceof NotSent) throw err
      if (err instanceof ApiRefusal && /not found/i.test(err.message)) return null
      throw err
    }
  }

  /**
   * Roster (30 s server cache, never invalidated): read single cards with player() after a change. Asked with the
   * wallet's own session, FoxLeague reads the cards from the chain; anyone else gets its own records (2026-10-07).
   * Listed cards are left out either way.
   */
  players(address: string, wallet?: AgentWallet): Promise<PlayerCard[]> {
    return this.call<PlayerCard[]>(`/players/${address}`, wallet ? { wallet } : {})
  }

  player(nonce: number): Promise<PlayerCard> {
    return this.call<PlayerCard>(`/players/nonce/${nonce}`)
  }

  /** A page of tournaments, newest first (FoxLeague pages its lists: at most 500 rows a page, `offset` for more). */
  tournaments(q: { status?: string; kind?: 'standard' | 'challenge'; tier?: string; format?: string; limit?: number; offset?: number } = {}): Promise<Tournament[]> {
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]): [string, string] => [k, String(v)]))
    return this.call<Tournament[]>(`/tournaments${params.size ? `?${params}` : ''}`)
  }

  /**
   * A tournament's detail. With the agent's wallet its session goes along: FoxLeague answers the caller's own
   * fields (for a private tournament, whether this team is invited) only to that session.
   */
  tournament(id: number, wallet?: AgentWallet): Promise<TournamentDetail> {
    return this.call<TournamentDetail>(`/tournaments/${id}${wallet ? `?wallet_address=${wallet.address}` : ''}`, wallet ? { wallet } : {})
  }

  leaderboard(limit = 50, offset = 0): Promise<LeaderboardPage> {
    return this.call<LeaderboardPage>(`/leaderboard?limit=${limit}&offset=${offset}`)
  }

  /**
   * FoxLeague's free starts for a new tournament of this format and size, by the rule create applies (public, no
   * session; tournament_slots.rs). `days` 1 to 14 from `from` (default now). See src/snapshot/calendar.ts.
   */
  tournamentAvailability(q: AvailabilityQuery): Promise<TournamentAvailability> {
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]): [string, string] => [k, String(v)]))
    return this.call<TournamentAvailability>(`/tournaments/availability?${params}`)
  }

  async isWhitelisted(address: string): Promise<boolean> {
    return (await this.call<{ is_whitelisted: boolean }>(`/whitelist/check?wallet_address=${address}`)).is_whitelisted
  }

  // ---- authed reads (the agent's own wallet) ----

  shopStatus(w: AgentWallet): Promise<ShopStatus> {
    return this.call<ShopStatus>(`/shop/status?wallet_address=${w.address}`, { wallet: w })
  }

  dailyAllowance(w: AgentWallet): Promise<DailyAllowance> {
    return this.call<DailyAllowance>(`/matches/daily-allowance?wallet_address=${w.address}`, { wallet: w })
  }

  activeMatch(w: AgentWallet): Promise<ActiveMatch | null> {
    return this.call<ActiveMatch | null>(`/matches/active?wallet_address=${w.address}`, { wallet: w })
  }

  myTournaments(w: AgentWallet): Promise<MyTournaments> {
    return this.call<MyTournaments>('/tournaments/my', { wallet: w })
  }

  /**
   * The team's fixtures, read whole (audit 2026-11-16, R2M-3). FoxLeague pages them (tournaments.rs: 50 rows when no
   * `limit` is asked, at most 200, kickoff first, the last day's finished games at the front, the total in
   * X-Total-Count): read by pages of UPCOMING_LIMIT until the total. Only the total tells the whole list from a part:
   * FoxLeague sends it on every answer whose count it read (0 with an empty list), and none when that count fails,
   * when its row read may have failed too and answered an empty list (R76A-1). FoxLeague reads the rows and the total
   * as two queries, and the list is live (finished games age out at the front, a tournament going active lists all its
   * fixtures), so a list that moved while it was read is not read whole either (FC-2): a later page with another total
   * than the first, a fixture listed twice (by its tournament_match_id), rows past the total, or a list of more than
   * one page with a row that has no id to tell. An answer without a readable total, more than UPCOMING_MAX_PAGES pages,
   * rows gone between two pages or an answer without its list throw too: the snapshot then keeps the list unread and
   * every rule that counts owed matches refuses (MON-1), never reads a part as the whole.
   */
  async upcomingMatches(w: AgentWallet): Promise<UpcomingMatches> {
    const moved = (why: string) => new ApiRefusal(`your upcoming matches changed while they were read (${why}): not read whole`)
    let first: UpcomingMatches | null = null
    let firstTotal: number | null = null
    const rows: UpcomingMatch[] = []
    const ids = new Set<string>()
    let unnamed = 0
    for (let page = 0; page < UPCOMING_MAX_PAGES; page++) {
      let total: number | null = null
      const part = await this.call<UpcomingMatches>(`/tournaments/upcoming-matches?limit=${UPCOMING_LIMIT}&offset=${rows.length}`, {
        wallet: w,
        seen: h => {
          const t = h.get('x-total-count')
          total = t && /^\d{1,9}$/.test(t.trim()) ? Number(t.trim()) : null
        },
      })
      if (!part || typeof part !== 'object' || !Array.isArray(part.matches)) throw new ApiRefusal('unexpected answer from /tournaments/upcoming-matches (no list of matches)')
      if (total === null) throw new ApiRefusal('your upcoming matches came without FoxLeague\'s count of them (X-Total-Count): not read whole')
      if (firstTotal !== null && total !== firstTotal) throw moved(`a count of ${firstTotal}, then ${total}`)
      firstTotal ??= total
      first ??= part
      for (const m of part.matches as unknown[]) {
        const id = m && typeof m === 'object' ? (m as { tournament_match_id?: unknown }).tournament_match_id : undefined
        if (typeof id !== 'string' || !id) unnamed++
        else if (ids.has(id)) throw moved('a fixture listed twice')
        else ids.add(id)
      }
      rows.push(...part.matches)
      if (rows.length > total) throw moved(`${rows.length} rows for a count of ${total}`)
      if (rows.length === total) {
        if (page > 0 && unnamed) throw new ApiRefusal(`your upcoming matches came in ${page + 1} pages with ${unnamed} rows that have no id to tell a row read twice: not read whole`)
        return { ...first, matches: rows }
      }
      if (!part.matches.length) throw moved(`${rows.length} of ${total}`)
    }
    throw new ApiRefusal(`your upcoming matches are more than ${UPCOMING_LIMIT * UPCOMING_MAX_PAGES} rows: not read whole`)
  }

  challengesForMe(w: AgentWallet): Promise<ChallengeForMe[]> {
    return this.call<ChallengeForMe[]>('/notifications/challenges-for-me', { wallet: w })
  }

  /** The team's pending League + Knockout invitations. */
  leagueInvitations(w: AgentWallet): Promise<PendingLeagueInvitation[]> {
    return this.call<PendingLeagueInvitation[]>('/tournaments/invitations', { wallet: w })
  }

  /** The team's best XI OVR (what a tournament's or a 1v1's OVR range is checked against at the join). */
  bestXiOvr(w: AgentWallet): Promise<BestXiOvr> {
    return this.call<BestXiOvr>('/teams/best-xi-ovr', { wallet: w })
  }

  /** GET /api/matches/elo-pair/{user_id}: the ELO pair cap between this team and `userId` in the current game day. */
  eloPair(w: AgentWallet, userId: number): Promise<EloPairStatus> {
    if (!Number.isSafeInteger(userId) || userId <= 0) return Promise.reject(new Error(`not a user id: ${userId}`))
    return this.call<EloPairStatus>(`/matches/elo-pair/${userId}`, { wallet: w })
  }

  /** Who a League + Knockout invited (the field an agent judges before accepting). */
  leagueInvitationsView(id: number, w: AgentWallet): Promise<LeagueInvitationsView> {
    return this.call<LeagueInvitationsView>(`/tournaments/${id}/invitations`, { wallet: w })
  }

  // ---- actions (called only by the executor, never in dry run) ----

  train(w: AgentWallet, playerNonce: number, attribute: string): Promise<unknown> {
    return this.call('/training/train', { method: 'POST', wallet: w, body: { player_nonce: playerNonce, attribute } })
  }

  setFormation(w: AgentWallet, formation: string): Promise<Team> {
    return this.call<Team>('/teams/formation', { method: 'POST', wallet: w, body: { wallet_address: w.address, formation } })
  }

  /** With a `formation`, both are written in one save or neither is; alone, /teams/formation refuses a shape the saved eleven does not fit. */
  setLineup(w: AgentWallet, lineup: number[], substitutes: number[], formation?: string): Promise<Team> {
    return this.call<Team>('/teams/lineup', { method: 'POST', wallet: w, body: { wallet_address: w.address, lineup, substitutes, ...(formation ? { formation } : {}) } })
  }

  /**
   * With every match slot busy FoxLeague holds the answer until one frees, up to match.sim_slot_wait_ms (30 s by
   * default, 35 s at most), then starts the match; its own app waits 90 s (PLAY_MATCH_TIMEOUT_MS). Audit C2.
   */
  playMatch(w: AgentWallet, matchType: 'casual' | 'ranked'): Promise<{ match_id: number; ranked_paid?: boolean }> {
    return this.call('/matches/play', { method: 'POST', wallet: w, body: { wallet_address: w.address, match_type: matchType }, timeoutMs: PLAY_MATCH_TIMEOUT_MS })
  }

  joinTournament(w: AgentWallet, id: number, txHash?: string): Promise<{ participant_id: number; condition_warning?: string }> {
    return this.call(`/tournaments/${id}/join`, { method: 'POST', wallet: w, body: txHash ? { tx_hash: txHash } : {} })
  }

  /** Creator only, while open and with no seat taken (leave first): closes a challenge on chain. */
  cancelTournament(w: AgentWallet, id: number): Promise<{ message: string }> {
    return this.call(`/tournaments/${id}/cancel`, { method: 'POST', wallet: w })
  }

  /**
   * Leaves a tournament. A plain tournament's leave takes no body. Giving up a Champions FoxLeague seat (`champions`: a
   * League + Knockout, FoxLeague's invitation tournament) needs the wallet's fresh signature since FoxLeague #931 (21 Dec
   * 2026): the code of exactly this leave is asked from POST /api/auth/action-challenge, its text is signed only when it
   * is exactly the leave of this tournament for this site, chain and code (checkedSignCode); the code and the signature
   * go with the leave. `beforeSign` runs right before the signature (the executor's stop check). Nothing else
   * is ever asked for or signed here: no decline, no account delete, no administrator text, no sign-in. A failure
   * before the leave is sent (the id, the sign-in, the code, the text) is a NotSent; the leave's own answer stays what
   * it is, as a lost one may come after FoxLeague took the leave (R135A-2).
   */
  async leaveTournament(w: AgentWallet, id: number, o: { champions?: boolean; beforeSign?: () => void } = {}): Promise<{ message: string; refund_tx_hash?: string }> {
    if (!o.champions) return this.call(`/tournaments/${id}/leave`, { method: 'POST', wallet: w })
    let signed: { code: string; message: string }
    try {
      if (!Number.isSafeInteger(id) || id <= 0) throw new NotSent(`not a tournament id: ${id}: nothing sent`)
      const answer = await this.call<unknown>('/auth/action-challenge', { method: 'POST', wallet: w, body: { action: 'champions-leave', target: String(id) } })
      signed = checkedSignCode(answer, `Give up my seat in Champions FoxLeague tournament ${id} at ${this.site}.`, this.site, this.chain)
    } catch (err) {
      throw notSent(err, `no code for the leave of T${id}, so the leave was not sent`)
    }
    o.beforeSign?.()
    return this.call(`/tournaments/${id}/leave`, { method: 'POST', wallet: w, body: { code: signed.code, signature: w.signMessage(signed.message) } })
  }

  /** Widen the OVR range of the agent's own open tournament or challenge (a side left out keeps its bound, null removes it). */
  widenOvrRange(w: AgentWallet, id: number, body: { ovr_min?: number | null; ovr_max?: number | null }): Promise<{ ovr_min?: number | null; ovr_max?: number | null }> {
    return this.call(`/tournaments/${id}/ovr-range`, { method: 'POST', wallet: w, body })
  }

  createTournament(w: AgentWallet, body: Record<string, unknown>, idempotencyKey: string): Promise<Tournament> {
    return this.call<Tournament>('/tournaments/create', { method: 'POST', wallet: w, body, timeoutMs: 60_000, headers: { 'idempotency-key': idempotencyKey } })
  }

  /** What a ranked game costs its starter and the tickets this wallet holds. */
  rankedTicket(w: AgentWallet): Promise<RankedTicketView> {
    return this.call<RankedTicketView>(`/shop/ranked-ticket?wallet_address=${w.address}`, { wallet: w })
  }

  /** Records one ticket for a settled shopPay of its price; tx_pending: send the same hash again, never pay twice. */
  buyRankedTicket(w: AgentWallet, txHash: string): Promise<RankedTicketView> {
    return this.call<RankedTicketView>('/shop/ranked-ticket', { method: 'POST', wallet: w, body: { wallet_address: w.address, tx_hash: txHash }, timeoutMs: 60_000 })
  }

  organizerFeeQuote(w: AgentWallet, body: { format: string; max_teams: number; home_and_away: boolean; has_third_place_match: boolean; private: boolean; developer_mode: boolean; starts_at: string }): Promise<OrganizerFeeQuote> {
    return this.call<OrganizerFeeQuote>('/tournaments/organizer-fee/quote', { method: 'POST', wallet: w, body })
  }

  shopConfirm(w: AgentWallet, body: { tx_hash: string; product: string; player_nonce?: number; player_nonces?: number[]; quantity?: number }): Promise<{ purchase_id: number; message: string }> {
    return this.call('/shop/confirm', { method: 'POST', wallet: w, body: { wallet_address: w.address, ...body }, timeoutMs: 60_000 })
  }

  /** What `days` whole days of medicine cost for the wallet's own injured card, and the most days it sells. */
  medicineQuote(w: AgentWallet, nonce: number, days: number): Promise<MedicineQuote> {
    return this.call<MedicineQuote>(`/shop/medicine/quote?player_nonce=${nonce}&days=${days}`, { wallet: w })
  }

  /**
   * Confirms a settled shopPay of exactly the quote's cost as medicine (FoxLeague quotes again; any other amount, a
   * healed card or too many days comes back whole). tx_pending: send the same hash again, never pay twice.
   */
  buyMedicine(w: AgentWallet, body: { player_nonce: number; days: number; tx_hash: string }): Promise<{ player_nonce: number; cost_foxsy: number; days_paid: number; injured_until: string }> {
    return this.call('/shop/medicine', { method: 'POST', wallet: w, body: { wallet_address: w.address, ...body }, timeoutMs: 60_000 })
  }

  /** What a bigger stadium costs for each named home match of the wallet's team; its refusal names why one cannot be booked. */
  stadiumQuote(w: AgentWallet, bookings: { tournament_match_id: string; seats: number }[]): Promise<StadiumQuote> {
    return this.call<StadiumQuote>('/stadiums/quote', { method: 'POST', wallet: w, body: { bookings } })
  }

  /**
   * Books the stadiums a settled shopPay of exactly the quote's total paid for (FoxLeague prices them again; a match
   * locked meanwhile or any other amount comes back whole). tx_pending: send the same hash again, never pay twice.
   */
  bookStadium(w: AgentWallet, body: { tx_hash: string; bookings: { tournament_match_id: string; seats: number }[] }): Promise<StadiumQuote> {
    return this.call<StadiumQuote>('/stadiums/book', { method: 'POST', wallet: w, body, timeoutMs: 60_000 })
  }

  /** The sync of every dirty card, or of one card (`nonce`), as FoxLeague's player profile offers it. */
  syncPrepare(w: AgentWallet, nonce?: number): Promise<{ sc_call_data: string; receiver: string; gas_limit: number; foxsy_cost: string; nonces: number[]; player_count: number; wait_seconds: number }> {
    return this.call(`/sync/prepare?wallet_address=${w.address}${nonce === undefined ? '' : `&nonce=${nonce}`}`, { wallet: w })
  }

  syncConfirm(w: AgentWallet, txHash: string, nonces: number[]): Promise<{ confirmed: boolean; players_synced: number }> {
    return this.call('/sync/confirm', { method: 'POST', wallet: w, body: { wallet_address: w.address, tx_hash: txHash, nonces }, timeoutMs: 60_000 })
  }

  /** Relayed registration: the backend adds the relayer signature and broadcasts (real 4xx/5xx codes). */
  async relay(w: AgentWallet, signedTx: unknown): Promise<string> {
    const r = await this.call<{ tx_hash: string }>('/onboarding/relay', { method: 'POST', wallet: w, body: { signed_tx: signedTx }, timeoutMs: 45_000 })
    return r.tx_hash
  }

  // ---- fusion and the marketplace (docs 13 and 14) ----

  /** How many fusion match credits the card can still take and their price (your own card; the view is shard-bound). */
  matchWaiverQuote(w: AgentWallet, nonce: number): Promise<MatchWaiverQuote> {
    return this.call(`/players/nonce/${nonce}/match-waiver-quote`, { wallet: w })
  }

  canFuse(w: AgentWallet, nonces: number[]): Promise<CanFuse> {
    return this.call(`/fusion/can-fuse?nonces=${nonces.join(',')}`, { wallet: w })
  }

  /**
   * The fusionMint transaction of these three cards (in this order) taking the position of `nonces[positionChoice]`,
   * from FoxLeague's fusion switch on (routes/fusion_mint.rs prepare_fusion). FoxLeague checks the cards, holds a new
   * face for the wallet and signs the new card; asked again within its 10 minutes it answers the same signature. Before
   * the switch, or for a card it will not fuse, it refuses in its own words. A new signature at most every 2 seconds a
   * wallet: a quicker one is refused with the code fusion_prepare_pace.
   */
  fusionPrepare(w: AgentWallet, nonces: number[], positionChoice: number): Promise<FusionPrepared> {
    return this.call('/fusion/prepare', { method: 'POST', wallet: w, body: { nonces, position_choice: positionChoice }, timeoutMs: 45_000 })
  }

  /** Best effort: the chain indexer records the fusion on its own either way. */
  fusionConfirm(w: AgentWallet, txHash: string, burned: number[]): Promise<{ confirmed: boolean; indexed: boolean; message: string }> {
    return this.call('/fusion/confirm', { method: 'POST', wallet: w, body: { tx_hash: txHash, burned_nonces: burned }, timeoutMs: 45_000 })
  }

  canList(w: AgentWallet, nonce: number): Promise<CanList> {
    return this.call(`/marketplace/can-list?nonce=${nonce}`, { wallet: w })
  }

  listings(q: { sort_by?: 'price_asc' | 'price_desc' | 'overall_desc'; rarity?: string; limit?: number } = {}): Promise<MarketListing[]> {
    const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]): [string, string] => [k, String(v)]))
    return this.call(`/marketplace/listings${qs.size ? `?${qs}` : ''}`)
  }

  floorPrices(): Promise<FloorPrice[]> {
    return this.call('/marketplace/floor-prices')
  }

  /** An AI badge pinned on FoxLeague's IPFS node. Free before registration and for the first 3 after it;
   *  then the answer is a refusal with data.payment_required (the agent never pays for one). */
  generateBadge(w: AgentWallet, teamName: string): Promise<{ badge_ipfs_uri: string; team_name: string; regenerations_used: number; regenerations_max: number }> {
    return this.call('/onboarding/generate-badge', { method: 'POST', wallet: w, body: { team_name: teamName }, timeoutMs: 120_000 })
  }

  saveBadge(w: AgentWallet, badgeIpfsUri: string): Promise<unknown> {
    return this.call('/teams/badge', { method: 'POST', wallet: w, body: { badge_ipfs_uri: badgeIpfsUri } })
  }

  /**
   * Whether a team name can still be taken, by POST /api/register's own rule (3-15 characters, unique ignoring case,
   * spaces and hyphens). A taken or malformed name is an ApiRefusal with FoxLeague's text; it reserves nothing.
   */
  nameAvailable(w: AgentWallet, teamName: string): Promise<{ available: boolean }> {
    return this.call(`/register/name-available?name=${encodeURIComponent(teamName)}`, { wallet: w })
  }

  register(w: AgentWallet, teamName: string): Promise<{ user_id: number; team_name: string; nonces: number[] }> {
    return this.call('/register', { method: 'POST', wallet: w, body: { team_name: teamName, wallet_address: w.address }, timeoutMs: 45_000 })
  }
}

/**
 * One side's eleven as a match fielded it (a lineup of its public statistics), in the unit of lineup strength: the
 * sum over the 11 starters of their seven stats scaled by condition (stat x (50 + condition / 2) / 100). null
 * unless exactly 11 starters with every stat and their condition are there.
 */
export function elevenStrength(side: unknown): number | null {
  const players = (side as { players?: unknown } | null)?.players
  if (!Array.isArray(players)) return null
  const xi = players.filter(p => (p as { is_starter?: unknown })?.is_starter === true) as Record<string, unknown>[]
  if (xi.length !== 11) return null
  let sum = 0
  for (const p of xi) {
    const stats = STATS.map(k => p[k])
    if (!stats.every(v => typeof v === 'number' && Number.isFinite(v)) || typeof p.condition !== 'number' || !Number.isFinite(p.condition)) return null
    sum += ((stats as number[]).reduce((a, b) => a + b, 0) * (50 + (p.condition as number) / 2)) / 100
  }
  return Math.round(sum)
}

/**
 * The strongest eleven a rival can field, at full condition (the roster is public). A rival's own eleven is no longer
 * public, and this is never less than it, so a check against it is at least as strict as one against the real lineup.
 * null when fewer than eleven cards are to be seen.
 *
 * FoxLeague leaves the cards a team has listed for sale out of its roster, and an auction without a bid can be cancelled
 * before the match: a rival could list its best cards and read weaker than it plays. Its public best XI OVR (the average
 * of eleven cards' OVR, a card's OVR being the average of its seven stats) counts every card it owns, so the strength is
 * never under it (audit 2026-12-20, SEC-1). `ovr`: that number when the caller has just read it, else the public profile
 * is asked. A profile that cannot be read throws, as the roster does: unknown, never the roster alone. An answer without
 * the number leaves the roster: a rival cannot take it out of FoxLeague's answer.
 */
export async function rivalStrength(fox: Pick<FoxLeague, 'players'> & Partial<Pick<FoxLeague, 'user'>>, wallet: string, ovr?: number | null): Promise<number | null> {
  const [cards, best] = await Promise.all([fox.players(wallet), typeof ovr === 'number' ? ovr : fox.user?.(wallet).then(u => u?.best_xi_ovr)])
  // Fewer than eleven cards to see stays unknown, as it was.
  if (cards.length < 11) return null
  // Each card at the stronger of its synced and its live stats: a rival syncs its unsynced training (one cheap
  // transaction) before the match it plays, so the live stats are what may face us (grand audit 2026-11-06, ATTACK-1).
  // Live stats that cannot be read leave the synced ones.
  const totals = cards.map(c => {
    const synced = c.speed_synced + c.accuracy_synced + c.defense_synced + c.power_synced + c.control_synced + c.vision_synced + c.stamina_synced
    const live = c.speed + c.accuracy + c.defense + c.power + c.control + c.vision + c.stamina
    return Number.isFinite(live) && live > synced ? live : synced
  })
  if (totals.some(t => !Number.isFinite(t))) return null
  const shown = totals.sort((a, b) => b - a).slice(0, 11).reduce((sum, t) => sum + t, 0)
  // The public number is of the live stats too (read on 40 teams on 2026-12-20): unsynced training is in it already.
  const full = typeof best === 'number' && Number.isFinite(best) ? Math.round(best * 11 * STATS.length) : 0
  return Math.max(shown, full)
}
