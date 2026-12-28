// Password-protected dashboard: agent list with status, balances and spend, per-agent
// settings, activity and controls, Add agent, kill switch. Plain node:http, bound to 127.0.0.1
// behind nginx on a server (TLS).

import { marketPrices } from '../snapshot/market.ts'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Service } from '../service.ts'
import { ChatBusyError } from '../strategist/proposals.ts'
import { BoundedQueue, COOKIE_NAME, LoginThrottle, SESSION_TTL_S, Sessions, clientKey, safeEqual, verifyPassword, verifyPasswordAsync, type Credentials } from './auth.ts'
import { LEVEL_SETTINGS, STRATEGY_PRESETS, checkTiming, validateSettingsPatch, type AgentSettings, LEVEL_AI } from '../store/settings.ts'
import { budgetView } from '../executor/budget.ts'
import { EFFORTS, MODELS, agentChoice, currentModel, isKnownModel, modelToSave, ownAi, priceRange, runEffort, type Effort } from '../strategist/strategist.ts'
import { SAME, entryOf, hasOwnShadowList, repeatRuns, rests, shadowModelsSet } from '../strategist/shadow.ts'
import { isKeyName, type KeyValues } from '../store/secrets.ts'
import { formatAtomic } from '../util/encoding.ts'
import { fundsUsd, lowOnFunds, playableUsd } from '../snapshot/funds.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import { agentName, pemName } from '../names.ts'
import type { ImportInput } from '../wallet/imported.ts'
import { UpdateError } from '../update/release.ts'
import { heldActions } from '../executor/hold.ts'

const PAGES = {
  login: readFileSync(join(import.meta.dirname, 'login.html'), 'utf8'),
  dashboard: readFileSync(join(import.meta.dirname, 'dashboard.html'), 'utf8'),
}

const SECURITY_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
}

/**
 * An HTML page with its own script allowed by a fresh nonce: an injected <script> (without the nonce)
 * cannot run even if some text ever slipped into the page unescaped.
 */
function sendPage(res: ServerResponse, status: number, html: string, extra: Record<string, string> = {}): void {
  const nonce = randomBytes(16).toString('base64')
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`
  send(res, status, html.replaceAll('<script>', `<script nonce="${nonce}">`), 'text/html; charset=utf-8', { 'content-security-policy': csp, ...extra })
}

class HttpFail extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i <= 0) continue
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
    } catch {
      // A malformed escape (a lone %): the cookie is dropped, not an error before any authentication.
    }
  }
  return out
}

/**
 * The one line of nginx's configuration that proves a request came through it (SEC-44): a header with a random value.
 * deploy/bootstrap.sh writes it, nginx includes it and the agent reads the value from it, so the two cannot differ.
 */
const proxyFile = (): string => process.env.WEB_UI_PROXY_FILE?.trim() || '/etc/foxleague-agent/nginx-proxy.conf'

/**
 * The value in that file or why there is none (R134C-1): the file is missing, the agent's user cannot read it or it
 * holds no value long enough. Each fails closed alike; only the owner's message tells them apart.
 */
function proxyProof(file: string): { proof: string } | { why: string; unreadable?: true } {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { why: `${file} does not exist` }
    return { why: `${file} cannot be read by the user this agent runs as (${code ?? 'read error'})`, unreadable: true }
  }
  const proof = /^\s*proxy_set_header\s+X-Foxagent-Proxy\s+"?([\w-]{32,})"?\s*;/im.exec(text)?.[1]
  return proof ? { proof } : { why: `${file} holds no proof that a request came through nginx` }
}

/** The host an Origin header names; null for "null" or something unreadable; undefined without the header. */
function originHost(req: IncomingMessage): string | null | undefined {
  const origin = req.headers.origin
  if (!origin) return undefined
  try {
    return new URL(origin).host || null
  } catch {
    return null
  }
}

/**
 * The same-origin rule of every POST the dashboard's script sends: an Origin header whose host is not the request's
 * Host is another website (or "null": a sandboxed frame, garbage). A request without the header is not judged here.
 * Behind nginx the Host is the public name (`proxy_set_header Host $host`), the one the browser's Origin carries.
 */
function crossOrigin(req: IncomingMessage): boolean {
  const host = originHost(req)
  return host !== undefined && host !== req.headers.host
}

/** The sign-in page's mark: a SameSite=Strict cookie, which a browser sends only with requests from the dashboard's own site. */
const LOGIN_MARK = 'foxagent_login'

/** The mark of a browser that signed in before (Sessions.markBrowser): sent to the sign-in page only. */
const BROWSER_MARK = 'foxagent_browser'

/**
 * Whether a POST /login comes from another website (ATTACK-2). The sign-in is a plain form, and the dashboard's pages
 * ask for no referrer, so a browser sends the dashboard's own form with `Origin: null` (measured with Chrome): the
 * Origin alone cannot tell it from another site's form that hides its origin. In this order:
 * 1. Sec-Fetch-Site, where the browser sends it (every current browser, over https or to this machine itself): only
 *    `same-origin` (the page's own form) and `none` (the person's own action) are the dashboard. A page cannot set it.
 * 2. No Origin header at all: a script or an old browser, judged by its password as before.
 * 3. An Origin that names a host: it must be the request's Host.
 * 4. `Origin: null` without Sec-Fetch-Site (plain http to a name on the local network): the sign-in page's mark.
 */
function foreignLogin(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string' && site.trim()) return !['same-origin', 'none'].includes(site.trim().toLowerCase())
  const host = originHost(req)
  if (host === undefined) return false
  if (host === null) return cookies(req)[LOGIN_MARK] !== '1'
  return host !== req.headers.host
}

/**
 * Whether a request names a Host this dashboard is served at (ATK-2). A page the owner visits can point its own name at
 * this machine (DNS rebinding): for the browser it is then the dashboard's own origin, so the Origin rules above let
 * its posts through and its wrong passwords lock the owner out. A browser always sends the name it was given, which
 * such a page cannot choose to be one of these: this machine's own names (localhost), an address written as numbers
 * (no name to rebind), the address the dashboard listens on (WEB_UI_HOST) and the names in WEB_UI_HOSTNAMES. Behind
 * nginx (WEB_UI_TRUST_PROXY=1) nginx's server_name is the filter and passes the public name on. A request without a
 * Host (an HTTP/1.0 client) is no browser and is judged as before.
 */
export function servedHost(req: IncomingMessage, bind: string): boolean {
  if (process.env.WEB_UI_TRUST_PROXY === '1') return true
  const raw = req.headers.host
  if (raw === undefined) return true
  let name: string
  try {
    name = new URL(`http://${raw}`).hostname.toLowerCase()
  } catch {
    return false
  }
  if (name === 'localhost' || name.endsWith('.localhost')) return true
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(name) || /^\[[0-9a-f:.]+\]$/.test(name)) return true
  const named = [bind, ...(process.env.WEB_UI_HOSTNAMES ?? '').split(',')].map(n => n.trim().toLowerCase()).filter(Boolean)
  return named.includes(name)
}

async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<string> {
  let size = 0
  const chunks: Buffer[] = []
  try {
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > limit) throw new HttpFail(413, 'request body too large')
      chunks.push(chunk as Buffer)
    }
  } catch (err) {
    if (err instanceof HttpFail) throw err
    // A body cut short (the client closed the connection) is the client's: a fixed 400, no stack in the log (ATK-1).
    throw new HttpFail(400, 'request cut short')
  }
  return Buffer.concat(chunks).toString('utf8')
}

function send(res: ServerResponse, status: number, body: string, type: string, extra: Record<string, string | string[]> = {}): void {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': type, ...extra })
  res.end(body)
}

const json = (res: ServerResponse, status: number, data: unknown) =>
  send(res, status, JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), 'application/json; charset=utf-8')

/** The last reading shows an untouched wallet: no transaction, no EGLD, WEGLD, FOXSY or cards, no team. */
export function looksUnused(s: AgentSnapshot | undefined): boolean {
  const c = s?.chain
  return Boolean(c && c.nonce === 0 && c.egld === 0n && c.wegld === 0n && c.foxsy === 0n && c.nftCount === 0 && !s!.registration.registered && !s!.registration.profileUnreadable)
}

function snapshotSummary(s: AgentSnapshot | undefined) {
  if (!s) return null
  const p = s.profile
  return {
    takenAt: s.takenAt,
    egld: s.chain ? formatAtomic(s.chain.egld, 4) : null,
    foxsy: s.chain ? formatAtomic(s.chain.foxsy, 2) : null,
    // Always shown, 0.0000 included, so an empty WEGLD balance reads as empty and not as missing.
    wegld: s.chain ? formatAtomic(s.chain.wegld, 4) : null,
    cards: s.chain?.nftCount ?? null,
    prices: s.prices,
    registration: s.registration,
    team: p ? { name: p.team_name, userId: p.id, elo: p.elo_rating, league: p.league, won: p.matches_won, drawn: p.matches_drawn, lost: p.matches_lost, tournamentWins: p.tournament_wins } : null,
    formation: s.team?.formation ?? null,
    matchesToday: s.auth?.allowance ? `${s.auth.allowance.today_count}/${s.auth.allowance.daily_limit}` : null,
    training: s.auth?.shop?.training ?? null,
    upcoming: s.auth?.upcoming?.matches.filter(m => m.phase !== 'finished').length ?? 0,
    // The agent's own tournaments and 1v1s still running, for the Leave buttons.
    mine: (s.auth?.myTournaments?.active ?? []).map(t => ({
      id: t.id,
      title: t.title,
      kind: t.max_teams === 2 ? '1v1' : `${t.format} ${t.participant_count ?? '?'}/${t.max_teams}`,
      tier: t.tier,
      fee: t.entry_fee_foxsy,
      status: t.status,
      deadline: t.deadline,
      startsAt: t.starts_at,
      created: t.creator_user_id === p?.id,
      leavable: t.status === 'open' && new Date(t.deadline).getTime() > Date.now(),
    })),
    openTournaments: s.market.openStandard.length,
    openChallenges: s.market.openChallenges.length,
    gameDay: s.gameDay,
    warnings: s.warnings,
  }
}

/** Settings that let an agent spend more: raising one needs the password, lowering one never does. */
const LIMITS = ['dailyCapUsd', 'monthlyBudgetUsd', 'setupBudgetUsd', 'maxEntryFeeFoxsy', 'maxShopPaymentFoxsy', 'maxSwapFoxsy', 'maxBidFoxsy', 'maxBidCommonFoxsy', 'maxBidUncommonFoxsy', 'maxBidRareFoxsy', 'maxBidEpicFoxsy', 'maxBidLegendaryFoxsy', 'paidTrainingPerDay', 'boostersPerWeek', 'packsPerWeek', 'medicineDaysPerWeek', 'stadiumFoxsyPerWeek'] as const

/** Hours in an active window [from, to), which may cross midnight; [0, 24] is all day. */
export function windowHours([from, to]: [number, number]): number {
  return (to - from + 24) % 24 || 24
}

export function raisesLimit(current: AgentSettings, patch: Partial<AgentSettings>): boolean {
  if (LIMITS.some(k => patch[k] !== undefined && Number(patch[k]) > Number(current[k]))) return true
  if (patch.egldGasReserve !== undefined && Number(patch.egldGasReserve) < Number(current.egldGasReserve)) return true
  // Gold back on (entries above the Silver ceiling), more cycles a day (AI spend): the password too.
  if (patch.entryFeesGold !== undefined && patch.entryFeesGold.length > 0 && current.entryFeesGold.length === 0) return true
  if (patch.tickMinutes !== undefined && patch.tickMinutes < current.tickMinutes) return true
  return patch.activeHoursUtc !== undefined && windowHours(patch.activeHoursUtc) > windowHours(current.activeHoursUtc)
}

/**
 * A dearer model or a higher effort: the AI spend has no cap of its own, so like a shorter tick it needs the password.
 * Another model is dearer when any of its list prices (input, output, cache read) can be higher: the highest of each
 * over its rate cards against the lowest of the current model's (Haiku 5.5 has two cards, and two models do not count
 * one prompt as the same number of tokens, so no card is assumed to stay in force). The same model keeps its prices:
 * only the effort decides. A current model that left the list counts as its successor, the one that really runs; one
 * without a known price counts as dearer. DeepSeek's peak and off-peak prices are two cards like Haiku's. Efforts are
 * compared as each model runs them (runEffort): medium on DeepSeek is its high.
 */
export function raisesAiSpend(current: { model: string; effort: string }, next: { model: string; effort: Effort }): boolean {
  const running = currentModel(current.model)
  if (running !== next.model) {
    const was = priceRange(running)
    const will = priceRange(next.model)
    if (!was || !will || will.dearest.some((p, i) => p > was.cheapest[i]!)) return true
  }
  return EFFORTS.indexOf(runEffort(next.model, next.effort)) > (EFFORTS as readonly string[]).indexOf(runEffort(running, current.effort as Effort))
}

const REVOKED_SESSIONS_KEY = 'revoked_sessions'
/** Part of the key of the sessions once the port was in another program's hands: a new value ends every session (SEC-43). */
const SESSION_EPOCH_KEY = 'session_epoch'
/** The process that served the dashboard last, so the next one knows it when it still holds the port (SEC-43). */
const DASHBOARD_PID_KEY = 'dashboard_pid'
/** A dashboard port that could not be opened is tried again this often, until it is free. */
export const LISTEN_RETRY_MS = 60_000
/** The agent's previous process is gone 1.5 seconds after its stop (service.ts): who holds the port longer is another program. */
export const PREVIOUS_EXIT_MS = 5_000

/** A model and effort an agent plays with; for the all-agents pair, also what an agent with a model of its own inherits (R82A-1). */
type AiPair = { model: string; effort: string; ownModelEffort?: string }

/**
 * Whether a switch of the playing model or effort starts shadow plans (agent review of PR #63, R63A-1). A shadow entry
 * that is set rests while it plays: one written with its effort (`claude-opus-5-6:low`) while that model plays at that
 * effort, one without while its model plays at any effort (`rests` in src/strategist/shadow.ts). Under anything else
 * every plan also pays for a shadow plan by it. So a switch that starts one raises the AI spend however cheap the new
 * model or effort is, and needs the password like a dearer model. `shadows`: the entries that are set for the agent
 * (shadowModelsSet), none when shadow plans are off. With several set, the one that rests wakes with any switch away
 * from its pair, also with a switch to another entry of the list: that one goes to rest, and what the two cost is not
 * weighed here. Entries that run before and after and a switch that only sends one to rest start nothing. Given as
 * models alone (no effort known), only the entries without an effort can rest. `same` (a repeat of the pair that
 * plays) runs under every pair of the list and moves with it, so between two such pairs it never wakes: a dearer pair
 * asks by raisesAiSpend. Under a pair it cannot run at (a model the list does not have, which AGENT_MODEL may name,
 * like claude-opus-4-8 with its own price) it rests, so a switch from there to a pair of the list starts it, also when
 * the new model is not dearer (agent review of PR #67, R67A-1). `repeatRuns` is the test shadowChoices makes.
 */
export function wakesShadow(shadows: readonly string[], current: string | AiPair, next: string | AiPair): boolean {
  const at = (p: string | AiPair) => (typeof p === 'string' ? { model: currentModel(p), effort: null } : { model: currentModel(p.model), effort: p.effort })
  const before = at(current)
  const after = at(next)
  return shadows.some(entry => (entry === SAME ? !repeatRuns(before) && repeatRuns(after) : rests(entry, before) && !rests(entry, after)))
}

/**
 * The password rule for one agent's own model and effort (the owner, 2026-11-13): from the pair it plays now to the
 * pair it would play (each its own where it has one, else the all-agents one, so a move back to "same as all agents"
 * counts by the pair it lands on), a dearer model or a higher effort (raisesAiSpend) or a switch that starts one of its
 * shadow plans (`shadows`: its own list, else the all-agents one).
 */
export function agentAiNeedsPassword(current: AiPair, next: AiPair, shadows: readonly string[]): boolean {
  if (current.model === next.model && current.effort === next.effort) return false
  return raisesAiSpend(current, next as { model: string; effort: Effort }) || wakesShadow(shadows, current, next)
}

/**
 * The password rule for the all-agents model and effort: a dearer pair asks as before (it is also the pair of the
 * manager chat and of /ask). A switch that starts shadow plans asks too, judged per agent by what the switch really
 * changes for it: an agent with its own model and its own effort is not moved by it, so its shadow plans start or rest
 * as before; one with only its own effort follows the model, and so on. A switch that raises one agent's pair asks too
 * (R82A-1): an agent with a model of its own and no effort of its own plays `all.ownModelEffort` (medium while no
 * effort is picked for all agents) and, once a pair is applied, the effort applied. `next` carries no ownModelEffort:
 * applying it saves its effort for all agents. Elsewhere such a raise is a raise of the all-agents pair too.
 */
export function allAgentsAiNeedsPassword(all: AiPair, next: AiPair, agents: readonly { settings: { aiModel?: unknown; aiEffort?: unknown }; shadows: readonly string[] }[]): boolean {
  if (raisesAiSpend(all, next as { model: string; effort: Effort })) return true
  const after = { model: next.model, effort: next.effort }
  return agents.some(a => {
    const was = agentChoice(a.settings, all)
    const will = agentChoice(a.settings, after)
    return raisesAiSpend(was, will) || wakesShadow(a.shadows, was, will)
  })
}

export function startWeb(service: Service, creds: Credentials, port: number, host = '127.0.0.1', o: { retryMs?: number; previousExitMs?: number; ipv6Loopback?: string } = {}): Server {
  // The marks of logged-out sessions live in the store, so a restart (an update restarts the service) does not
  // bring a logged-out cookie back (ATTACK-6). Without an epoch the key is the one of the versions before SEC-43, so
  // an update signs nobody out.
  const openSessions = (epoch: string | undefined): Sessions => new Sessions(creds.secretKey, epoch ? `${creds.passwordHash}:${epoch}` : creds.passwordHash, {
    load: () => service.store.getKv(REVOKED_SESSIONS_KEY),
    save: value => service.store.setKv(REVOKED_SESSIONS_KEY, value),
  })
  let sessions = openSessions(service.store.getKv(SESSION_EPOCH_KEY))
  const throttle = new LoginThrottle()
  const loginWork = new BoundedQueue()
  const proofFile = proxyFile()
  const read = process.env.WEB_UI_TRUST_PROXY === '1' ? proxyProof(proofFile) : null
  const proof = read && 'proof' in read ? read.proof : null
  let proofTold = false
  /** Once for each start, and never with the proof in it. */
  const tellProof = (what: string, unreadable = false): void => {
    if (proofTold) return
    proofTold = true
    // To the log and to the owner's Telegram: the log alone reaches no owner (review of SEC-44). bootstrap.sh makes a file
    // only its service user reads: an install it did not set up (install.sh runs the agent as the owner's own user) needs
    // a file of its own (R134C-1).
    service.notify(
      `web UI: ${what} every visitor counts as one address. A stranger's wrong passwords then hold back every browser but one that signed in here: a browser that signed in here keeps a count of its own for up to a year, until the password changes or the agent ends every session. ` +
        (unreadable
          ? `deploy/bootstrap.sh makes ${proofFile} for the system user it adds, which an install it did not set up does not run as. `
          : `To set the proof up: on a server deploy/bootstrap.sh set up, run it again as root if ${proofFile} is missing or empty. `) +
        `An install it did not set up (install.sh runs the agent as your own user) needs a file of its own instead: one line proxy_set_header X-Foxagent-Proxy "<a random value of 32 letters or digits or more>"; ` +
        `owned by the user the agent runs as with mode 600 (nginx reads it as root), its path as WEB_UI_PROXY_FILE in the agent's .env. ` +
        `Then include the file in each location of your nginx file that has proxy_pass ("include ${proofFile};" for this one), reload nginx and restart this service (docs/SERVER.md, Dashboard behind nginx).`,
    )
  }
  if (read && 'why' in read) tellProof(`WEB_UI_TRUST_PROXY=1, but ${read.why}, so X-Real-IP is not believed:`, 'unreadable' in read)
  /**
   * The peer's address. X-Real-IP is honoured only behind our own proxy: WEB_UI_TRUST_PROXY=1, the request coming from
   * this machine and the proof only nginx can send with it (nginx on a server sets the address from $remote_addr).
   * Anyone else writes the header as they like, another process of this machine included, so a forged one cannot dodge
   * the per-address login lockout. Such a process also picks the address it connects from (all of 127.0.0.0/8 and the
   * machine's own ones reach a loopback port), so behind the proxy everything local without the proof is one client (SEC-44).
   */
  const clientIp = (req: IncomingMessage): string => {
    const socket = req.socket.remoteAddress || '?'
    const local = [socket, req.socket.localAddress ?? ''].some(a => a === '::1' || /^(?:::ffff:)?127\./.test(a))
    if (process.env.WEB_UI_TRUST_PROXY !== '1' || !local) return socket
    const real = req.headers['x-real-ip']
    if (typeof real !== 'string' || !real.trim()) return '127.0.0.1'
    const sent = req.headers['x-foxagent-proxy']
    if (proof && typeof sent === 'string' && safeEqual(sent, proof)) return real.trim()
    tellProof("a request with X-Real-IP came without nginx's proof and counts as this machine's own address. Another program of this machine wrote it or your nginx does not send the proof yet. In the second case")
    return '127.0.0.1'
  }
  const secureCookie = process.env.WEB_UI_INSECURE_COOKIE !== '1'
  const cookieFlags = `HttpOnly; SameSite=Lax; Path=/${secureCookie ? '; Secure' : ''}`
  /**
   * The password again for a sensitive change, under a lockout like the login's (throws 429 or 403). It counts for the
   * session, never for the address: a stranger who names the owner's address cannot block it, and a stolen session
   * gets no more tries by naming others (SEC-44).
   */
  const recheckPassword = (req: IncomingMessage, password: unknown): void => {
    const client = `session:${sessions.csrfFor(cookies(req)[COOKIE_NAME] ?? '')}`
    const gate = throttle.check(client, undefined, { global: false })
    if (!gate.ok) throw new HttpFail(429, `too many attempts; try again in ${gate.waitS} s`)
    if (!verifyPassword(String(password ?? ''), creds.passwordHash)) {
      throttle.recordFailure(client)
      throw new HttpFail(403, 'wrong password')
    }
    throttle.recordSuccess(client)
  }

  /**
   * The AI an agent plays with, for the page: the pair (its own where it has one, else the all-agents one), its own
   * values in use (the effort as its model runs it), why an own value is not used, the shadow entries set for it (its
   * own list or the all-agents one) and, while the provider of its model has no key here, why it does not plan (`off`).
   */
  const aiView = (b: { index: number; settings: AgentSettings }) => {
    const ai = service.aiOf(b)
    const own = ownAi(b.settings)
    const off = service.strategistGap(ai.model)
    return { model: ai.model, effort: ai.effort, ...(off ? { off } : {}), own: { ...own, effort: own.effort && runEffort(ai.model, own.effort) }, ignored: ai.ignored, shadows: shadowModelsSet(service.store, b.index), ownShadows: hasOwnShadowList(service.store, b.index) }
  }

  // `seen`: the conversation revision the page already holds; the conversation is sent only when it changed.
  const state = (seen?: string | null) => {
    const cfg = service.cfg
    const agents = service.store.agents()
    const now = new Date()
    const nextIndex = service.nextIndex()
    return {
      instance: {
        killSwitch: service.store.killSwitch,
        liveMode: service.store.liveMode,
        liveEnabled: service.executor.liveEnabled,
        model: service.strategist ? service.strategist.model : null,
        effort: service.strategist ? service.strategist.effort : null,
        // The all-agents pair an agent's "Same as all agents" lands on, also while the strategist is off (model and
        // effort above are null then, which the page reads as off): the page resolves an agent's AI against it.
        aiAll: service.allAi(),
        // Why there is none while model and effort above are null ("no DEEPSEEK_API_KEY").
        off: service.strategistOff(),
        // Each with the lowest and the highest of its prices over its rate cards: the page asks for the password by the same rule as raisesAiSpend.
        // `runsAt`: the efforts it runs as another one. `off`: why it cannot be asked now; `needsKey`: the sentence that
        // refuses it while its provider has no key (none on an install without any AI key, for a Claude model).
        models: Object.entries(MODELS).map(([id, m]) => {
          const off = service.strategistGap(id)
          const needsKey = service.modelRefusal(id)
          return { id, label: m.label, price: m.price, ...(m.long ? { long: m.long } : {}), ...(m.peak ? { peak: m.peak } : {}), ...(m.runsAt ? { runsAt: m.runsAt } : {}), ...(off ? { off } : {}), ...(needsKey ? { needsKey } : {}), ...priceRange(id)! }
        }),
        efforts: EFFORTS,
        // The models of the all-agents shadow list, each once, none when it is off: what a page of the version before
        // reads. The page of this version reads each agent's own entries (`ai.shadows` below). `same` names no model. A
        // repeat starts only on a switch from a model the list does not have, and such a page asks for the password then
        // in any case (it does not find that model in `models`).
        shadowModels: [...new Set(shadowModelsSet(service.store).filter(entry => entry !== SAME).map(entry => entryOf(entry).model))],
        // The all-agents shadow entries with their efforts, for the page of this version: the list an agent added
        // later follows (the all-agents switch weighs it, agent review of PR #65).
        shadowEntries: shadowModelsSet(service.store),
        // How many agents play an own model or effort (the Strategist box says so).
        ownAi: agents.filter(b => {
          const own = ownAi(b.settings)
          return own.model !== null || own.effort !== null
        }).length,
        telegram: Boolean(service.telegram),
        // The running version, a newer signed release if there is one and how the last update went.
        update: service.updater.view(),
        // The day's check of FoxLeague's manual: the notice when its live manual moved ahead of the agents' copy.
        manual: service.manualWatch.view(),
        // The owner's choice when FoxLeague changes its rules (P-W7): tell only, or also pause the actions of a changed
        // page; and the actions it holds now (our own names, none while the copy is current).
        manualHold: { on: service.manualWatch.holdOn(), held: heldActions(service.manualWatch.held()) },
        // The welcome guide's checklist: which keys are set (never their values) and whether it was hidden.
        setup: {
          ai: service.strategistOff() === null,
          telegramToken: Boolean(cfg.telegramToken),
          telegramChat: Boolean(cfg.telegramChatId),
          binance: Boolean(process.env.BINANCE_API_KEY?.trim() && process.env.BINANCE_API_SECRET?.trim()),
          welcomeHidden: service.store.getKv('welcome_hidden') === '1',
        },
        modelUsdTotal: Number(service.store.getKv('model_usd_total') ?? 0),
        ...(() => {
          const days = service.modelUsdByDay()
          const today = new Date().toISOString().slice(0, 10)
          const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
          return { modelUsdToday: days[today] ?? 0, modelUsdYesterday: days[yesterday] ?? 0 }
        })(),
        maxAgents: cfg.maxAgents,
        next: agents.length < cfg.maxAgents ? { index: nextIndex, address: service.wallet(nextIndex).address } : null,
        presets: STRATEGY_PRESETS,
        // Today's market price per rarity from the kept sales, shown next to the limits per rarity.
        marketPrices: marketPrices(service.store.salesSince(new Date(Date.now() - 90 * 86_400_000).toISOString()), new Date()),
        levels: LEVEL_SETTINGS,
        levelAi: LEVEL_AI,
        user: creds.username,
      },
      chatRev: service.chatRevision(),
      chat: seen && seen === service.chatRevision() ? null : service.chatLines(),
      agents: agents.map(b => {
        const dry = b.dryRun || !service.executor.liveEnabled
        const snap = service.snapshots.get(b.index)
        return {
          index: b.index,
          address: b.address,
          source: b.source,
          effectiveDryRun: dry,
          paused: b.paused,
          busy: service.isBusy(b.index),
          createdAt: b.createdAt,
          settings: b.settings,
          ai: aiView(b),
          budget: budgetView(service.store, b.index, b.settings, dry, now, snap?.gameDay.resetHourUtc ?? 14),
          snapshot: snapshotSummary(snap),
          funds: { usd: fundsUsd(snap), playable: playableUsd(snap, b.settings.egldGasReserve), low: lowOnFunds(playableUsd(snap, b.settings.egldGasReserve), b.settings.topUpWarningUsd) },
          lastPlan: service.store.getKv(`last_plan_${b.index}`) ?? null,
          // Delete is offered only for a wallet that looks untouched; pressing it checks again from the chain.
          deletable: b.source !== 'imported' && b.index >= service.agentCount() && looksUnused(snap) && !service.store.everUsed(b.index),
        }
      }),
      // Parked with Retire: what the Retired list shows to restore them.
      retired: service.store.retiredAgents().map(b => ({
        index: b.index, address: b.address, source: b.source, ...b.retired!,
        // For the Spent today total: a retired agent may have spent earlier this game day.
        spentTodayUsd: budgetView(service.store, b.index, b.settings, b.dryRun || !service.executor.liveEnabled, now).spentTodayUsd,
        // Restore and Resume bring it back one click each, playing this AI: the page weighs it in the all-agents switch.
        ai: aiView(b),
      })),
    }
  }

  const agentIndex = (raw: string | undefined): number => {
    const n = Number(raw)
    if (!Number.isInteger(n) || !service.store.agent(n)) throw new HttpFail(404, `no agent at index ${raw}`)
    if (service.store.agent(n)!.retired) throw new HttpFail(409, `${agentName(n)} is retired: restore it first`)
    return n
  }

  // Every showing of the sign-in page renews its mark (see foreignLogin); it holds nothing and opens nothing.
  const loginOnly = (days: number) => `Max-Age=${days * 86_400}; HttpOnly; SameSite=Strict; Path=/login${secureCookie ? '; Secure' : ''}`
  const loginMark = `${LOGIN_MARK}=1; ${loginOnly(30)}`
  const loginPage = (res: ServerResponse, status: number, error: string) => sendPage(res, status, PAGES.login.replace('{{ERROR}}', escapeHtml(error)), { 'set-cookie': loginMark })

  const server = createServer(async (req, res) => {
    try {
      let url: URL
      try {
        url = new URL(req.url ?? '/', 'http://localhost')
      } catch {
        // A request line that is no address ("GET // HTTP/1.1"): the client's error, answered without a log line (ATK-3).
        throw new HttpFail(400, 'bad request')
      }
      const path = url.pathname
      // nginx limits the sign-in page by its path and passes the target on as it was written. One that nginx takes for
      // another page and this parser for /login ("//x/login", "/x/..\login") would pass that limit, so the sign-in
      // answers to its own spelling only (SEC-42).
      if (path === '/login' && (req.url ?? '').split('?', 1)[0] !== '/login') throw new HttpFail(400, 'bad request')
      const method = req.method ?? 'GET'
      const session = cookies(req)[COOKIE_NAME]
      const user = sessions.verify(session)

      if (path === '/healthz') return send(res, 200, 'ok', 'text/plain')
      // Before anything is read or counted: a page that pointed its own name at this machine is not the dashboard (ATK-2).
      if (!servedHost(req, host)) return send(res, 421, `This dashboard is not served at that address. Open it at http://localhost:${req.socket.localPort ?? port} or add the name to WEB_UI_HOSTNAMES.`, 'text/plain; charset=utf-8')

      if (path === '/login' && method === 'GET') return user ? send(res, 303, '', 'text/plain', { location: '/' }) : loginPage(res, 200, '')
      if (path === '/login' && method === 'POST') {
        // Before the throttle is read or anything is counted: a form posted from another website in the owner's
        // browser must not count wrong passwords against the owner's own address (ATTACK-2).
        if (foreignLogin(req)) return loginPage(res, 403, 'That sign-in did not come from this page. Try again here.')
        const ip = clientIp(req)
        // A browser that signed in before answers for itself, not for its address (SEC-44).
        const browser = sessions.browserOf(cookies(req)[BROWSER_MARK])
        const client = browser ?? clientKey(ip)
        const lock = () => throttle.check(client, undefined, { global: !browser })
        const gate = lock()
        if (!gate.ok) return loginPage(res, 429, `Too many attempts. Try again in ${gate.waitS} s.`)
        const form = new URLSearchParams(await readBody(req, 4096))
        const username = form.get('username') ?? ''
        const password = form.get('password') ?? ''
        // Both checks always run, so the timing does not reveal which one failed.
        // Off the event loop and one at a time: a flood of attempts must not stall the executor or the kill switch.
        // The lock is read again when this attempt's turn comes, and the attempt is counted before the next one's turn:
        // requests opened while the address was still clean cannot get past the lock together (SEC-40).
        const turn = await loginWork.run(async () => {
          const now = lock()
          if (!now.ok) return { ...now, signedIn: false }
          const passOk = await verifyPasswordAsync(password, creds.passwordHash)
          const userOk = username.length === creds.username.length && username === creds.username
          const signedIn = passOk && userOk
          if (!signedIn) throttle.recordFailure(client)
          else for (const c of new Set([client, clientKey(ip)])) throttle.recordSuccess(c)
          return { ...now, signedIn }
        }, client, browser !== null)
        if (turn === null) return loginPage(res, 429, 'Busy: too many sign-in attempts at once. Try again in a few seconds.')
        if (!turn.ok) return loginPage(res, 429, `Too many attempts. Try again in ${turn.waitS} s.`)
        if (!turn.signedIn) return loginPage(res, 401, 'Wrong username or password.')
        return send(res, 303, '', 'text/plain', { location: '/', 'set-cookie': [`${COOKIE_NAME}=${sessions.issue(username)}; Max-Age=${SESSION_TTL_S}; ${cookieFlags}`, `${BROWSER_MARK}=${sessions.markBrowser()}; ${loginOnly(365)}`] })
      }

      if (!user) {
        if (path.startsWith('/api/')) return json(res, 401, { error: 'not signed in' })
        return send(res, 303, '', 'text/plain', { location: '/login' })
      }

      if (method === 'GET' && path === '/') {
        return sendPage(res, 200, PAGES.dashboard.replace('{{CSRF}}', sessions.csrfFor(session!)).replace('{{USER}}', escapeHtml(user)))
      }

      // Every state-changing request: same-origin and the session's CSRF token.
      if (method === 'POST') {
        if (crossOrigin(req)) throw new HttpFail(403, 'cross-origin request refused')
        const sent = req.headers['x-csrf-token']
        if (!sessions.checkCsrf(session, typeof sent === 'string' ? sent : undefined)) throw new HttpFail(403, 'missing or wrong CSRF token')
      }

      if (method === 'POST' && path === '/logout') {
        sessions.revoke(session)
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'application/json', 'set-cookie': `${COOKIE_NAME}=; Max-Age=0; ${cookieFlags}` })
        return res.end('{"ok":true}')
      }
      if (method === 'GET' && path === '/api/state') return json(res, 200, state(url.searchParams.get('chat')))

      const m = /^\/api\/agents\/(\d+)\/([a-z]+)$/.exec(path)
      // Restore is the one route for a retired agent.
      if (m && method === 'POST' && m[2] === 'restore') {
        try {
          return json(res, 200, { ok: true, message: service.restoreAgent(Number(m[1]), user) })
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
      }
      if (m) {
        const index = agentIndex(m[1])
        const action = m[2]
        if (method === 'GET' && action === 'activity') {
          // SQLite takes only a whole number for LIMIT: anything else (abc, 2.5, empty) would be a 500.
          const asked = Number(url.searchParams.get('limit') || 100)
          const limit = Math.min(300, Math.max(1, Number.isFinite(asked) ? Math.floor(asked) : 100))
          return json(res, 200, service.store.activity(index, limit))
        }
        if (method === 'POST') {
          const body = await readBody(req)
          const data = body ? (JSON.parse(body) as Record<string, unknown>) : {}
          switch (action) {
            case 'pause':
            case 'resume':
              service.store.setPaused(index, action === 'pause')
              service.store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `${action}d from the web UI by ${user}` })
              return json(res, 200, { ok: true })
            case 'advise': {
              const message = String(data.message ?? '').trim()
              if (!message) throw new HttpFail(400, 'write something first')
              if (message.length > 4000) throw new HttpFail(400, 'at most 4000 characters')
              try {
                return json(res, 200, { ...(await service.discuss(message, `web UI, ${user}`, [index])), chat: service.chatLines() })
              } catch (err) {
                // Another message is being answered: turned away, never said or paid for (CO-1). The page gives it back.
                if (err instanceof ChatBusyError) throw new HttpFail(409, err.message)
                throw new HttpFail(502, err instanceof Error ? err.message : String(err))
              }
            }
            case 'tick': {
              // Asked before answering: outside the active hours, paused or busy, nothing would start.
              const refusal = service.tickRefusal(index)
              if (refusal) throw new HttpFail(409, refusal)
              void service.tick(index)
              return json(res, 200, { ok: true, message: `${agentName(index)}: plan started` })
            }
            case 'refresh':
              await service.refreshSnapshot(index)
              return json(res, 200, { ok: true })
            case 'leave': {
              const id = Number(data.tournament_id)
              if (!Number.isInteger(id) || id <= 0) throw new HttpFail(400, 'tournament_id must be a positive whole number')
              return json(res, 200, { ok: true, message: await service.leave(index, id, `web UI, ${user}`) })
            }
            case 'retire':
              try {
                return json(res, 200, { ok: true, message: await service.retireAgent(index, user) })
              } catch (err) {
                throw new HttpFail(400, err instanceof Error ? err.message : String(err))
              }
            case 'delete':
              if (data.confirm !== 'DELETE') throw new HttpFail(400, 'confirm the delete first')
              try {
                return json(res, 200, { ok: true, message: await service.deleteAgent(index, user) })
              } catch (err) {
                throw new HttpFail(400, err instanceof Error ? err.message : String(err))
              }
            case 'remove': {
              if (data.confirm !== 'REMOVE') throw new HttpFail(400, 'type REMOVE to confirm')
              recheckPassword(req, data.password)
              try {
                return json(res, 200, { ok: true, message: service.removeAgent(index, user) })
              } catch (err) {
                throw new HttpFail(400, err instanceof Error ? err.message : String(err))
              }
            }
            case 'settings': {
              const { password, ...fields } = data
              let patch
              try {
                patch = validateSettingsPatch(fields)
                checkTiming({ ...service.store.agent(index)!.settings, ...patch })
              } catch (err) {
                throw new HttpFail(400, err instanceof Error ? err.message : String(err))
              }
              // An own model is one of the list (the patch checks its shape only); empty is "the same as all agents".
              if (patch.aiModel && !isKnownModel(patch.aiModel)) throw new HttpFail(400, `unknown model ${patch.aiModel}`)
              const cur = service.store.agent(index)!.settings
              // Lowering a limit is one click; raising one (or shrinking the gas reserve) needs the password again. So does
              // an own model or effort that costs more or starts one of this agent's shadow plans, or a model with a key for
              // an agent that could not plan without one.
              let aiMore = false
              if (patch.aiModel !== undefined || patch.aiEffort !== undefined) {
                const was = service.aiOf({ settings: cur })
                const will = service.aiOf({ settings: { ...cur, ...patch } })
                // A model whose provider has no key here is refused before the password is asked for.
                const refusal = will.model !== was.model ? service.modelRefusal(will.model) : null
                if (refusal) throw new HttpFail(409, refusal)
                const starts = service.strategistGap(was.model) !== null && service.strategistGap(will.model) === null
                aiMore = starts || agentAiNeedsPassword(was, will, shadowModelsSet(service.store, index))
              }
              if (raisesLimit(cur, patch) || aiMore) recheckPassword(req, password)
              // The form posts the model it shows: a saved one that left the list stays as it was saved (R151A-1).
              if (patch.aiModel) patch.aiModel = modelToSave(cur.aiModel, patch.aiModel)
              const next = service.store.updateSettings(index, patch)
              service.settingsSaved(index)
              service.store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `settings changed from the web UI by ${user}: ${Object.keys(patch).join(', ')}` })
              return json(res, 200, { ok: true, settings: next })
            }
          }
        }
      }

      if (method === 'POST' && path === '/api/kill') {
        const body = JSON.parse((await readBody(req)) || '{}') as { on?: unknown; password?: unknown }
        if (body.on !== true) recheckPassword(req, body.password) // stopping is one click, releasing needs the password
        service.store.setKillSwitch(body.on === true)
        service.notify(`kill switch ${body.on === true ? 'ON' : 'off'} (web UI, ${user})`)
        return json(res, 200, { ok: true })
      }
      // The owner's pause of the actions whose rules FoxLeague changed (P-W7): pausing lowers spending, one click; ending
      // the pause lets those actions run again, so it needs the password, like releasing the kill switch.
      if (method === 'POST' && path === '/api/manual-hold') {
        const body = JSON.parse((await readBody(req, 4096)) || '{}') as { on?: unknown; password?: unknown }
        const on = body.on === true
        if (!on) recheckPassword(req, body.password)
        service.manualWatch.setHold(on)
        const text = on
          ? 'When FoxLeague changes its rules: the actions of a changed page are paused until the agents are synced'
          : 'When FoxLeague changes its rules: tell only, no action is paused'
        service.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: `${text} (web UI, ${user})` })
        service.notify(`${text} (web UI, ${user})`)
        return json(res, 200, { ok: true, message: text })
      }
      if (method === 'POST' && path === '/api/mode') {
        const body = JSON.parse((await readBody(req)) || '{}') as { live?: unknown; confirm?: unknown; password?: unknown }
        const live = body.live === true
        if (live && body.confirm !== 'GO LIVE') throw new HttpFail(400, 'going live requires typing GO LIVE')
        if (live) recheckPassword(req, body.password)
        try {
          return json(res, 200, { ok: true, message: service.setMode(live, `web UI, ${user}, ${clientIp(req)}`) })
        } catch (err) {
          throw new HttpFail(409, err instanceof Error ? err.message : String(err))
        }
      }
      // One click, no password: nothing here can be steered. Only a release signed by the maintainers and newer
      // than the running one is ever installed, whoever asks; the request needs the session and its CSRF token.
      if (method === 'POST' && (path === '/api/update' || path === '/api/update/check')) {
        try {
          if (path === '/api/update/check') return json(res, 200, { ok: true, update: await service.updater.check() })
          return json(res, 200, { ok: true, message: await service.updater.begin(`web UI, ${user}`) })
        } catch (err) {
          if (err instanceof UpdateError) throw new HttpFail(409, err.message)
          throw err
        }
      }
      if (path === '/api/chat/clear' && method === 'POST') return json(res, 200, { ok: true, message: service.clearChat(`web UI, ${user}`), chat: service.chatLines() })
      const pm = /^\/api\/proposals\/([0-9a-f]{8})\/(apply|cancel)$/.exec(path)
      if (method === 'POST' && pm) {
        if (pm[2] === 'cancel') return json(res, 200, { ok: true, message: service.cancelProposal(pm[1]!) })
        try {
          return json(res, 200, { ok: true, message: service.applyProposal(pm[1]!, `web UI, ${user}`) })
        } catch (err) {
          throw new HttpFail(409, err instanceof Error ? err.message : String(err))
        }
      }
      // Admin panel: one set of keys for the whole instance.
      if (path === '/api/admin/keys' && method === 'GET') return json(res, 200, { keys: service.keyStatus() })
      if (path === '/api/admin/keys' && method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}') as { values?: Record<string, unknown>; password?: unknown }
        // Changing a key needs the password again, like showing one: a stolen session alone cannot re-point Telegram.
        recheckPassword(req, body.password)
        const values: KeyValues = {}
        for (const [k, v] of Object.entries(body.values ?? {})) {
          if (!isKeyName(k)) throw new HttpFail(400, `unknown key ${k}`)
          if (typeof v !== 'string') throw new HttpFail(400, `${k} must be text`)
          if (v.trim()) values[k] = v.trim()
        }
        try {
          return json(res, 200, { ok: true, message: service.updateKeys(values, `web UI, ${user}, ${clientIp(req)}`) })
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
      }
      if (path === '/api/welcome' && method === 'POST') {
        const body = JSON.parse((await readBody(req, 1024)) || '{}') as { hidden?: unknown }
        service.store.setKv('welcome_hidden', body.hidden === true ? '1' : '0')
        return json(res, 200, { ok: true })
      }
      // Link my Telegram: the owner sends a one-time code to their Telegram bot, so nobody has to find a chat id.
      if (path === '/api/admin/telegram/link' && method === 'POST') {
        const body = JSON.parse((await readBody(req, 4096)) || '{}') as { password?: unknown }
        recheckPassword(req, body.password)
        try {
          return json(res, 200, { ok: true, ...(await service.startTelegramLink()) })
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
      }
      if (path === '/api/admin/telegram/confirm' && method === 'POST') {
        const body = JSON.parse((await readBody(req, 4096)) || '{}') as { password?: unknown }
        recheckPassword(req, body.password)
        try {
          return json(res, 200, { ok: true, message: await service.finishTelegramLink(`web UI, ${user}, ${clientIp(req)}`) })
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
      }
      if (path === '/api/admin/keys/reveal' && method === 'POST') {
        // Showing a key needs the password again, with the login's lockout, and is always announced.
        const ip = clientIp(req)
        const body = JSON.parse((await readBody(req, 4096)) || '{}') as { key?: unknown; password?: unknown }
        recheckPassword(req, body.password)
        const key = String(body.key ?? '')
        if (!isKeyName(key)) throw new HttpFail(400, `unknown key ${key}`)
        try {
          return json(res, 200, { value: service.revealKey(key, `${user}, ${ip}`) })
        } catch (err) {
          throw new HttpFail(404, err instanceof Error ? err.message : String(err))
        }
      }
      if (path === '/api/admin/keys/test' && method === 'POST') return json(res, 200, { results: await service.testKeys() })
      if (method === 'POST' && path === '/api/strategist') {
        const body = JSON.parse((await readBody(req)) || '{}') as { model?: unknown; effort?: unknown; password?: unknown }
        const model = String(body.model ?? '')
        const effort = String(body.effort ?? '') as Effort
        if (!isKnownModel(model)) throw new HttpFail(400, `unknown model ${model}`)
        if (!EFFORTS.includes(effort)) throw new HttpFail(400, `unknown effort ${effort}`)
        // A model whose provider has no key here is refused before the password is asked for.
        const refusal = service.modelRefusal(model)
        if (refusal) throw new HttpFail(409, refusal)
        // A cheaper model or less effort is one click; a dearer one needs the password again. So does a switch that
        // starts shadow plans for an agent that follows the all-agents pair: a cheaper model that wakes a resting one.
        // The retired agents count too: Restore and Resume bring one back with one click each. So does an agent added
        // later: + Add agent makes one that follows the all-agents pair and the all-agents shadow list, so it stands in
        // as one more agent with no settings of its own (agent review of PR #65).
        if (service.strategist) {
          const all = service.allAi()
          const agents: { settings: { aiModel: string; aiEffort: string }; shadows: string[] }[] = [...service.store.agents(), ...service.store.retiredAgents()].map(b => ({ settings: b.settings, shadows: shadowModelsSet(service.store, b.index) }))
          agents.push({ settings: { aiModel: '', aiEffort: '' }, shadows: shadowModelsSet(service.store) })
          if (allAgentsAiNeedsPassword(all, { model, effort }, agents)) recheckPassword(req, body.password)
        } else if (service.strategistGap(model) === null) recheckPassword(req, body.password) // it was off: this starts the plans
        try {
          return json(res, 200, { ok: true, message: service.setStrategist(model, effort, `web UI, ${user}`) })
        } catch (err) {
          throw new HttpFail(409, err instanceof Error ? err.message : String(err))
        }
      }
      if (method === 'POST' && path === '/api/agents') {
        let agent
        try {
          agent = service.addNextAgent()
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
        service.notify(`${agentName(agent.index)} added from the web UI by ${user}: ${agent.address}`)
        // PEM files never live on a server: the owner's computer writes them from the same recovery words.
        const pem = service.cfg.isServer
          ? `its PEM file stays off the server: run ./deploy/sync-pems.sh on your computer to get pem/${pemName(agent.index)}`
          : `its PEM file is pem/${pemName(agent.index)}`
        return json(res, 200, { ok: true, agent, message: `Agent ${agent.index + 1} added; ${pem}` })
      }
      // Import team, step 1: the key is read and the wallet checked; nothing is stored, the answer holds no secret.
      if (method === 'POST' && path === '/api/agents/import/check') {
        const data = JSON.parse((await readBody(req, 16 * 1024)) || '{}') as Record<string, unknown>
        try {
          return json(res, 200, await service.previewImport(data as unknown as ImportInput))
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
      }
      // Find my team: the first 20 accounts of the words, each with its team; nothing is stored, no secret answered.
      if (method === 'POST' && path === '/api/agents/import/find') {
        const data = JSON.parse((await readBody(req, 16 * 1024)) || '{}') as Record<string, unknown>
        try {
          return json(res, 200, await service.findImportAccounts(data as unknown as ImportInput, data.from))
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
      }
      // Step 2: the dashboard password confirms, then the key is stored and the agent added (paused).
      if (method === 'POST' && path === '/api/agents/import') {
        const data = JSON.parse((await readBody(req, 4096)) || '{}') as { token?: unknown; password?: unknown }
        recheckPassword(req, data.password)
        let agent
        try {
          agent = service.importAgent(String(data.token ?? ''), user)
        } catch (err) {
          throw new HttpFail(400, err instanceof Error ? err.message : String(err))
        }
        return json(res, 200, { ok: true, agent, message: `Agent ${agent.index + 1} added: your team, paused until you resume it` })
      }

      throw new HttpFail(404, 'not found')
    } catch (err) {
      const status = err instanceof HttpFail ? err.status : err instanceof SyntaxError ? 400 : 500
      const message = err instanceof Error ? err.message : String(err)
      if (status === 500) console.error('web UI error:', err)
      if (!res.headersSent) json(res, status, { error: status === 500 ? 'internal error' : message })
    }
  })

  // A port that cannot be opened (another program holds it) must not end the agent: the agents play without the
  // dashboard. The owner is told once, and the port is tried again until it is free.
  let told = false
  // While another program holds the port, the page the owner left open sends it the session cookie and whoever opens the
  // dashboard sees that program's page (SEC-43). So every session issued before ends, at once and for good, unless the
  // holder is the agent's own previous process on its way out. The owner is warned once the port stays held.
  let heldSince: number | null = null
  let ended = false
  let warned = false
  const previousProcess = (): boolean => {
    try {
      const pid = Number(service.store.getKv(DASHBOARD_PID_KEY))
      return Number.isInteger(pid) && pid > 0 && pid !== process.pid && process.kill(pid, 0)
    } catch {
      return false // it ended, belongs to someone else or is not known: never taken for our own
    }
  }
  const endSessions = (): void => {
    const epoch = randomBytes(16).toString('hex')
    sessions = openSessions(epoch)
    try {
      service.store.setKv(SESSION_EPOCH_KEY, epoch)
    } catch (err) {
      console.error('the end of the dashboard sessions could not be saved: it holds until the next restart only:', err instanceof Error ? err.message : err)
    }
  }
  let closed = false
  let retry: NodeJS.Timeout | undefined
  const listen = (): void => {
    if (!closed) server.listen(port, host)
  }
  server.on('listening', () => {
    console.log(`web UI on http://${host}:${port}`)
    try {
      service.store.setKv(DASHBOARD_PID_KEY, String(process.pid))
    } catch {
      // not recorded: should the next start meet this process on the port, it takes it for another program
    }
    if (told) service.notify(`The dashboard is back: it answers on port ${port}.`)
    told = ended = warned = false
    heldSince = null
    listen6()
  })
  server.on('error', (err: NodeJS.ErrnoException) => {
    // Only a failed listen is handled here; any other error of the server ends the process, as it always did.
    if (err.syscall !== 'listen' || server.listening) throw err
    if (!told) {
      told = true
      const why = err.code === 'EADDRINUSE' ? 'is used by another program' : `could not be opened (${err.code ?? err.message})`
      const how = service.cfg.isServer ? "set WEB_UI_PORT in the agent's env file and restart the service" : "set WEB_UI_PORT in the .env file of the agent's folder and restart the agent"
      service.notify(`The dashboard could not start: port ${port} on this machine ${why}. Your agents keep playing without the dashboard. The agent tries the port again every minute. To use another port, ${how}.`)
    }
    let wait = o.retryMs ?? LISTEN_RETRY_MS
    if (err.code === 'EADDRINUSE') {
      heldSince ??= Date.now()
      const left = heldSince + (o.previousExitMs ?? PREVIOUS_EXIT_MS) - Date.now()
      if (!ended && (left <= 0 || !previousProcess())) {
        ended = true
        endSessions()
      }
      if (left > 0) wait = Math.min(wait, left)
      else if (!warned) {
        warned = true
        service.notify(
          `Another program on this machine holds port ${port}, the port of your dashboard. It can show a false sign-in page there. ` +
            'Do not open the dashboard and do not type your password at that port until the agent says that the dashboard is back. ' +
            `Every browser was signed out: sign in again once it is back. If you typed your password there while the agent was stopped, change it with ${service.cfg.isServer ? 'agentctl.sh' : './cli.sh'} set-web-password and restart the agent.`,
        )
      }
    }
    retry = setTimeout(listen, wait)
    retry.unref()
  })

  // The owner is sent to http://localhost:PORT and a browser may take localhost for [::1] first. Bound to 127.0.0.1,
  // the dashboard holds [::1]:PORT as well, so no other program of the machine can stand there next to it (R1220C-1).
  // The same app answers there, with every check (the Host, the origin, the cookies). Taken by another program, it is
  // handled as the port is (SEC-43): the sessions end and the owner is warned once. Only "no IPv6 here" is let go.
  const v6 = host === '127.0.0.1' ? createServer() : null
  const loopback6 = o.ipv6Loopback ?? '::1'
  let retry6: NodeJS.Timeout | undefined
  let held6Since: number | null = null
  let told6 = false
  let ended6 = false
  let warned6 = false
  function listen6(): void {
    if (closed || !v6 || v6.listening || !server.listening) return
    v6.listen((server.address() as AddressInfo).port, loopback6)
  }
  v6?.on('request', (req, res) => server.emit('request', req, res))
  v6?.on('listening', () => {
    if (told6 || warned6) service.notify(`The dashboard is back at http://localhost:${(v6.address() as AddressInfo).port}: sign in again there.`)
    told6 = ended6 = warned6 = false
    held6Since = null
  })
  v6?.on('error', (err: NodeJS.ErrnoException) => {
    if (err.syscall !== 'listen' || v6.listening) throw err
    // No IPv6 loopback on this machine: there is nothing at [::1] that a browser could reach.
    if (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT') return
    const at = (server.address() as AddressInfo | null)?.port ?? port
    let wait = o.retryMs ?? LISTEN_RETRY_MS
    if (err.code === 'EADDRINUSE') {
      held6Since ??= Date.now()
      const left = held6Since + (o.previousExitMs ?? PREVIOUS_EXIT_MS) - Date.now()
      if (!ended6 && (left <= 0 || !previousProcess())) {
        ended6 = true
        endSessions()
      }
      if (left > 0) wait = Math.min(wait, left)
      else if (!warned6) {
        warned6 = true
        service.notify(
          `Another program on this machine holds port ${at} on the address [::1], which a browser may take for http://localhost:${at}. It can show a false sign-in page there. ` +
            `Open the dashboard at http://127.0.0.1:${at} only and do not type your password at http://localhost:${at} until the agent says that it is back there. ` +
            `Every browser was signed out: sign in again at http://127.0.0.1:${at}. If you typed your password at localhost, change it with ${service.cfg.isServer ? 'agentctl.sh' : './cli.sh'} set-web-password and restart the agent.`,
        )
      }
    } else if (!told6) {
      told6 = true
      service.notify(`The dashboard could not hold port ${at} on the address [::1] (${err.code ?? err.message}): open it at http://127.0.0.1:${at} until the agent says that it is back at localhost. The agent tries again every minute.`)
    }
    retry6 = setTimeout(listen6, wait)
    retry6.unref()
  })
  /** The [::1] listener goes with the dashboard: it never outlives a close. */
  const close6 = (): void => {
    clearTimeout(retry6)
    if (v6?.listening) {
      v6.closeAllConnections()
      v6.close()
    }
  }
  const closeServer = server.close.bind(server)
  server.close = ((done?: (err?: Error) => void) => {
    closed = true
    close6()
    return closeServer(done)
  }) as Server['close']

  server.on('close', () => {
    closed = true
    clearTimeout(retry)
    close6()
  })
  listen()
  return server
}
