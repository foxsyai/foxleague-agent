// The long-running service: every tick (randomised inside a window, within active hours) each
// active agent takes a snapshot, asks the strategist for a plan, and hands the actions to the
// executor spread over the next window, each re-checked against a fresh snapshot. Payments sent but not
// confirmed with FoxLeague yet are confirmed again on their own timer, about every minute.

import { aiKeys, envFilePath, loadConfig, type Config } from './config.ts'
import { Chain } from './chain/gateway.ts'
import { FoxLeague } from './foxleague/api.ts'
import { takeSnapshot, type AgentSnapshot } from './snapshot/snapshot.ts'
import type { MatchFormations, Tournament, UpcomingMatch, UpcomingMatches } from './foxleague/types.ts'
import type { MarketSale } from './snapshot/market.ts'
import { renderDigest, renderTeams } from './snapshot/digest.ts'
import { Store, type AgentRow } from './store/db.ts'
import { MIN_TICK_MINUTES, STRATEGY_PRESETS, activeHoursEnd, insideActiveHours, validateSettingsPatch } from './store/settings.ts'
import { extensions, loadExtensions } from './extensions.ts'
import { randomBytes, randomInt } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { neverUsedOrWhy, removePemFile } from './delete-agent.ts'
import { ChangedWordsError, assertSameWords, walletFromSecretKey, deriveWallet, exportPem, type AgentWallet } from './wallet/wallet.ts'
import { accountAddresses, addressOfKey, deleteImportedKey, loadImportedWallet, saveImportedKey, secretKeyFrom, type ImportInput } from './wallet/imported.ts'
import type { UserSecretKey } from '@multiversx/sdk-core'
import { MAINNET } from './config.ts'
import { atomicToFloat, formatAtomic } from './util/encoding.ts'
import { TOP_UP_REARM, fundsUsd, lowOnFunds, playableUsd } from './snapshot/funds.ts'
import { Executor, formatResult, urgentResult, type ExecutionResult } from './executor/executor.ts'
import { describeAction, parseAction, type PlannedAction } from './executor/actions.ts'
import { withInvitationAccepts } from './executor/invitations.ts'
import { budgetView } from './executor/budget.ts'
import { actionDeadline, type Deadline } from './executor/deadlines.ts'
import { PLAN_WINDOW_SHARE } from './executor/slots.ts'
import { oneVOnesThisWeek, ownCreationDeposits, ownCreations, targetedRecord, weeklyFreeAt } from './executor/rivals.ts'
import { MATCH_COOLDOWN_MS, MATCH_RUNS_MS, MAX_1V1_PER_OPPONENT_WEEK, MAX_UNANSWERED_PER_OPPONENT_WEEK, RANKED_COOLDOWN_MS } from './executor/rules.ts'
import { casualStartsSince, gameDayStart, lastMatchStarts } from './executor/match-starts.ts'
import { newDayHolds } from './executor/new-day.ts'
import { WATCH_EVERY_MS, allRows, matchKey, matchKeys, newMatches, nextFixtureRead, nextPrepAt, planUntil, type OwnMatches } from './match-plans.ts'
import { MODELS, Strategist, agentChoice, describeModelError, inheritedEffort, isKnownModel, isModelAccountError, isModelPermissionError, keyRefusal, modelKeyGap, modelToSave, providerOf, renderPlanRequest, runEffort, strategistChoice, type Effort, type KeepWarm, type Plan } from './strategist/strategist.ts'
import { SHADOW_KIND, SHADOW_TIMEOUT_MS, recordPlan, shadowChoices, shadowLine, shadowNote, shadowRuns, type RecordedPlan, type ShadowChoices, type ShadowOutcome, type ShadowPlanRow } from './strategist/shadow.ts'
import { ChatBusyError, Proposals, type Proposal } from './strategist/proposals.ts'
import { retryPendingPayments } from './executor/pending.ts'
import { creditRefunds } from './executor/refunds.ts'
import { ensureBadge } from './setup/badge.ts'
import { Telegram, foreign, untappable, type OffsetStore, type TextReply } from './telegram/telegram.ts'
import { PROVIDERS, type Provider } from './strategist/providers.ts'
import { KEY_FIELDS, keyFormatError, maskKey, readSecrets, secretsFile, writeSecrets, type KeyName, type KeyValues } from './store/secrets.ts'
import { checkKeys, pickOwnerChat, telegramMe, telegramRecentChats, type KeyCheck, type LinkMessages } from './setup/keys.ts'
import { TopUps } from './topup.ts'
import { dayBefore, nextSummaryAt, summaryText, validZone, zoneDate, zoneInstant, type AgentDay } from './summary.ts'
import { egldOnBinance, findWithdrawal, travelRuleCountry, whitelisted, withdrawEgld } from './cex/binance.ts'
import { credentialsFromEnv } from './web/auth.ts'
import { startWeb } from './web/server.ts'
import { sleep } from './util/http.ts'
import { cut, printable, straightQuotes } from './util/text.ts'
import { Allowance } from './util/allowance.ts'
import { numberToIndex, agentName, pemName, whichAgents } from './names.ts'
import { RELEASE_KEYS } from './update/keys.ts'
import { detectLayout } from './update/install.ts'
import { UpdateError } from './update/release.ts'
import { RESTART_EXIT_CODE, Updater } from './update/updater.ts'
import { supervised } from './update/supervised.ts'
import { keepServiceLogBounded } from './service-log.ts'
import { ManualWatch } from './strategist/manual-watch.ts'

/** The installed version (package.json), shown when the service starts. */
export const VERSION = (() => {
  try {
    return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '?'
  } catch {
    return '?'
  }
})()

const SERVICE_PID_FILE = 'service.pid'
/**
 * Written with the pid when a graceful stop begins, removed with the pid file when it ends: a stop under way, which
 * `./install.sh --update` waits for on a Mac, where launchd lists a job on its way out as it lists one that runs (FI-4).
 */
const SERVICE_STOPPING_FILE = 'service.stopping'
/** The longest the fixture watch's timer sleeps at once: a match can be weeks away, more than one timer can count. */
const WATCH_SLEEP_MS = 3600_000
/** A plan's timer that fires before its moment waits out up to this much; more is a clock set back and the plan runs (R168A-1). */
const TIMER_EARLY_MS = 60_000
/** How often payments sent but not confirmed with FoxLeague are confirmed again (src/executor/pending.ts). */
const PENDING_RETRY_MS = 60_000

/**
 * How a plan spaces its matches (audit 2026-10-23, D1): after any casual or ranked start the next waits until that
 * match is over, and a ranked start waits the ranked cooldown after the last ranked one, plus 30 s for the time the
 * action before it takes. Before each match the agent's log is read again and the start waits for the real gates.
 */
const PLAN_MATCH_GAP_MS = MATCH_RUNS_MS
const PLAN_RANKED_GAP_MS = RANKED_COOLDOWN_MS + 30_000
/** How far past the plan's window a match may still start when the action before it took longer than planned. */
const MATCH_DRIFT_MS = 2 * 60_000
/**
 * An action with a deadline runs at the latest this long before it (2026-11-15): before it runs, a fresh snapshot is
 * read (tens of seconds), the action before it may run past its own moment by about a minute and a payment must
 * settle and reach FoxLeague before the deadline. The executor's own margins (120 s for a paid entry, 30 minutes for
 * an invitation or a seats lock) are inside the deadline already (src/executor/deadlines.ts).
 */
const DEADLINE_MARGIN_MS = 5 * 60_000
/**
 * The room each action before a deadline action takes when they move earlier with it: a fresh snapshot, a transaction
 * and its confirmation. Spaced only by the gap, a run of them would push the deadline action late by their run time.
 */
const ACTION_RUN_MS = 90_000
/**
 * What an alert about a failed plan is remembered by: the error's text without the request ids Anthropic puts in it
 * (`req_...`, a new one on every call), so one problem is told once an hour however many plans hit it.
 */
export function alertKey(msg: string): string {
  return msg.replace(/req_[A-Za-z0-9]+/g, 'req_')
}

/** A time FoxLeague served, as we write it ("2027-01-01 00:50 UTC"); never its own text. */
function utcMinute(v: unknown): string {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(t) ? `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '(time unread)'
}

/** The first plans after a start: the first of each model and effort at once (5 to 25 s), as before BEH-6. */
const FIRST_PLAN_MS = 5_000
const FIRST_PLAN_SPREAD_MS = 20_000
/**
 * The other agents of that model and effort from 3 to 6 minutes after the start: by then the first one's call has
 * begun its answer (its snapshot took up to a minute and its answer began within 40 s in the week of 9 Nov), so its
 * one-hour cache write can be read. Spread over 3 minutes, so their snapshots do not all hit FoxLeague at once.
 */
const FOLLOW_PLAN_MS = 3 * 60_000
const FOLLOW_PLAN_SPREAD_MS = 3 * 60_000

/**
 * When each agent plans first after a start, in ms (audit 2026-11-16, BEH-6 and P7). All at once, every call wrote the
 * cache of the system prompt and manual again at twice the input price: a write can be read only once its answer has
 * begun. Now the first agent of each model and effort (`pair`) that plans now (`plans`) goes at once and the others of
 * its pair follow a few minutes later, never later than their own tick. An agent that does not plan now (paused,
 * outside its hours, waiting for funds) keeps the old moment: its tick asks no model, so it leads nothing.
 *
 * With shadow plans on, a plan also asks each shadow model and effort (`shadows`), and that call writes its own cache
 * (BEH-6b). So the agents go in waves: each in the first wave where every pair of its calls, real or shadow, is either
 * new (it leads it) or was led in an earlier wave (it reads it). Two agents of different models that share a shadow
 * model are then never in the same wave. Without shadows this is the stagger above: the first wave at once, the second
 * 3 to 6 minutes later; a later wave starts 3 minutes after the one before it ends.
 */
export function firstPlanDelays(agents: { index: number; pair: string; shadows?: string[]; plans: boolean; tickMinutes: number }[], random: () => number): Map<number, number> {
  const ledIn = new Map<string, number>()
  const out = new Map<number, number>()
  for (const a of agents) {
    if (!a.plans) {
      out.set(a.index, FIRST_PLAN_MS + random() * FIRST_PLAN_SPREAD_MS)
      continue
    }
    const pairs = [a.pair, ...(a.shadows ?? [])]
    let wave = 0
    while (pairs.some(p => (ledIn.get(p) ?? -1) >= wave)) wave++
    for (const p of pairs) if (!ledIn.has(p)) ledIn.set(p, wave)
    if (wave === 0) out.set(a.index, FIRST_PLAN_MS + random() * FIRST_PLAN_SPREAD_MS)
    else out.set(a.index, Math.min(FOLLOW_PLAN_MS + (wave - 1) * (FOLLOW_PLAN_MS + FOLLOW_PLAN_SPREAD_MS) + random() * FOLLOW_PLAN_SPREAD_MS, Math.max(MIN_TICK_MINUTES, a.tickMinutes) * 60_000))
  }
  return out
}

export interface ScheduledAction {
  p: PlannedAction
  /** When it runs, in ms after the plan's start. */
  offset: number
}

/**
 * When each action of a plan runs, in ms after its start: at random moments of the window, sorted so the plan's order
 * holds, at least `gapMs` apart. A casual or ranked match also waits until the one before it is over (16 minutes
 * after its start: MATCH_RUNS_MS) and a ranked one until the ranked cooldown after the last ranked start has passed, the agent's last
 * starts before the plan included (`lastMatchMs` and `lastRankedMs`, in ms after the plan's start, so negative). A
 * match runs no later than the window's end less the gates of the matches after it, so a first match drawn late
 * leaves the next its room (BEH-5), and the actions before it move earlier with it. A match its gates still push past
 * the window is dropped (returned with the reason) and pushes nothing; every other action keeps its random moment
 * unless the action before it now runs later.
 *
 * An action with a deadline (`deadlines`, one per action, in ms after the plan's start: src/executor/deadlines.ts) runs
 * at the latest DEADLINE_MARGIN_MS before it, at once when that is already past and at the start of the window when
 * its deadline could not be read (never late). The plan's order holds: the actions before it move earlier with it,
 * ACTION_RUN_MS apart, so a lineup still comes before its match and a swap before the bid it funds. A match gate before
 * it still holds it back (the order is never changed to pass a match).
 *
 * A deadline of 'now' (another team can make the action pointless at any moment) runs at the start of the window like
 * an unread one. Taking another team's open 1v1 keeps the plan's order, so the swap that funds it still comes first
 * (BEH-10). Leaving the agent's own unanswered 1v1 (BEH-9) or a tournament it created (ORG-1) is the one action moved:
 * it runs first, before anything else of the plan, and the actions after it keep their order.
 *
 * The drops are decided first, as without deadlines (R70A-2), and the kept actions are placed with the deadlines after.
 * Placed in one pass, a match moved earlier with a deadline action after it could make room for one that was dropped
 * without deadlines, whose gate then held the deadline action past its deadline (or push out one that was kept). With
 * the same matches kept, every gate starts from the same match at the same moment or earlier, so no action runs later
 * than it would without deadlines.
 *
 * `ends` (CUT-1): nothing runs from that moment on (the end of the active hours), so every action leaves the ones after
 * it room to run before it, and one the actions before it push to it or past it is dropped with the reason, like a match
 * its gates push out. The window itself is the caller's to end there.
 */
export function scheduleActions(
  planned: PlannedAction[],
  o: { windowMs: number; gapMs: number; random: () => number; lastMatchMs?: number | null; lastRankedMs?: number | null; deadlines?: Deadline[]; holds?: ({ ms: number; why: string } | null)[]; ends?: { ms: number; what: string } },
): { kept: ScheduledAction[]; dropped: { p: PlannedAction; reason: string; room?: string }[] } {
  // Leaving the agent's own unanswered 1v1 runs first, before anything else of the plan (audit 2026-11-16, BEH-9): it
  // depends on nothing the plan does, and until it runs any team can take the 1v1 the plan decided not to play. So does
  // leaving a tournament it created (ORG-1): until it runs, any team can bring it to its minimum and lock the seats.
  const first = (i: number) => o.deadlines?.[i] === 'now' && planned[i]!.action.type === 'leave_tournament'
  const order = planned.map((_, i) => i).sort((x, y) => Number(first(y)) - Number(first(x)) || x - y)
  const actions = order.map(i => planned[i]!)
  const deadlines = o.deadlines ? order.map(i => o.deadlines![i] ?? null) : undefined
  const raw = actions.map(() => o.random() * o.windowMs).sort((a, b) => a - b)
  // RESET-1: an action that by the plan's snapshot can only run on the new game day runs from the reset plus a margin
  // (`holds`, src/executor/new-day.ts), never sooner. One the window ends before, or that would push an action after it
  // past its deadline (the plan's order holds), is dropped first, as one more drop, and takes no room.
  const holds = order.map(i => o.holds?.[i] ?? null)
  const floors = holds.map(h => (h && h.ms > 0 ? h.ms : -Infinity))
  const byDeadline = deadlines ? latestMoments(actions, { ...o, windowMs: Infinity, ends: undefined }, deadlines, null) : null
  const held = new Map<number, { reason: string; room?: string }>()
  floors.forEach((f, i) => {
    if (f > o.windowMs) held.set(i, { reason: holds[i]!.why })
    else if (byDeadline && f > byDeadline[i]!) held.set(i, { reason: holds[i]!.why, room: 'an action after it that must run by its deadline' })
  })
  const heldOut = new Set(held.keys())
  // Without deadlines: what is dropped, and why. Each match has a latest moment that leaves the matches after it their
  // gates inside the window (audit 2026-11-16, BEH-5): a first match drawn late no longer pushes out a second the
  // window has room for.
  const fit = latestMoments(actions, o, undefined, heldOut)
  const plain = placeActions(actions, raw, fit, floors, o, heldOut, true)
  const dropped = new Set([...heldOut, ...plain.dropped.map(d => d.i)])
  // With deadlines, the kept actions only: each also by its own deadline less the margin (0 for one that could not be
  // read or that runs at once). Never later than without deadlines, so no gate starts later and no new drop comes.
  const withDeadlines = deadlines ? latestMoments(actions, o, deadlines, dropped) : fit
  const latest = fit.map((f, i) => Math.min(f, withDeadlines[i]!))
  const placed = placeActions(actions, raw, latest, floors, o, dropped, false)
  const drops: { i: number; reason: string; room?: string }[] = [...[...held].map(([i, d]) => ({ i, ...d })), ...plain.dropped].sort((x, y) => x.i - y.i)
  return {
    kept: placed.kept.map(k => ({ p: actions[k.i]!, offset: k.offset })),
    dropped: drops.map(d => ({ p: actions[d.i]!, reason: d.reason, ...(d.room ? { room: d.room } : {}) })),
  }
}

/**
 * The latest moment of each action, from the last one back: a match no later than the window's end less the gates of
 * the matches after it (16 minutes after any match, the ranked spacing after a ranked one), an action with a deadline
 * (`deadlines`) no later than the deadline less the margin (at once for 'unread' and 'now'), and every action early
 * enough to leave the next one room to run (ACTION_RUN_MS), the last one before `ends` too. The actions in `skip`
 * (dropped) take no room.
 */
function latestMoments(actions: PlannedAction[], o: { windowMs: number; gapMs: number; ends?: { ms: number } }, deadlines: Deadline[] | undefined, skip: Set<number> | null): number[] {
  const latest = new Array<number>(actions.length).fill(Infinity)
  let next = o.ends ? o.ends.ms - Math.max(o.gapMs, ACTION_RUN_MS) : Infinity
  let nextMatch = Infinity
  let nextRanked = Infinity
  for (let i = actions.length - 1; i >= 0; i--) {
    if (skip?.has(i)) continue
    const a = actions[i]!.action
    const d = deadlines?.[i] ?? null
    let own = d === 'unread' || d === 'now' ? 0 : d === null ? Infinity : d - DEADLINE_MARGIN_MS
    if (a.type === 'play_match') own = Math.min(own, o.windowMs, nextMatch - PLAN_MATCH_GAP_MS, a.match_type === 'ranked' ? nextRanked - PLAN_RANKED_GAP_MS : Infinity)
    latest[i] = Math.min(own, next)
    next = latest[i]! - Math.max(o.gapMs, ACTION_RUN_MS)
    if (a.type === 'play_match') {
      nextMatch = latest[i]!
      if (a.match_type === 'ranked') nextRanked = latest[i]!
    }
  }
  return latest
}

/**
 * One forward pass of scheduleActions: each action at its draw, or at its latest moment when that is sooner, after the
 * one before it by the gap and never before its floor (the new game day, RESET-1), a match after its gates. The actions
 * in `skip` are left out. With `decide` a match that a gate pushes past the window is dropped, and so is an action that
 * the ones before it push to `ends` or past it (CUT-1); without it nothing else is dropped.
 */
function placeActions(
  actions: PlannedAction[],
  raw: number[],
  latest: number[],
  floors: number[],
  o: { windowMs: number; gapMs: number; lastMatchMs?: number | null; lastRankedMs?: number | null; ends?: { ms: number; what: string } },
  skip: Set<number>,
  decide: boolean,
): { kept: { i: number; offset: number }[]; dropped: { i: number; reason: string; room?: string }[] } {
  const kept: { i: number; offset: number }[] = []
  const drops: { i: number; reason: string; room?: string }[] = []
  let last = -o.gapMs
  let lastMatch = o.lastMatchMs ?? null
  let lastRanked = o.lastRankedMs ?? null
  actions.forEach((p, i) => {
    if (skip.has(i)) return
    let at = Math.max(Math.min(raw[i]!, latest[i]!), last + o.gapMs, floors[i]!)
    if (decide && o.ends && at >= o.ends.ms) {
      drops.push({ i, reason: 'the time the actions before it take', room: o.ends.what })
      return
    }
    if (p.action.type === 'play_match') {
      const afterMatch = lastMatch === null ? -Infinity : lastMatch + PLAN_MATCH_GAP_MS
      const afterRanked = p.action.match_type === 'ranked' && lastRanked !== null ? lastRanked + PLAN_RANKED_GAP_MS : -Infinity
      const spaced = Math.max(at, afterMatch, afterRanked)
      // Dropped only when a gate pushes it out of the window (the 30-second gaps alone never drop an action).
      if (decide && spaced > o.windowMs && spaced > at) {
        drops.push({ i, reason: spaced === afterRanked ? 'the ranked cooldown (15 min after the last ranked start)' : 'the match before it (a match holds the team up to about 16 minutes)' })
        return
      }
      at = spaced
      lastMatch = at
      if (p.action.match_type === 'ranked') lastRanked = at
    }
    kept.push({ i, offset: at })
    last = at
  })
  return { kept, dropped: drops }
}

/**
 * Telegram's update offset in kv telegram_offset, with the bot's number (the public part of the token before the
 * colon, never the token itself): update ids are counted per bot. An offset older than a day is not used: after a
 * week without updates Telegram may number them anew, and a message older than five minutes is skipped by its date
 * at a start anyway.
 */
export function telegramOffsets(store: Store, token: string): OffsetStore {
  const bot = token.split(':')[0] ?? ''
  return {
    read: () => {
      const raw = store.getKv('telegram_offset')
      if (!raw) return 0
      let saved: { bot?: unknown; offset?: unknown; at?: unknown }
      try {
        saved = JSON.parse(raw) as typeof saved
      } catch {
        return 0
      }
      const at = typeof saved.at === 'string' ? Date.parse(saved.at) : NaN
      if (saved.bot !== bot || typeof saved.offset !== 'number' || !Number.isSafeInteger(saved.offset) || !(Date.now() - at < 86_400_000)) return 0
      return saved.offset
    },
    write: offset => store.setKv('telegram_offset', JSON.stringify({ bot, offset, at: new Date().toISOString() })),
  }
}

/** The pid of the running service on this data folder, or null. A second process must not run plans next to it. */
export function serviceRunning(dataDir: string): number | null {
  let pid: number
  try {
    pid = Number(readFileSync(join(dataDir, SERVICE_PID_FILE), 'utf8').trim())
  } catch {
    return null
  }
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
    return pid
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM' ? pid : null // EPERM: alive, another user's process
  }
}

/** The command line of a live process (Linux: /proc; elsewhere: ps), '' when it has none, null when it cannot be read. */
function commandOf(pid: number): string | null {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ').trim()
  } catch {
    // no /proc on this system (macOS), or the process is hidden from this user
  }
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/**
 * Whether a live process is to be taken for the service. With a command line: it runs this file (`.../src/service.ts`
 * under node, as run.sh, the systemd unit and `npm start` launch it). Without one (it could not be read):
 * - a process of this same user (`ownUser`: it can be signalled) counts as the service: unknown refuses, never guesses;
 * - a process of another user that cannot even be looked at does not. That is what a pid file left by a power cut
 *   names after the reboot (a system program's pid), and the server's unit hides other users' processes from the
 *   service (ProtectProc=invisible). Refusing there would end the unit after three tries and keep the agent down
 *   until someone deletes the file; the service starts as it did before this check existed.
 */
export function looksLikeService(command: string | null, ownUser: boolean): boolean {
  return command === null ? ownUser : /(^|[\s/\\])service\.ts(\s|$)/.test(command)
}

/**
 * The pid of another live copy of the service on this data folder, or null. The pid file alone is not enough: a
 * crash or a power cut leaves it behind, and after a reboot its number may belong to any program. Refusing to start
 * on that would keep the agent down until someone deletes the file, so the process must also look like the service.
 */
export function otherServiceRunning(dataDir: string): number | null {
  const pid = serviceRunning(dataDir)
  if (pid === null || pid === process.pid) return null
  let ownUser = false
  try {
    process.kill(pid, 0)
    ownUser = true
  } catch {
    ownUser = false // EPERM: another user's process; ESRCH: it ended meanwhile
  }
  return looksLikeService(commandOf(pid), ownUser) ? pid : null
}

/** A second copy was started on a data folder whose service runs: said in one line, without a stack trace. */
export class AlreadyRunningError extends Error {
  constructor(pid: number, pidFile: string) {
    super(
      `foxleague-agent already runs on this data folder (process ${pid}): this second copy does not start, because two copies would plan and pay for every agent twice. ` +
        `Use the one that runs (its dashboard or Telegram) or stop it first. If you are sure no other copy runs, delete ${pidFile} and start again.`,
    )
  }
}

/** Telegram's "/" menu (agents are numbered from 1); /help lists the same commands with their arguments. */
const TELEGRAM_MENU = [
  { command: 'status', description: 'This install and its agents' },
  { command: 'agents', description: "Balances and today's spend" },
  { command: 'plan', description: 'The last plan (/plan 2 for agent 2)' },
  { command: 'tick', description: 'Plan and run now: /tick 1' },
  { command: 'pause', description: 'Pause one agent or all: /pause 2' },
  { command: 'resume', description: 'Resume one agent or all: /resume 2' },
  { command: 'mode', description: 'Dry run or live, one mode for all agents' },
  { command: 'budget', description: 'Spend against the limits' },
  { command: 'ask', description: 'A question about one team or all: /ask 1 question' },
  { command: 'do', description: 'One action now: /do 1 request' },
  { command: 'strategy', description: 'Show or replace a strategy' },
  { command: 'clear', description: 'Start a new conversation with the manager' },
  { command: 'log', description: 'Recent activity' },
  { command: 'keys', description: 'Which keys are set (masked)' },
  { command: 'topup', description: 'EGLD from Binance: /topup 2 asks, /topup code approves' },
  { command: 'summary', description: "Yesterday per agent (/summary today: so far today)" },
  { command: 'updates', description: 'Telegram: daily (summary only) or all (every update)' },
  { command: 'upgrade', description: 'Install the newest version when one is out' },
  { command: 'kill', description: 'Stop every agent at once: /kill on' },
  { command: 'help', description: 'Every command with its options' },
]

/** One line of the conversation with the owner. */
export interface ChatLine {
  from: 'owner' | 'manager'
  text: string
  at: string
  /** Where the owner wrote it: Telegram or the web UI. */
  source?: string
  /** The agents an owner line was about; on a manager line, the agents its strategy proposal is for. */
  agents?: number[]
  /** An owner line whose answer is still being written; never saved (a restart drops it). */
  pending?: boolean
  /** A manager line that came with a strategy proposal: its id, text and summary of changes. */
  proposal?: string
  strategy?: string
  changes?: string
}
/**
 * The box keeps and shows the last CHAT_KEPT messages. The manager reads the current conversation only: the
 * messages since the last pause of CHAT_PAUSE_MS (or since Clear), at most CHAT_CONTEXT of them (half of what
 * is kept: about 25 questions with their answers), whole, because everything it reads is paid for with each message.
 */
const CHAT_KEPT = 100
const CHAT_CONTEXT = 50
const CHAT_PAUSE_MS = 3600_000

/**
 * Paid AI calls a signed-in browser can start without the password (SEC-47). Only a loop meets these: 120 messages are
 * two hours of writing one a minute and 30 plans are 30 presses of Plan now on one agent whose plans keep ending with
 * nothing to do (a plan with actions holds the button until they ran). After that one message more every 5 minutes, day
 * and night, and one plan more every 30 minutes: 48 a day, a third of what the shortest cycle plans, and a shorter cycle
 * asks for the password. A number of calls, not an amount of money: that limit is the owner's, at the provider of the
 * model (a spend limit at Anthropic, the balance at DeepSeek).
 */
const CHAT_ALLOWANCE = [120, 5 * 60_000] as const
const HAND_PLAN_ALLOWANCE = [30, 30 * 60_000] as const
const minutesText = (ms: number) => `${Math.ceil(ms / 60_000)} minute${ms > 60_000 ? 's' : ''}`

/**
 * What a real plan leaves for its shadow plans: the request word for word, the shadow models that get it each with
 * its effort, the model and effort that played and the real plan as plain data.
 */
interface ShadowJobs {
  request: string
  runs: { model: string; effort: Effort }[]
  realModel: string
  realEffort: string
  real: ShadowPlanRow['real']
}
/** One shadow plan of a real plan: the same, for one shadow model at one effort. */
type ShadowJob = Omit<ShadowJobs, 'runs'> & { model: string; effort: Effort }

export class Service {
  readonly cfg: Config
  readonly store: Store
  readonly chain: Chain
  readonly fox: FoxLeague
  readonly executor: Executor
  /** EGLD top-ups from Binance that the owner approves with a one-time code on Telegram. */
  readonly topups: TopUps
  /** Looks for a newer signed release and installs it when the owner asks (dashboard or /upgrade). */
  readonly updater: Updater
  /** Once a day: has FoxLeague's live manual moved ahead of the agents' copy? (the morning summary and the dashboard) */
  readonly manualWatch: ManualWatch
  /**
   * Both replaced at run time when the admin panel changes their key or token. The strategist is the all-agents one
   * (the Strategist box): the model and effort of every agent without its own, of the manager chat and of /ask.
   */
  strategist: Strategist | null
  telegram: Telegram | null
  /**
   * The strategists of the models agents play by their own choice (aiModel) when it is not the all-agents model, one
   * per model and made with its first plan: the effort goes with each request. And what the log was told, per agent,
   * of an own model or effort it does not know (said once while it stays the same).
   */
  private readonly agentStrategists = new Map<string, Strategist>()
  private readonly aiSaid = new Map<number, string>()
  private readonly wallets = new Map<number, AgentWallet>()
  private readonly timers = new Map<number, NodeJS.Timeout>()
  /** When each agent's next tick is due (ms), for a settings save that shortens the cycle. */
  private readonly nextAt = new Map<number, number>()
  /**
   * A plan in time for every match of ours (KO-1, src/match-plans.ts), per agent: when its last routine plan started, or
   * was tried by the schedule and refused; the matches that plan's snapshot listed; our matches and tournaments as last
   * read well; the new matches the running plan did not see and every one that already got its plan (one each, whatever
   * became of it); the timer of the fixture watch, when our matches were last asked for and whether they are right now;
   * and what wakes a routine plan that waits for its next action.
   */
  private readonly plannedAt = new Map<number, number>()
  private readonly plannedMatches = new Map<number, UpcomingMatches>()
  private readonly ownMatches = new Map<number, OwnMatches>()
  private readonly unseenMatches = new Map<number, UpcomingMatch[]>()
  private readonly matchesTold = new Map<number, Set<string>>()
  private readonly watchTimers = new Map<number, NodeJS.Timeout>()
  private readonly matchesReadAt = new Map<number, number>()
  private readonly matchesReading = new Set<number>()
  private readonly wakers = new Map<number, () => void>()
  private readonly busy = new Set<number>()
  /** A tick still making its plan (the snapshot, the AI), before its actions wait for their moments: Remove waits for it (R89A-12). */
  private readonly planning = new Set<number>()
  /**
   * Raised per agent by Remove and Retire: a tick reads it before its first wait and its plan before each step, and a
   * changed value ends it quietly, so a plan that waited through a Remove (or a Retire) never runs for the team imported again (or
   * restored) under the same number and resumed (LIFE-2, audit 2026-11-22).
   */
  private readonly generation = new Map<number, number>()
  /** Last snapshot per agent, for the web UI (refreshed at every tick and every action). */
  readonly snapshots = new Map<number, AgentSnapshot>()
  readonly proposals = new Proposals()
  /**
   * The conversation with the owner, from Telegram and the web UI's box alike: the last CHAT_KEPT lines, saved
   * (kv chat) so a restart keeps them. The manager reads the current conversation (chatContext), so a follow-up
   * has context.
   */
  private chat: ChatLine[] = []
  /** Raised by every Clear: an answer that arrives after a Clear is not written back into the new conversation. */
  private chatEpoch = 0
  private readonly lastRefresh = new Map<number, number>()
  /** Import team, step 1 checked the key and the team; step 2 (with the password) takes it by this token. */
  private readonly pendingImports = new Map<string, { key: UserSecretKey; address: string; team: string; expires: number }>()
  private stopping = false
  /**
   * Set by start(): only a service that runs its schedule knows when its next plans come. One that was never started
   * (`cli tick`) ticks once and ends, so its cache rule says no and the manual goes at the plain price (R128A-4).
   */
  private started = false
  private readonly stopSignal = new AbortController()
  /** The pending-payment retry: its own timer, one pass at a time (a test shortens the interval). */
  private pendingRetryMs = PENDING_RETRY_MS
  private pendingTimer: NodeJS.Timeout | undefined
  private retrying = false
  /**
   * Shadow plans (src/strategist/shadow.ts; off unless shadow_model or an agent's own shadow_model_agent_N is set on
   * the machine). Each shadow model's own strategist, by its model id and made with its first shadow plan (the effort
   * goes with each request); what each real plan left for its shadow plans (the request's own words and the real plan
   * as plain data), found by the plan object and gone with it; the shadow requests on their way, one per agent, shadow
   * model and effort; how long one may take (a test shortens it); and, per agent, what the log was told of a setting of
   * which an entry does not run, once it was said.
   */
  private readonly shadowStrategists = new Map<string, Strategist>()
  private readonly shadowJobs = new WeakMap<object, ShadowJobs>()
  private readonly shadows = new Map<string, Promise<void>>()
  private shadowTimeoutMs = SHADOW_TIMEOUT_MS
  private readonly shadowSaid = new Map<number, string | null>()

  constructor(cfg: Config) {
    if (!cfg.mnemonic) throw new Error(`AGENT_MNEMONIC is not set: run \`${cfg.isServer ? 'agentctl.sh' : './cli.sh'} setup\` first`)
    this.cfg = cfg
    this.store = new Store(cfg.dataDir)
    this.chain = new Chain(cfg)
    this.fox = new FoxLeague(cfg.foxleagueUrl, cfg.foxleagueRps)
    this.telegram = this.makeTelegram()
    this.strategist = this.allAgentsStrategist()
    this.executor = new Executor({
      cfg, chain: this.chain, fox: this.fox, store: this.store,
      notify: (i, text, result) => {
        // A result without its words (none from the executor): the text as a whole, its own link too, has nothing to tap.
        const said = typeof result?.summary === 'string' ? resultText(i, result) : foreign(text)
        return this.loud.has(i) || urgentResult(result) ? this.notify(said) : this.report(said)
      },
      // A graceful stop: an action still being prepared signs nothing (one already sent finishes and is booked).
      stopping: () => this.stopping,
      // The owner's pause of the actions whose rules FoxLeague changed, while the copy is behind (P-W7).
      held: () => this.manualWatch?.held() ?? [],
    })
    this.topups = new TopUps({
      store: this.store,
      key: () => {
        const apiKey = process.env.BINANCE_API_KEY?.trim()
        const secret = process.env.BINANCE_API_SECRET?.trim()
        return apiKey && secret ? { apiKey, secret } : null
      },
      accountType: () => {
        const t = process.env.BINANCE_ACCOUNT_TYPE?.trim().toLowerCase()
        return t === 'individual' || t === 'corporate' ? t : undefined
      },
      live: () => this.store.liveMode && this.executor.liveEnabled,
      binance: { egldOnBinance, travelRuleCountry, withdrawEgld, findWithdrawal, whitelisted },
      // The offer holds the code: straight to the owner's chat, never through notify (which also logs).
      send: text => this.telegram?.send(text),
    })
    this.updater = new Updater({
      layout: detectLayout(), installed: VERSION, keys: RELEASE_KEYS, source: cfg.updateUrl, isServer: cfg.isServer,
      // Only a real start looks for releases (loadConfig sets it): a Service built by a test or a CLI command asks nobody.
      enabled: cfg.updateCheck === true,
      dataDir: cfg.dataDir, kv: { get: k => this.store.getKv(k) ?? null, set: (k, v) => this.store.setKv(k, v) },
      notify: text => this.notify(text), restart: () => this.restartForUpdate(), supervised: supervised(),
    })
    this.manualWatch = new ManualWatch({
      enabled: cfg.manualCheck === true, base: cfg.foxleagueUrl, zone: this.summaryZone,
      kv: { get: k => this.store.getKv(k) ?? null, set: (k, v) => this.store.setKv(k, v) },
      // The manual gone behind, the settings keys changed, a switch the agents do not know: told at once (P-W3).
      tell: text => this.notify(text),
    })
    try {
      const saved: unknown = JSON.parse(this.store.getKv('chat') ?? '[]')
      if (Array.isArray(saved)) this.chat = saved.filter((l): l is ChatLine => (l?.from === 'owner' || l?.from === 'manager') && typeof l.text === 'string' && typeof l.at === 'string' && !l.pending).slice(-CHAT_KEPT)
    } catch {
      // A saved conversation that cannot be read starts empty.
    }
  }

  /**
   * The lines the manager reads with the next message: back from the newest one for as long as no pause
   * between two lines (or since the newest) is longer than CHAT_PAUSE_MS, at most CHAT_CONTEXT lines.
   */
  private chatContext(now = Date.now()): ChatLine[] {
    const out: ChatLine[] = []
    let next = now
    for (let i = this.chat.length - 1; i >= 0 && out.length < CHAT_CONTEXT; i--) {
      const at = Date.parse(this.chat[i]!.at)
      if (next - at > CHAT_PAUSE_MS) break
      out.unshift(this.chat[i]!)
      next = at
    }
    return out
  }

  /** The conversation for the web UI: `read` marks the lines the manager still reads; an open proposal travels with its line. */
  chatLines(now = Date.now()): (Omit<ChatLine, 'proposal' | 'strategy' | 'changes'> & { read: boolean; proposed: boolean; open?: { id: string; strategy: string; changes: string } })[] {
    const firstRead = this.chat.length - this.chatContext(now).length
    return this.chat.map(({ proposal, strategy, changes, ...line }, i) => ({
      ...line,
      read: i >= firstRead,
      proposed: strategy !== undefined,
      ...(proposal && strategy !== undefined && this.proposals.isOpen(proposal) ? { open: { id: proposal, strategy, changes: changes ?? '' } } : {}),
    }))
  }

  /** A short fingerprint of what the box shows, so the web UI downloads the conversation only when it changed. */
  chatRevision(now = Date.now()): string {
    const last = this.chat.at(-1)
    return [this.chat.length, last?.at ?? '', this.chat.filter(l => l.pending).length, this.chat.filter(l => l.proposal && this.proposals.isOpen(l.proposal)).length, this.chat.length - this.chatContext(now).length].join(':')
  }

  private say(line: Omit<ChatLine, 'at'>): ChatLine {
    const said: ChatLine = { ...line, at: new Date().toISOString() }
    this.chat.push(said)
    // A proposal whose line leaves the box is dropped with it, so none stays open out of sight.
    for (const old of this.chat.splice(0, Math.max(0, this.chat.length - CHAT_KEPT))) if (old.proposal) this.proposals.take(old.proposal)
    this.saveChat()
    return said
  }

  private saveChat(): void {
    this.store.setKv('chat', JSON.stringify(this.chat.filter(l => !l.pending)))
  }

  notify(text: string): void {
    console.log(`[${new Date().toISOString()}] ${printable(text)}`)
    this.telegram?.send(text)
  }

  /**
   * A routine message (a plan, an action's result, low funds): on Telegram at once only with /updates all;
   * otherwise it waits for the daily summary (it is in the log and the activity either way).
   */
  report(text: string): void {
    if (this.updatesMode() === 'all') return this.notify(text)
    console.log(`[${new Date().toISOString()}] ${printable(text)}`)
  }

  /** Agents running a plan or an action the owner asked for on Telegram: its plan and results are told at once. */
  private readonly loud = new Set<number>()

  /** What is left of the messages to the manager and, per agent, of the plans started by hand (SEC-47). */
  private readonly chatAllowance = new Allowance(...CHAT_ALLOWANCE)
  private readonly handPlanAllowances = new Map<number, Allowance>()
  private handPlans(index: number): Allowance {
    let own = this.handPlanAllowances.get(index)
    if (!own) this.handPlanAllowances.set(index, (own = new Allowance(...HAND_PLAN_ALLOWANCE)))
    return own
  }

  /** Agents whose last tick was a plan with no action: their next plan comes after twice the tick (P6). */
  private readonly quiet = new Set<number>()

  /** Plans failed in a row per agent (reset by a plan that works), and when each account problem was last said. */
  private readonly failStreak = new Map<number, number>()
  private readonly alertedAt = new Map<string, number>()
  /**
   * While the AI account refuses every plan (a usage or spend limit, the key, billing: isModelAccountError), the agent
   * that asks again at its own tick and when it last asked; the others skip the snapshot and the call (audit
   * 2026-11-16, P10). Cleared by a plan that works (said once) or by the asking agent failing for another reason.
   * `model`: a 403 (permission denied) is the prober's model, which the key may not use: only the agents whose plan
   * uses that model wait, and only a plan on it ends the stop (LIFE-1, audit 2026-11-22). Null for the account itself:
   * a 401, billing, credit or a limit. One stop per model and one for the account, each with its own prober: two
   * refused models no longer take one slot from each other (R85A-3). Each provider has an account of its own (the key
   * `account:<provider>`): what one refuses stops no agent that plays a model of the other, and what one answers ends
   * no stop of the other.
   */
  private readonly accountStops = new Map<string, { model: string | null; provider: Provider; prober: number; askedAt: number; effort: string | null }>()

  /**
   * Why this agent's scheduled tick waits instead of asking the model, or null: an account stop another agent is asking
   * about. A tick the owner starts (Plan now, /tick, /do) always asks. One that has not asked for longer than its tick,
   * its random window and 5 minutes (paused, retired, outside its hours) hands over to the next agent that ticks.
   */
  private accountWait(index: number): string | null {
    const agent = this.store.agent(index)
    if (!agent) return null
    const keys = this.stopKeys(this.aiOf(agent).model)
    // The agent that asks for one of its stops asks: it speaks for both (a plan that works ends each one it covers).
    if (keys.some(k => this.accountStops.get(k)?.prober === index)) return null
    for (const key of keys) {
      const stop = this.accountStops.get(key)
      if (!stop) continue
      const prober = this.store.agent(stop.prober)
      const window = prober && !prober.retired ? (prober.settings.tickMinutes + prober.settings.tickJitterMinutes + 5) * 60_000 : 0
      if (Date.now() - stop.askedAt >= window) continue
      const account = this.playsBesides(stop.provider) ? `the ${PROVIDERS[stop.provider].name} account` : 'the AI account'
      if (stop.model !== null) return `${account} refuses every plan with ${this.modelLabel(stop.model)}: ${agentName(stop.prober)} asks again at its next tick, this agent waits (no snapshot, no call)`
      return `${account} refuses every plan: ${agentName(stop.prober)} asks again at its next tick, this agent waits (no snapshot, no call)`
    }
    return null
  }

  /** The stops a plan on `model` falls under: its provider's account and that model's. */
  private stopKeys(model: string): string[] {
    return [`account:${providerOf(model)}`, model]
  }

  /** The other provider whose models an agent that is not paused plays, or null when every one plays this provider's. */
  private playsBesides(provider: Provider): Provider | null {
    return this.store.agents().filter(a => !a.paused).map(a => providerOf(this.aiOf(a).model)).find(p => p !== provider) ?? null
  }

  private modelLabel(model: string): string {
    return MODELS[model]?.label ?? model
  }

  /** The models refused with a 403 apart from `model`, as the owner reads them ("Opus 5.6 and Sonnet 5.6"). */
  private otherRefused(model: string): string {
    const labels = [...this.accountStops.values()].flatMap(s => (s.model !== null && s.model !== model ? [this.modelLabel(s.model)] : []))
    return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : (labels[0] ?? '')
  }

  /**
   * A plan that failed. Routine (it waits for the summary) unless it needs the owner: a problem with the AI account
   * (said at once, at most once an hour whatever number of agents hit it) or an agent failing 3 plans in a row.
   */
  private tickFailed(index: number, err: unknown, msg: string, asked?: { model: string; effort: string }): void {
    const streak = (this.failStreak.get(index) ?? 0) + 1
    this.failStreak.set(index, streak)
    // Keyed by the problem, not by the call: Anthropic's error text carries a request id that differs on every call
    // (audit 2026-11-16, BEH-1).
    let problem = alertKey(msg)
    let stopModel: string | null = null
    const row = asked ? null : this.store.agent(index)
    const ai = asked ?? (row ? this.aiOf(row) : null)
    const provider = providerOf(ai?.model ?? this.allAi().model)
    const account = `account:${provider}`
    // An account stop: this agent asked last. A failure of another kind frees the others (it may be this agent's own).
    if (isModelAccountError(err)) {
      // A 403 is the model this plan was asked from, which the key may not use (LIFE-1); any other account error is the
      // account itself.
      const model = isModelPermissionError(err) && ai ? ai.model : null
      stopModel = model
      const effort = model !== null && ai ? ai.effort : null
      // The stops this agent asked for that answered otherwise now end (a 403 after a 401: the key works again).
      for (const [key, stop] of this.accountStops) if (stop.prober === index && stop.provider === provider && key !== (model ?? account)) this.accountStops.delete(key)
      this.accountStops.set(model ?? account, { model, provider, prober: index, askedAt: Date.now(), effort })
      if (model !== null) problem = `${problem}:${model}`
    } else for (const [key, stop] of this.accountStops) if (stop.prober === index && stop.provider === provider) this.accountStops.delete(key)
    if (isModelAccountError(err)) {
      const last = this.alertedAt.get(problem) ?? 0
      if (Date.now() - last >= 3600_000) {
        this.alertedAt.set(problem, Date.now())
        const model = stopModel
        const { name, models, console: where } = PROVIDERS[provider]
        const other = this.playsBesides(provider)
        if (model !== null) {
          const effort = this.accountStops.get(model)?.effort
          const label = `${this.modelLabel(model)}${effort ? ` at ${effort} effort` : ''}`
          const others = this.otherRefused(model)
          const rest = this.accountStops.has(account)
            ? other ? `The ${name} account itself refuses plans too: every agent on a ${models} model waits.` : 'The account itself refuses plans too: every agent waits.'
            : others ? `Plans with ${others} are refused too; agents on any other model plan as usual.` : 'Agents on other models plan as usual.'
          return this.notify(`Plans with ${label} are failing: ${msg}. The agents that play ${this.modelLabel(model)} wait until it is fixed: the API key may not use that model or the account refuses it (Keys in the dashboard or ${where}). ${rest}`)
        }
        const fix = `(Keys in the dashboard or, for credit and limits, ${where})`
        if (!other) return this.notify(`Plans are failing: ${msg}. Every agent waits until it is fixed ${fix}.`)
        const rest = this.accountStops.has(`account:${other}`) ? `The ${PROVIDERS[other].name} account refuses plans too.` : `Agents on ${PROVIDERS[other].models} models plan as usual.`
        return this.notify(`Plans with ${models} models are failing: ${msg}. The agents that play one wait until it is fixed ${fix}. ${rest}`)
      }
      return this.report(`${agentName(index)} tick failed: ${msg}`)
    }
    if (streak === 3) {
      const key = `streak:${problem}`
      if (Date.now() - (this.alertedAt.get(key) ?? 0) >= 3600_000) {
        this.alertedAt.set(key, Date.now())
        return this.notify(`${agentName(index)}: its last 3 plans failed (${msg}). It keeps trying every cycle; other agents failing the same way within the hour are in the summary.`)
      }
    }
    this.report(`${agentName(index)} tick failed: ${msg}`)
  }

  /** daily (the default): routine messages wait for the summary; all: every update as it happens. */
  updatesMode(): 'daily' | 'all' {
    return this.store.getKv('telegram_updates') === 'all' ? 'all' : 'daily'
  }

  /** An agent's wallet: from the recovery words (account = index) or an imported team's own key. */
  wallet(index: number): AgentWallet {
    let w = this.wallets.get(index)
    if (!w) {
      const row = this.store.agent(index)
      // A removed imported team's number has no wallet here: never the install's own one at that number (R89A-12).
      if (!row && this.store.importedAt(index)) throw new Error(`${agentName(index)} was an imported team and has been removed: it has no wallet here`)
      w = row?.source === 'imported' ? loadImportedWallet(this.cfg.dataDir, row.address, index) : deriveWallet(this.cfg.mnemonic!, index)
      this.wallets.set(index, w)
    }
    return w
  }

  modeText(): string {
    if (!this.store.liveMode) return 'dry run'
    return this.executor.liveEnabled ? 'LIVE' : 'live requested, still simulated (AGENT_LIVE_ENABLED is not set on the server)'
  }

  /** One mode for all agents. Going live needs the server's permission, AGENT_LIVE_ENABLED=1 in its env. */
  setMode(live: boolean, by: string): string {
    if (live && !this.executor.liveEnabled) throw new Error('live signing is not allowed on this server: set AGENT_LIVE_ENABLED=1 in its env file and restart')
    this.store.setLiveMode(live)
    const text = `mode ${live ? 'LIVE: every agent that is not paused signs and sends real transactions within its caps' : 'dry run: every action is simulated'} (${by})`
    this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: text })
    this.notify(text)
    return text
  }

  /**
   * Why no plan can be asked from this model now ("no DEEPSEEK_API_KEY"), or null when it can. A strategist that runs
   * answers for its own provider; for the other one its key decides. Never a reason to ask another provider instead.
   */
  strategistGap(model: string): string | null {
    if (this.strategist && providerOf(this.strategist.model) === providerOf(model)) return null
    return modelKeyGap(model, aiKeys(this.cfg))
  }

  /** Why the all-agents strategist is off, for the owner to read; null while it runs. */
  strategistOff(): string | null {
    if (this.strategist) return null
    const { model } = this.allAi()
    return this.strategistGap(model) ?? `no ${PROVIDERS[providerOf(model)].env} when it started`
  }

  /** The all-agents strategist for the saved choice; null while the provider of that model has no key to use. */
  private allAgentsStrategist(): Strategist | null {
    const choice = strategistChoice(this.store, this.cfg)
    const keys = aiKeys(this.cfg)
    return modelKeyGap(choice.model, keys) ? null : new Strategist(keys, choice.model, choice.effort, this.cacheRule(), this.strategistOptions)
  }

  /** The sentence that refuses a model whose provider has no key here; null when it can be chosen. */
  modelRefusal(model: string): string | null {
    return this.strategistGap(model) ? keyRefusal(model, aiKeys(this.cfg)) : null
  }

  /**
   * The strategist's model and effort for every agent, from the next cycle on. A model whose provider has no key is
   * refused and nothing changes. With a key it also starts a strategist that was off for the lack of another one.
   */
  setStrategist(model: string, effort: Effort, by: string): string {
    const gap = this.strategistGap(model)
    if (gap) throw new Error(this.modelRefusal(model) ?? `the strategist is off (${gap})`)
    if (!isKnownModel(model)) throw new Error(`unknown model ${model}`)
    this.store.setKv('strategist_model', modelToSave(this.store.getKv('strategist_model'), model))
    this.store.setKv('strategist_effort', effort)
    if (this.strategist) this.strategist.configure(model, effort)
    else this.strategist = this.allAgentsStrategist()
    const text = `strategist ${MODELS[model]!.label}, effort ${runEffort(model, effort)}, from the next cycle (${by})`
    this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: text })
    this.notify(text)
    return text
  }

  /**
   * A line for each team the install runs (retired ones apart), from the last snapshot of each, for the manager's chat
   * and /ask (CHAT-TEAMS). `fresh`: a snapshot read just now for one of them; one whose profile failed to load does not
   * take the place of an earlier one that has it.
   */
  private teamsText(fresh?: { index: number; snapshot: AgentSnapshot }): string {
    return renderTeams(this.store.agents().map(({ index }) => {
      const last = this.snapshots.get(index)
      return { index, snapshot: fresh?.index === index && (fresh.snapshot.profile || !last) ? fresh.snapshot : last }
    }))
  }

  /**
   * The owner's advice or question, from Telegram or an agent's page in the web UI. Advice comes back
   * as a strategy proposal that changes nothing until the owner applies it; caps, mode and model
   * are out of the chat's reach.
   */
  async discuss(message: string, source: string, defaultAgents?: number[]): Promise<{ reply: string; proposal: Proposal | null }> {
    if (!this.strategist) throw new Error(`the strategist is off (${this.strategistOff()})`)
    const provider = providerOf(this.strategist.model)
    // One answer at a time (CO-1): while the conversation holds a message still being answered, another one is turned
    // away before it is said or sent to the model. The check and the line below are made before anything is awaited,
    // so two messages that arrive together cannot both pass. An answer that comes, an answer that fails and Clear each
    // take the waiting line out; a waiting line is never saved, so a restart holds nothing.
    if (this.chat.some(l => l.pending && l.from === 'owner')) throw new ChatBusyError()
    // Counted before the call, whatever comes of it: Clear lets a second answer start while the first is still written.
    const wait = this.chatAllowance.waitMs()
    if (wait) throw new ChatBusyError(`The manager got more than ${CHAT_ALLOWANCE[0]} messages in a short time. That looks like a program, not a person, so this one was not sent to the AI. Send this one again in ${minutesText(wait)}.`)
    this.chatAllowance.take()
    const agents = this.store.agents()
    const targets = defaultAgents?.length ? defaultAgents : agents.map(b => b.index)
    // The context is the conversation before this message; the message shows in the box at once, marked as
    // waiting for its answer, so a reload or Telegram shows it too.
    const recent = this.chatContext()
    const epoch = this.chatEpoch
    try {
      const mine = this.say({ from: 'owner', text: cut(message, 4000), source, agents: targets, pending: true })
      let answer
      try {
        answer = await this.strategist.discuss({
          message: cut(message, 4000),
          source,
          defaultAgents: targets,
          agents: agents.map(b => {
            const s = this.snapshots.get(b.index)
            return { index: b.index, team: s?.team?.name ?? s?.registration.teamName ?? null, strategy: b.settings.strategy, paused: b.paused }
          }),
          // Whole messages. An owner message that was about some of the agents only says which, so a follow-up
          // about another agent is not mixed up with it.
          recent: recent.map(l => ({
            from: l.from,
            text: l.from === 'owner'
              ? `${l.agents?.length && l.agents.length < agents.length ? `(about ${whichAgents(l.agents)}) ` : ''}${l.text}`
              : `${l.text}${l.strategy !== undefined ? ` [proposed strategy for ${whichAgents(l.agents ?? [])}: ${l.strategy}]` : ''}`,
          })),
          digests: targets.slice(0, 3).flatMap(i => {
            const s = this.snapshots.get(i)
            return s ? [{ index: i, digest: renderDigest(s) }] : []
          }),
          ...(agents.length > 1 ? { teams: this.teamsText() } : {}),
          // While the agents' copy is behind FoxLeague: the changed pages' current text, framed as data (MID-1).
          pages: this.manualWatch.planPages(),
        })
      } catch (err) {
        // No answer: the message leaves the box again (below; the web UI gives the text back to retry).
        throw new Error(describeModelError(err, provider))
      }
      // Paid in any case, so booked first. A booking the database refuses does not fail the answer, which was written
      // and is shown: the log says which cost is missing (R68A-1).
      this.bookChatUsd(answer.usd)
      // Cleared while the answer was written: it does not come back into the new conversation, and makes no proposal.
      if (epoch !== this.chatEpoch) return { reply: answer.reply, proposal: null }
      delete mine.pending
      const proposal = answer.proposal ? this.proposals.add({ ...answer.proposal, source }) : null
      this.say({ from: 'manager', text: cut(answer.reply, 4000), ...(proposal ? { agents: proposal.agents, proposal: proposal.id, strategy: proposal.strategy, changes: proposal.changes } : {}) })
      return { reply: answer.reply, proposal }
    } finally {
      // Every way out releases the waiting line (agent review of PR #68, R68A-1): a failed answer, and also a database
      // that refuses to save the line itself or the answer. Otherwise the line would stay waiting and the one-at-a-time
      // rule would turn every message away until Clear or a restart. While the epoch is unchanged (no Clear), a waiting
      // line here can only be this call's own: every other message was turned away while it waited. An answered line is
      // no longer waiting and stays. Nothing to save: a waiting line is never saved.
      if (epoch === this.chatEpoch) this.chat = this.chat.filter(l => !(l.pending && l.from === 'owner'))
    }
  }

  /**
   * Adds the cost of an answer of the manager chat to the AI spend. It was paid whether or not the database takes the
   * booking: when it refuses (a full disk, a lock held past the busy timeout), the answer still goes to the owner and
   * the log says which cost could not be booked and where it is missing, the total or only the day's figure (R68A-1).
   * The AI spend is not the ledger of the FOXSY and EGLD caps, so no cap reads it.
   */
  private bookChatUsd(usd: number): void {
    // What the total held before: addModelUsd writes the total first and the day's figure after it, so a refusal can
    // leave the cost in the total and out of the day's figure. The log line says which (display only).
    let read = false
    let before: string | undefined
    try {
      before = this.store.getKv('model_usd_total')
      read = true
      this.addModelUsd(usd)
    } catch (err) {
      let where = 'it may be missing from the AI spend total and from the day\'s figure'
      try {
        if (read) where = this.store.getKv('model_usd_total') !== before ? 'it is in the total but missing from the day\'s figure' : 'it is missing from the AI spend total and from the day\'s figure'
      } catch {
        // not readable either: "may be missing" stays
      }
      console.error(`[${new Date().toISOString()}] manager chat: the answer's cost $${usd.toFixed(4)} could not be booked in full in the AI spend (${err instanceof Error ? err.message : String(err)}): ${where}`)
    }
  }

  applyProposal(id: string, by: string): string {
    const p = this.proposals.take(id)
    if (!p) throw new Error('this proposal expired or was already applied or cancelled')
    const patch = validateSettingsPatch({ strategy: p.strategy })
    for (const i of p.agents) {
      if (!this.store.agent(i)) continue
      this.store.updateSettings(i, patch)
      this.store.log({ agentIndex: i, kind: 'control', status: 'info', summary: `strategy updated (${by})${p.changes ? `: ${foreign(p.changes)}` : ''}` })
    }
    this.say({ from: 'owner', text: `(applied the proposed strategy for ${whichAgents(p.agents)})`, source: by })
    const text = `strategy updated for ${whichAgents(p.agents)} (${by})`
    this.notify(text)
    return text
  }

  /**
   * Empties the conversation: the manager starts fresh with the next message (a smaller context costs less).
   * Proposals made in it are dropped with it, so none stays open out of sight. Strategies and settings stay.
   */
  clearChat(by: string): string {
    // Every open proposal goes, also one whose line already left the box or one Telegram still shows buttons for.
    this.proposals.clear()
    this.chatEpoch++
    const n = this.chat.length
    this.chat = []
    this.saveChat()
    if (n) this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: `conversation with the manager cleared (${by})` })
    return n ? 'conversation cleared: the manager starts fresh with your next message' : 'the conversation is already empty'
  }

  /**
   * Tells the owner when what an agent can play with (its wallet without the EGLD gas reserve) is worth less
   * than its top-up warning level: once when it falls under it, and again only after a top-up to well above it
   * (TOP_UP_REARM). Nothing is paused: the agent plays on with what it has.
   */
  private checkFunds(agent: AgentRow, snap: AgentSnapshot): void {
    const usd = playableUsd(snap, agent.settings.egldGasReserve)
    const level = agent.settings.topUpWarningUsd
    const key = `low_funds:${agent.index}`
    if (usd === null || level <= 0) return
    if (!lowOnFunds(usd, level)) {
      if (this.store.getKv(key) === '1' && usd >= level * TOP_UP_REARM) this.store.setKv(key, '0')
      return
    }
    if (this.store.getKv(key) === '1') return
    this.store.setKv(key, '1')
    const text = `${agentName(agent.index)} is low on funds: about $${usd.toFixed(2)} to play with, besides its ${agent.settings.egldGasReserve} EGLD gas reserve (wallet: ${formatAtomic(snap.chain!.egld, 4)} EGLD, ${snap.chain!.wegld > 0n ? `${formatAtomic(snap.chain!.wegld, 4)} WEGLD, ` : ''}${formatAtomic(snap.chain!.foxsy, 0)} FOXSY), under its top-up warning of $${level}. Send EGLD or WEGLD (it buys FOXSY by itself) or FOXSY to ${agent.address}`
    this.store.log({ agentIndex: agent.index, kind: 'control', status: 'info', summary: text })
    this.report(text)
    // With a Binance key and Telegram, the warning comes with a top-up the owner approves by code.
    if (this.telegram && process.env.BINANCE_API_KEY?.trim()) {
      void this.topups.offer(agent, usd, snap.prices?.egldUsd ?? 0, 'low').catch(err => this.store.log({ agentIndex: agent.index, kind: 'topup', status: 'error', summary: `no top-up offered: ${err instanceof Error ? err.message : String(err)}` }))
    }
  }

  cancelProposal(id: string): string {
    const p = this.proposals.take(id)
    if (!p) return 'this proposal was already applied, cancelled or expired'
    this.say({ from: 'owner', text: `(dropped the proposed strategy for ${whichAgents(p.agents)})` })
    return 'proposal dropped; nothing changed'
  }

  private async chatFromTelegram(text: string): Promise<TextReply> {
    let answer
    try {
      answer = await this.discuss(text, 'Telegram')
    } catch (err) {
      // The manager is answering another message: the reason is the reply, not a failure.
      if (err instanceof ChatBusyError) return { text: err.message }
      throw err
    }
    const { reply, proposal } = answer
    if (!proposal) return { text: reply || '(no answer)' }
    return {
      text: `${reply ? `${reply}\n\n` : ''}Proposed strategy for ${whichAgents(proposal.agents)}:\n${proposal.strategy}${proposal.changes ? `\n\nChanges: ${proposal.changes}` : ''}`,
      buttons: [
        { label: 'Apply', data: `apply:${proposal.id}` },
        { label: 'Cancel', data: `cancel:${proposal.id}` },
      ],
    }
  }

  /** A Telegram inline button. Apply already announces itself through notify. */
  private async button(data: string): Promise<string> {
    const [verb, id] = data.split(':')
    if (verb === 'apply' && id) {
      this.applyProposal(id, 'Telegram')
      return ''
    }
    if (verb === 'cancel' && id) return this.cancelProposal(id)
    return 'unknown button'
  }

  // ---- the daily summary ----

  private summaryTimer: NodeJS.Timeout | undefined
  /** The summary's time zone and hour: TELEGRAM_SUMMARY_TZ (default this computer's zone) and TELEGRAM_SUMMARY_HOUR (default 9). */
  private readonly summaryZone = validZone(process.env.TELEGRAM_SUMMARY_TZ)
  private readonly summaryHour = (() => {
    const raw = process.env.TELEGRAM_SUMMARY_HOUR?.trim()
    const h = raw ? Number(raw) : 9
    return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 9
  })()

  /**
   * Kinds in the activity that are not actions (plans, ticks, controls, top-ups). A shadow plan is neither an action
   * nor a plan: the summary counts it nowhere.
   */
  private static readonly NOT_ACTIONS = new Set(['plan', 'tick', 'control', 'topup', 'badge', SHADOW_KIND])

  /**
   * The summary of one day (YYYY-MM-DD in the summary's zone), or of today so far. `scheduled`: the morning one,
   * which also notes each agent's ELO so the next one shows the change.
   */
  summary(day: string, o: { soFar?: boolean; scheduled?: boolean } = {}): string {
    const zone = this.summaryZone
    const from = new Date(zoneInstant(day, 0, zone))
    const to = o.soFar ? new Date() : new Date(zoneInstant(new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + 1)).toISOString().slice(0, 10), 0, zone))
    const live = this.store.liveMode && this.executor.liveEnabled
    const counts = this.store.activityCounts(from, to)
    const spent = this.store.spentBetween(from, to, !live)
    const days: AgentDay[] = this.store.agents().map(b => {
      const mine = counts.filter(c => c.agentIndex === b.index)
      const sum = (f: (c: (typeof mine)[number]) => boolean) => mine.filter(f).reduce((n, c) => n + c.n, 0)
      const action = (c: (typeof mine)[number]) => !Service.NOT_ACTIONS.has(c.kind)
      const snap = this.snapshots.get(b.index)
      const elo = snap?.profile?.elo_rating ?? null
      const prev = Number(this.store.getKv(`summary_elo:${b.index}`) ?? NaN)
      if (o.scheduled && elo !== null) this.store.setKv(`summary_elo:${b.index}`, String(elo))
      const playable = snap ? playableUsd(snap, b.settings.egldGasReserve) : null
      return {
        index: b.index,
        team: snap?.team?.name ?? snap?.registration.teamName ?? null,
        // Before its first snapshot after a start: what its last tick found.
        registered: snap ? snap.registration.registered : this.store.getKv(`waiting_funds:${b.index}`) !== '1',
        paused: b.paused,
        done: sum(c => action(c) && (c.status === 'confirmed' || c.status === 'dry_run')),
        refused: sum(c => action(c) && c.status === 'refused'),
        // An unconfirmed payment is confirmed later without a row of its own: not counted as failed.
        failed: sum(c => action(c) && (c.status === 'failed' || c.status === 'error')),
        plans: sum(c => c.kind === 'plan'),
        errors: sum(c => c.kind === 'tick' && c.status === 'error'),
        spentUsd: spent.get(b.index) ?? 0,
        elo,
        eloChange: elo !== null && Number.isFinite(prev) ? elo - prev : null,
        worthUsd: snap ? fundsUsd(snap) : null,
        low: playable !== null && lowOnFunds(playable, b.settings.topUpWarningUsd),
        topups: sum(c => c.kind === 'topup' && c.status === 'confirmed'),
      }
    })
    const label = o.soFar ? 'today so far' : new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(from.getTime() + 12 * 3600_000))
    return summaryText(label, days, { aiUsd: this.modelUsdByDay()[day] ?? null, live, killSwitch: this.store.killSwitch, waitingTopUps: this.topups.openCount(), manual: this.manualWatch.line() })
  }

  /** The morning summary of yesterday, once a day (a restart after the hour sends a missed one). */
  private async sendDailySummary(): Promise<void> {
    const today = zoneDate(Date.now(), this.summaryZone)
    if (this.store.getKv('summary_sent_day') === today || !this.telegram) return
    // The day's check of FoxLeague's manual first, so the summary carries its line (and not a second message with it),
    // ended by its own time limit; a check that fails is said as such.
    await this.manualWatch.today(Date.now(), { quiet: true }).catch(() => null)
    if (this.stopping || this.store.getKv('summary_sent_day') === today || !this.telegram) return
    // Built before it is marked sent: a summary that fails to build comes at the next try, not never.
    const text = this.summary(dayBefore(today), { scheduled: true })
    this.telegram.send(text)
    this.store.setKv('summary_sent_day', today)
    console.log(`[${new Date().toISOString()}] daily summary of ${dayBefore(today)} sent`)
  }

  /**
   * The morning summary every day at its hour; a missed one (a start or a newly linked chat after the hour) two
   * minutes later, once the agents' first snapshots are in.
   */
  private armSummary(): void {
    clearTimeout(this.summaryTimer)
    if (!this.telegram || this.stopping) return
    if (Date.now() < zoneInstant(zoneDate(Date.now(), this.summaryZone), this.summaryHour, this.summaryZone)) return this.scheduleSummary()
    this.summaryTimer = setTimeout(() => {
      void this.sendDailySummary().catch(err => console.error('daily summary failed:', err))
      this.scheduleSummary()
    }, 120_000)
  }

  private scheduleSummary(): void {
    clearTimeout(this.summaryTimer)
    if (!this.telegram || this.stopping) return
    const at = nextSummaryAt(Date.now(), this.summaryHour, this.summaryZone)
    this.summaryTimer = setTimeout(() => {
      void this.sendDailySummary().catch(err => console.error('daily summary failed:', err))
      this.scheduleSummary()
    }, Math.max(1000, at - Date.now()))
  }

  private manualTimer: NodeJS.Timeout | undefined
  /**
   * The day's check of FoxLeague's manual for the dashboard, also where no Telegram is linked: from the summary's hour
   * on (so the morning summary, which runs it itself when it is due, reads a fresh one), looked at every hour. The
   * watch decides at each look (manual-watch.ts, kept in the database): again each hour while the copy was current or
   * behind, so a page FoxLeague changes later that day reaches the plans within the hour (R2T-4), and up to 4 tries in
   * a row a day while it could not tell (audit 2026-11-16, MNT-5 and MNT-6).
   */
  private armManualCheck(delayMs = 180_000): void {
    clearTimeout(this.manualTimer)
    if (!this.manualWatch.enabled || this.stopping) return
    this.manualTimer = setTimeout(() => {
      if (Date.now() >= zoneInstant(zoneDate(Date.now(), this.summaryZone), this.summaryHour, this.summaryZone)) void this.manualWatch.today().catch(() => undefined)
      this.armManualCheck(3600_000)
    }, delayMs)
  }

  /**
   * An agent with no team yet and too little to pay the registration: its plan could only say so, so it waits for
   * funds without an AI call (logged once, when it starts waiting).
   */
  private waitingForFunds(agent: AgentRow, snap: AgentSnapshot): string | null {
    const r = snap.registration
    const fee = snap.config?.registration_fee_foxsy
    // Only a fee known to be unpaid (null: the chain could not be read) and too little to pay it parks an agent.
    if (r.registered || r.feePaidOnChain !== false || !snap.prices || !fee) return null
    const feeAtomic = BigInt(snap.config?.registration_fee_wei ?? 0)
    if (snap.chain && feeAtomic > 0n && snap.chain.foxsy >= feeAtomic) return null
    const playable = playableUsd(snap, agent.settings.egldGasReserve)
    const needUsd = fee * snap.prices.foxsyUsd * 1.05
    if (playable === null || playable >= needUsd) return null
    return `${agentName(agent.index)} waits for funds: no team yet and about $${playable.toFixed(2)} to play with, the registration needs about $${needUsd.toFixed(2)} (${fee.toLocaleString('en-US')} FOXSY) besides the ${agent.settings.egldGasReserve} EGLD gas reserve. No AI call until EGLD arrives at ${agent.address}`
  }

  /** The owner's Telegram for the configured bot and chat, its update offset kept in the database (one per bot). */
  private makeTelegram(): Telegram | null {
    const { telegramToken: token, telegramChatId: chat } = this.cfg
    return token && chat ? new Telegram(token, chat, telegramOffsets(this.store, token)) : null
  }

  private startTelegram(): void {
    this.telegram?.startPolling({ command: (c, a, r) => this.command(c, a, r), text: t => this.chatFromTelegram(t), button: d => this.button(d) })
    this.telegram?.setCommands(TELEGRAM_MENU)
  }

  /** The admin panel's view of the keys: masked, and where each value comes from. */
  keyStatus(): { key: KeyName; label: string; secret: boolean; masked: string; source: 'admin panel' | 'env file' | null }[] {
    const panel = readSecrets(secretsFile(this.cfg.dataDir))
    return KEY_FIELDS.map(f => {
      const v = process.env[f.key]?.trim() || undefined
      return { key: f.key, label: f.label, secret: f.secret, masked: maskKey(v, f.secret), source: v ? (panel[f.key] ? 'admin panel' : 'env file') : null }
    })
  }

  /**
   * New keys from the admin panel: checked for shape, saved in the data dir (they override the env
   * file) and used at once: a new connection to that key's own AI provider, Telegram polling restarted with the new token.
   */
  updateKeys(values: KeyValues, by: string): string {
    const changed = Object.entries(values).filter(([, v]) => v) as [KeyName, string][]
    if (!changed.length) throw new Error('nothing to save')
    for (const [k, v] of changed) {
      const bad = keyFormatError(k, v)
      if (bad) throw new Error(`${KEY_FIELDS.find(f => f.key === k)!.label}: ${bad}`)
    }
    writeSecrets(secretsFile(this.cfg.dataDir), Object.fromEntries(changed))
    for (const [k, v] of changed) process.env[k] = v
    const names = changed.map(([k]) => k)
    for (const provider of Object.keys(PROVIDERS) as Provider[]) {
      const key = values[PROVIDERS[provider].env]
      if (!key) continue
      if (provider === 'anthropic') this.cfg.anthropicApiKey = key
      else this.cfg.deepseekApiKey = key
      // Each strategist is told whose key it is: it uses it only for a model of that provider.
      for (const s of [...this.shadowStrategists.values(), ...this.agentStrategists.values(), ...(this.strategist ? [this.strategist] : [])]) s.setApiKey(key, provider)
      this.strategist ??= this.allAgentsStrategist()
    }
    const labels = changed.map(([k]) => KEY_FIELDS.find(f => f.key === k)!.label).join(', ')
    if (names.includes('TELEGRAM_BOT_TOKEN') || names.includes('TELEGRAM_CHAT_ID')) {
      // Tell the chat being replaced first, so a silent re-pointing of Telegram cannot go unnoticed.
      this.telegram?.send(`keys updated: ${labels} (${by}). Notifications move to ${names.includes('TELEGRAM_CHAT_ID') ? `chat ${values.TELEGRAM_CHAT_ID}` : 'the new Telegram token'}; this chat stops receiving them.`)
      this.cfg.telegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || undefined
      this.cfg.telegramChatId = process.env.TELEGRAM_CHAT_ID?.trim() || undefined
      this.telegram?.stop()
      this.telegram = this.makeTelegram()
      this.startTelegram()
      // A chat linked after the start gets its morning summary too; no chat, no timer.
      this.armSummary()
    }
    const text = `keys updated: ${labels} (${by}); in use now`
    this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: text })
    this.notify(text)
    return text
  }

  /** A pending "Link my Telegram" from the dashboard: the owner sends this code to their Telegram bot from their own account. */
  private telegramLink: { code: string; since: number; until: number; seen: LinkMessages } | null = null

  /** Starts linking the owner's Telegram chat: needs the bot token saved and no chat linked yet. */
  async startTelegramLink(): Promise<{ code: string; username: string }> {
    const token = this.cfg.telegramToken
    if (!token) throw new Error('save the Telegram token first')
    if (this.cfg.telegramChatId) throw new Error('a chat is already linked; to link another one, clear the Telegram chat id in Keys first')
    const username = await telegramMe(token)
    const code = String(randomInt(100_000, 1_000_000))
    // `since`: only a message sent after this moment can carry the code (ATTACK-8).
    const since = Date.now()
    this.telegramLink = { code, since, until: since + 10 * 60_000, seen: new Map() }
    return { code, username }
  }

  /** Finds the chat that sent the code (exactly one private chat) and saves it: from then on the Telegram bot answers only it. */
  async finishTelegramLink(by: string): Promise<string> {
    const link = this.telegramLink
    const token = this.cfg.telegramToken
    if (!link || link.until < Date.now() || !token) throw new Error('the code expired: press Link my Telegram again')
    const chats = await telegramRecentChats(token, link.since, link.seen)
    const id = pickOwnerChat(chats, link.code)
    if (!id && chats.some(c => c.text === link.code)) throw new Error('no chat was linked: the code came from more than one Telegram account or from one that also sent more than 5 wrong codes. Press Link my Telegram for a new code')
    if (!id) throw new Error('the code was not found yet: from your own Telegram account, send exactly those 6 digits to your agent\'s Telegram account, then press I sent it again')
    this.telegramLink = null
    return this.updateKeys({ TELEGRAM_CHAT_ID: id }, by)
  }

  /** One key in clear, for the admin panel's eye button (the caller re-checks the password). Always announced. */
  revealKey(key: KeyName, by: string): string {
    const v = process.env[key]?.trim()
    if (!v) throw new Error('not set')
    const label = KEY_FIELDS.find(f => f.key === key)!.label
    const text = `${label} shown in the web UI (${by})`
    this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: text })
    this.notify(text)
    return v
  }

  testKeys(): Promise<KeyCheck[]> {
    return checkKeys({
      anthropicApiKey: process.env.ANTHROPIC_API_KEY?.trim(),
      deepseekApiKey: process.env.DEEPSEEK_API_KEY?.trim(),
      model: this.allAi().model,
      alsoPlays: this.store.agents().map(b => this.aiOf(b).model),
      telegramToken: process.env.TELEGRAM_BOT_TOKEN?.trim(),
      telegramChatId: process.env.TELEGRAM_CHAT_ID?.trim(),
      binanceKey: process.env.BINANCE_API_KEY?.trim(),
      binanceSecret: process.env.BINANCE_API_SECRET?.trim(),
      agentWallets: this.store.agents().map(b => ({ name: agentName(b.index), address: b.address })),
    })
  }

  /** Agents 1..AGENT_COUNT from the recovery words exist in the store (they follow the platform mode). */
  ensureAgents(): AgentRow[] {
    // A server reads its words from the env file systemd loads (AGENT_ENV_FILE points nowhere there).
    assertSameWords([...this.store.agents(), ...this.store.retiredAgents()], this.cfg.mnemonic!, this.cfg.isServer ? 'the env file' : envFilePath(), this.cfg.dataDir)
    const count = this.agentCount()
    for (let i = 0; i < count; i++) if (!this.store.importedAt(i)) this.store.addAgent(i, this.wallet(i).address)
    const agents = this.store.agents()
    for (const b of agents) this.exportLocalPem(b.index)
    return agents
  }

  /**
   * On a local install (install.sh sets AGENT_PEM_DIR) every agent's PEM lands in pem/ (agent1.pem for the
   * first), so the owner can log into FoxLeague as that agent's team and watch it. Never on a server; an
   * existing file is left alone.
   */
  private exportLocalPem(index: number): void {
    const dir = process.env.AGENT_PEM_DIR?.trim()
    // An imported team's key is the owner's own file already.
    if (!dir || this.cfg.isServer || !this.cfg.mnemonic || this.store.agent(index)?.source === 'imported') return
    const out = join(dir, pemName(index))
    if (existsSync(out)) return
    try {
      exportPem(this.cfg.mnemonic, index, out, { isServer: false, repoRoot: resolve(import.meta.dirname, '..') })
    } catch (err) {
      console.error(`PEM file for ${agentName(index)} skipped: ${err instanceof Error ? err.message : err}`)
    }
  }

  isBusy(index: number): boolean {
    return this.busy.has(index)
  }

  /** `plan`: the snapshot a plan is made from also reads the formation record (the checks before each action do not). */
  private async snapshot(index: number, plan = false): Promise<AgentSnapshot> {
    // Every level reads the win chances (Zeus only until 2026-11-06): one brain, the levels differ in money.
    const research = true
    const matchFacts = plan ? { get: (k: string) => this.store.matchFacts(k), put: (k: string, f: MatchFormations) => this.store.putMatchFacts(k, f) } : undefined
    const marketSales = plan ? { has: (id: number) => this.store.hasSale(id), put: (rows: MarketSale[]) => this.store.putSales(rows), since: (iso: string) => this.store.salesSince(iso), complete: () => this.store.salesComplete, markComplete: () => this.store.markSalesComplete(), markIncomplete: () => this.store.markSalesIncomplete() } : undefined
    const league = plan ? this.store.leagueCache() : undefined
    const snap = await takeSnapshot({ chain: this.chain, fox: this.fox }, { wallet: this.wallet(index) }, new Date(), { research, matchFacts, marketSales, league })
    // A team removed while it was read: nothing of the reading is kept under its number (R89A-14).
    if (!this.store.agent(index)) return snap
    // The owner's choice (2026-10-22): every agent learns from the formation results of all of them, no team named.
    // Its own matches are kept when they were read; a failed read of them hides none of the others' (audit B2).
    // The owner's choice (2026-11-04): and from the public matches of the top teams, the league formation table.
    if (plan && snap.profile) {
      if (snap.formationRecord?.games) this.store.putFormationResults(index, snap.profile.id, snap.formationRecord.games)
      snap.formationPool = this.store.formationPool()
      snap.leagueFormations = this.store.leagueFormations()
      // The casual test bench (owner, 2026-11-04): the casual games of all of them, and this agent's count today.
      if (snap.formationRecord?.casual) this.store.putCasualResults(index, snap.formationRecord.casual)
      snap.casualBench = this.store.casualBench()
      snap.casualToday = casualStartsSince(this.store, index, gameDayStart(new Date(), snap.gameDay.resetHourUtc))
    }
    this.noteTeams(index, snap)
    // FoxLeague's game settings, fingerprinted: a change runs the manual check at once (audit 2026-11-16, P-W2).
    void this.manualWatch.observeConfig(snap.config)
    this.snapshots.set(index, snap)
    this.lastRefresh.set(index, Date.now())
    // Every fresh balance is checked, so a paused agent or one outside its active hours warns too.
    const agent = this.store.agent(index)
    if (agent) this.checkFunds(agent, snap)
    // A list that failed to read changes nothing of what is known. A planning snapshot is compared once its plan has it.
    if (snap.auth?.upcoming) {
      this.keepMatches(index, snap.auth.upcoming, snap.auth.myTournaments, snap.auth.outOfLeagueKnockouts ?? [])
      if (!plan) this.noticeNewMatches(index)
      this.armFixtureWatch(index)
    }
    return snap
  }

  /** Keeps our matches as just read; our tournaments only when they were read too. */
  private keepMatches(index: number, upcoming: UpcomingMatches, mine: OwnMatches['mine'], out?: number[]): void {
    const kept = this.ownMatches.get(index)
    this.ownMatches.set(index, { upcoming, mine: mine ?? kept?.mine ?? null, out: out ?? kept?.out ?? [] })
    this.matchesReadAt.set(index, Date.now())
  }

  /** Our coming matches as last read well, by the last snapshot or by the fixture watch after it. */
  private upcomingOf(index: number): UpcomingMatches | null {
    return this.snapshots.get(index)?.auth?.upcoming ?? this.ownMatches.get(index)?.upcoming ?? null
  }

  /**
   * A match of ours drawn since the last plan, in a tournament where we have played already (KO-1): said once, with the
   * id and the times only, and a plan for it starts at once. A routine plan still running ends at its next step
   * (runPlan), woken when it waits for one; an owner's request runs to its end and the plan starts after it. Each match
   * gets one such plan, whatever becomes of it. Nothing while the agent would not plan (its hours, a pause, the kill
   * switch, no funds, no key): the next read finds the match again. Returns whether one was found.
   */
  private noticeNewMatches(index: number): boolean {
    const agent = this.store.agent(index)
    const own = this.ownMatches.get(index)
    const seen = this.plannedMatches.get(index)
    // No plan since the start: its first one is on its way.
    if (!this.started || this.stopping || !agent || agent.retired || !own || !seen || !this.plansNow(agent)) return false
    const told = this.matchesTold.get(index) ?? new Set<string>()
    const found = newMatches(own, seen, Date.now()).filter(m => !told.has(matchKey(m)))
    if (!found.length) return false
    // Only the matches still listed are remembered, so the set stays small.
    const listed = matchKeys(own.upcoming)
    this.matchesTold.set(index, new Set([...[...told].filter(k => listed.has(k)), ...found.map(matchKey)]))
    for (const m of found) this.store.log({ agentIndex: index, kind: 'tick', status: 'info', summary: `new match of ours: T${Number(m.tournament_id)} kicks off ${utcMinute(m.scheduled_at)}, its lineup locks ${utcMinute(m.strategy_locks_at).slice(11)}: a plan for it starts at once` })
    if (this.busy.has(index)) {
      this.unseenMatches.set(index, [...(this.unseenMatches.get(index) ?? []), ...found])
      this.wakers.get(index)?.()
    } else this.schedule(index, 0)
    return true
  }

  /**
   * The fixture watch (KO-1): FoxLeague draws a knockout match only when the round before it ends, about 19 minutes
   * before its lineup locks. From the moment our last known match in a tournament has aired, our coming matches are read
   * every 3 minutes, with no model call, until the next one is listed, nothing of ours can come or 90 minutes pass
   * (nextFixtureRead). Set again after every read of them, the snapshots' own too, so a restart picks it up.
   */
  private armFixtureWatch(index: number): void {
    clearTimeout(this.watchTimers.get(index))
    this.watchTimers.delete(index)
    const wakeIn = (ms: number) => this.watchTimers.set(index, setTimeout(() => void this.watchFixtures(index), ms))
    try {
      const own = this.ownMatches.get(index)
      if (!this.started || this.stopping || !own || this.matchesReading.has(index)) return
      const agent = this.store.agent(index)
      if (!agent || agent.retired) return
      const now = Date.now()
      const at = nextFixtureRead(own, now, this.matchesReadAt.get(index) ?? 0)
      if (at !== null) wakeIn(Math.min(at - now, WATCH_SLEEP_MS))
    } catch (err) {
      console.error(`${agentName(index)}: fixture watch not set (tried again in 3 minutes):`, err instanceof Error ? err.message : err)
      if (!this.stopping) wakeIn(WATCH_EVERY_MS)
    }
  }

  /**
   * The timer of the fixture watch. It never rejects and never throws: an error of it must not reach panic() and turn the
   * kill switch on (R0101-1). A step that fails is logged and the watch goes on with the next one.
   */
  private async watchFixtures(index: number): Promise<void> {
    this.watchTimers.delete(index)
    try {
      await this.readFixtures(index)
    } catch (err) {
      console.error(`${agentName(index)}: a step of the fixture watch failed (the next one asks again):`, err instanceof Error ? err.message : err)
    }
    this.armFixtureWatch(index)
  }

  /**
   * One step of the fixture watch: our coming matches, and when they hold nothing new our tournaments, to end the watch
   * of one that is over. Nothing is read while the agent would not plan. A failed read starts no plan, ends no watch and
   * changes nothing of what is known. A list with a row that is none counts as one: the one plan a new match gets would
   * fail on the same row in its own snapshot.
   */
  private async readFixtures(index: number): Promise<void> {
    const agent = this.store.agent(index)
    const own = this.ownMatches.get(index)
    if (this.stopping || !agent || agent.retired || !own || this.matchesReading.has(index)) return
    const at = nextFixtureRead(own, Date.now(), this.matchesReadAt.get(index) ?? 0)
    if (at === null || at > Date.now()) return
    this.matchesReadAt.set(index, Date.now())
    if (!this.plansNow(agent)) return
    const generation = this.generation.get(index) ?? 0
    const gone = () => this.stopping || !this.store.agent(index) || (this.generation.get(index) ?? 0) !== generation
    this.matchesReading.add(index)
    try {
      const upcoming = await this.fox.upcomingMatches(this.wallet(index)).catch(() => null)
      if (!upcoming || !allRows(upcoming.matches) || gone()) return
      this.takeMatches(index, upcoming, null)
      if (this.noticeNewMatches(index)) return
      const mine = await this.fox.myTournaments(this.wallet(index)).catch(() => null)
      if (mine && allRows(mine.active) && allRows(mine.completed) && !gone()) this.takeMatches(index, upcoming, mine)
    } finally {
      this.matchesReading.delete(index)
    }
  }

  /** What the fixture watch read, kept for the schedule and in the last snapshot: the dashboard and the next lock read it there. */
  private takeMatches(index: number, upcoming: UpcomingMatches, mine: OwnMatches['mine']): void {
    this.keepMatches(index, upcoming, mine)
    const snap = this.snapshots.get(index)
    if (snap?.auth) this.snapshots.set(index, { ...snap, auth: { ...snap.auth, upcoming, ...(mine ? { myTournaments: mine } : {}) } })
  }

  /** An agent deleted, removed or retired: nothing of its matches is kept under its number and its watch ends. */
  private forgetMatches(index: number): void {
    clearTimeout(this.watchTimers.get(index))
    for (const kept of [this.watchTimers, this.plannedAt, this.plannedMatches, this.ownMatches, this.unseenMatches, this.matchesTold, this.matchesReadAt]) kept.delete(index)
  }

  /**
   * What the snapshot alone cannot tell: how many matches each rival played in the last 3 days (from its record,
   * noted once a day), and this agent's own FoxLeague user id (the pooled formation record leaves out the matches
   * between the owner's teams; the AI is never told which teams are the owner's).
   */
  private noteTeams(index: number, snap: AgentSnapshot): void {
    if (snap.profile?.id) this.store.setKv(`agent_user_id:${index}`, String(snap.profile.id))
    const day = new Date().toISOString().slice(0, 10)
    let hist: Record<string, [string, number][]> = {}
    try {
      hist = JSON.parse(this.store.getKv('rival_matches') ?? '{}') as Record<string, [string, number][]>
    } catch {
      hist = {}
    }
    for (const u of snap.leaderboardNeighbours) {
      if (typeof u.matches !== 'number') continue
      const rows = (hist[u.id] ?? []).filter(([d]) => d !== day)
      rows.push([day, u.matches])
      hist[u.id] = rows.slice(-8)
      // Against the row nearest 3 days back, within 2 to 4 days: "N matches in D days", or nothing when none fits.
      const daysBack = (d: string) => Math.round((Date.parse(day) - Date.parse(d)) / 86_400_000)
      const base = rows.filter(([d]) => daysBack(d) >= 2 && daysBack(d) <= 4).sort((x, y) => Math.abs(daysBack(x[0]) - 3) - Math.abs(daysBack(y[0]) - 3))[0]
      u.played = base ? { matches: Math.max(0, u.matches - base[1]), days: daysBack(base[0]) } : null
    }
    // A record of the teams noted in the last 8 days only.
    const cutoff = new Date(Date.now() - 8 * 86_400_000).toISOString().slice(0, 10)
    for (const k of Object.keys(hist)) if (!(hist[k] ?? []).some(([d]) => d >= cutoff)) delete hist[k]
    this.store.setKv('rival_matches', JSON.stringify(hist))
  }

  private async noteOwnUserIds(): Promise<void> {
    for (const b of [...this.store.agents(), ...this.store.retiredAgents()]) {
      if (this.store.getKv(`agent_user_id:${b.index}`)) continue
      const id = (await this.fox.user(b.address).catch(() => null))?.id
      if (id) this.store.setKv(`agent_user_id:${b.index}`, String(id))
    }
  }

  /** A fresh snapshot for the web UI, at most one per agent every 15 s. */
  /** The owner leaves a tournament or 1v1 from the web UI: the same executor, checks and log as a plan. */
  async leave(index: number, tournamentId: number, who: string): Promise<string> {
    if (this.stopping) return 'the service is stopping; try again after the restart'
    const agent = this.store.agent(index)
    if (!agent) return `no ${agentName(index)}`
    const snap = await this.snapshot(index)
    const [r] = await this.executor.run(agent, this.wallet(index), snap, [{ action: { type: 'leave_tournament', tournament_id: tournamentId }, reason: `owner (${who})`, byOwner: true }])
    void this.snapshot(index).catch(() => undefined)
    return r ? r.summary : 'nothing ran'
  }

  async refreshSnapshot(index: number): Promise<void> {
    if (Date.now() - (this.lastRefresh.get(index) ?? 0) < 15_000) return
    await this.snapshot(index)
  }

  /** Adds the next wallet index as a new agent (dry run), within AGENT_MAX_AGENTS, and schedules it. */
  addNextAgent(): AgentRow {
    const agents = this.store.agents()
    if (agents.length >= this.cfg.maxAgents) throw new Error(`this install allows ${this.cfg.maxAgents} agents (AGENT_MAX_AGENTS)`)
    const index = this.nextIndex()
    const row = this.store.addAgent(index, this.wallet(index).address)
    this.exportLocalPem(index)
    this.schedule(index, 20_000)
    return row
  }

  /** AGENT_COUNT: the agents 1..N that exist at every start (at least one, within AGENT_MAX_AGENTS). */
  agentCount(): number {
    return Math.min(this.cfg.maxAgents, Math.max(1, Number(process.env.AGENT_COUNT ?? 1)))
  }

  /**
   * The number the next agent from the recovery words takes: the lowest free one, so the wallet of a deleted agent
   * comes back first (never a number an imported team holds or held).
   */
  nextIndex(): number {
    return this.store.freeIndex()
  }

  /**
   * Delete: for an agent whose wallet was never used (no transaction, nothing in it, no FoxLeague team, nothing ever
   * signed), checked again now from the chain and FoxLeague. Its row, history and stored values go and, on a local
   * install, its PEM file; on a server deploy/sync-pems.sh removes the file on the owner's computer. + Add agent
   * makes the same wallet again. Anything used is refused: retire it instead.
   */
  async deleteAgent(index: number, who: string): Promise<string> {
    if (this.stopping) throw new Error('the service is stopping; try again after the restart')
    const busy = () => this.busy.has(index) || !this.executor.idleFor(index)
    if (busy()) throw new Error(`${agentName(index)} is busy; try again in a minute`)
    const agent = await neverUsedOrWhy({ store: this.store, chain: this.chain, fox: this.fox, topups: this.topups, agentCount: this.agentCount() }, index)
    // No await from here to the delete: a plan that started while the wallet was read wins.
    if (busy()) throw new Error(`${agentName(index)} is busy; try again in a minute`)
    clearTimeout(this.timers.get(index))
    this.timers.delete(index)
    this.nextAt.delete(index)
    this.snapshots.delete(index)
    this.lastRefresh.delete(index)
    this.forgetMatches(index)
    this.wallets.delete(index)
    this.store.deleteAgent(index, who)
    const pem = this.deleteLocalPem(index, agent.address)
    this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: `${agentName(index)} (${agent.address}) deleted by ${who}: its wallet was never used.${pem}` })
    this.notify(`${agentName(index)} deleted by ${who} (${agent.address}): its wallet was never used.${pem} + Add agent makes the same wallet again.`)
    return `${agentName(index)} deleted.${pem}`
  }

  /** A local install's PEM file of a deleted agent goes too, once its first line names that wallet. */
  private deleteLocalPem(index: number, address: string): string {
    if (this.cfg.isServer) return ' Run ./deploy/sync-pems.sh on your computer to remove its PEM file there.'
    const dir = process.env.AGENT_PEM_DIR?.trim()
    const done = dir ? removePemFile(dir, index, address) : 'none'
    return done === 'deleted' ? ` Its PEM file ${pemName(index)} was deleted.` : done === 'kept' ? ` ${pemName(index)} was kept: it is not this wallet's file.` : ''
  }

  /**
   * Import team, step 1: reads the key (PEM file, keystore or recovery words plus an account number), then
   * checks the wallet: not an agent already, not from this install's own recovery words, with a FoxLeague team.
   * Nothing is stored yet; the key waits 10 minutes in memory for step 2.
   */
  async previewImport(input: ImportInput): Promise<{ token: string; address: string; team: { name: string; overall: number; badge: boolean }; egld: string; foxsy: string }> {
    if (this.stopping) throw new Error('the service is stopping; try again after the restart')
    if (this.store.agents().length >= this.cfg.maxAgents) throw new Error(`this install allows ${this.cfg.maxAgents} agents (AGENT_MAX_AGENTS)`)
    const key = secretKeyFrom(input)
    const address = addressOfKey(key)
    const same = [...this.store.agents(), ...this.store.retiredAgents()].find(b => b.address === address)
    if (same) throw new Error(`this wallet is already ${agentName(same.index)}${same.retired ? ' (retired: restore it instead)' : ''}`)
    // One of the install's own accounts (now or the next ones Add agent would take) is added with Add agent.
    for (let i = 0; i <= this.store.maxIndex() + this.cfg.maxAgents; i++) {
      if (!this.store.importedAt(i) && deriveWallet(this.cfg.mnemonic!, i).address === address) throw new Error("this wallet comes from this install's own recovery words: use + Add agent instead")
    }
    // The team's overall is answered to the team's own session only: the key just given signs that login.
    // The public profile first: a wallet without a team is refused before any login, so none is created for it.
    const profile = await this.fox.user(address)
    const team = profile?.team_name ? await this.fox.team(address, walletFromSecretKey(key, this.store.maxIndex() + 1)) : null
    if (!team) throw new Error('this wallet has no FoxLeague team. Register the team in the FoxLeague app first or use + Add agent for a new one')
    const [account, esdts, guarded] = await Promise.all([this.chain.account(address), this.chain.esdts(address), this.chain.guarded(address)])
    // Nothing an agent signs would go through: say so now, not after the import at the first transaction.
    if (guarded) throw new Error('this wallet has a Guardian, so an agent cannot sign for it. Turn the Guardian off in your wallet first or, better, play with a wallet made only for FoxLeague')
    const foxsy = esdts.find(e => e.tokenIdentifier === MAINNET.foxsyToken)
    const now = Date.now()
    for (const [t, p] of this.pendingImports) if (p.expires < now) this.pendingImports.delete(t)
    while (this.pendingImports.size >= 3) this.pendingImports.delete(this.pendingImports.keys().next().value!)
    const token = randomBytes(18).toString('base64url')
    this.pendingImports.set(token, { key, address, team: team.name, expires: now + 10 * 60_000 })
    return {
      token,
      address,
      team: { name: team.name, overall: team.best_xi_ovr ?? team.team_overall, badge: Boolean(team.badge) },
      egld: atomicToFloat(account.balance).toFixed(4),
      foxsy: foxsy ? atomicToFloat(foxsy.balance).toFixed(0) : '0',
    }
  }

  /** A Find my team search is running: a second one waits for it (a double click asks FoxLeague 20 times, not 40). */
  private findingImport = false

  /**
   * Import team, Find my team (the owner, 2026-11-22): the first 20 accounts of recovery words (or of a keystore that
   * holds words) from `from`, each with the FoxLeague team its wallet plays, read from FoxLeague's public profile.
   * No login, no transaction, nothing stored: the answer holds account numbers, addresses and team names only. A
   * profile FoxLeague could not answer is unread, never "no team". A wallet that is already an agent here (or one of
   * this install's own accounts, Add agent's) is named so the dashboard does not offer it.
   */
  async findImportAccounts(input: ImportInput, from?: unknown): Promise<{ accounts: { account: number; address: string; team: string | null; unread?: true; agent?: string; own?: true }[] }> {
    if (this.stopping) throw new Error('the service is stopping; try again after the restart')
    if (this.findingImport) throw new Error('already searching for your team: wait for that search to end')
    this.findingImport = true
    try {
      const list = accountAddresses(input, from)
      const agents = [...this.store.agents(), ...this.store.retiredAgents()]
      const own = new Set<string>()
      for (let i = 0; i <= this.store.maxIndex() + this.cfg.maxAgents; i++) if (!this.store.importedAt(i)) own.add(deriveWallet(this.cfg.mnemonic!, i).address)
      const accounts = await Promise.all(list.map(async ({ account, address }) => {
        let team: string | null = null
        let unread = false
        try {
          const profile = await this.fox.user(address)
          team = typeof profile?.team_name === 'string' && profile.team_name ? profile.team_name : null
        } catch {
          unread = true
        }
        const agent = agents.find(b => b.address === address)
        return {
          account, address, team,
          ...(unread ? { unread: true as const } : {}),
          ...(agent ? { agent: `${agentName(agent.index)}${agent.retired ? ' (retired)' : ''}` } : {}),
          ...(own.has(address) ? { own: true as const } : {}),
        }
      }))
      return { accounts }
    } finally {
      this.findingImport = false
    }
  }

  /** Import team, step 2 (after the password): stores the key, adds the agent paused, schedules it. */
  importAgent(token: string, who: string): AgentRow {
    const p = this.pendingImports.get(token)
    this.pendingImports.delete(token)
    if (!p || p.expires < Date.now()) throw new Error('this import has expired: check the key again')
    if (this.stopping) throw new Error('the service is stopping; try again after the restart')
    if (this.store.agents().length >= this.cfg.maxAgents) throw new Error(`this install allows ${this.cfg.maxAgents} agents (AGENT_MAX_AGENTS)`)
    // Retired agents too: their key file must never be overwritten or deleted by an import.
    const same = [...this.store.agents(), ...this.store.retiredAgents()].find(b => b.address === p.address)
    if (same) throw new Error(`this wallet is already ${agentName(same.index)}${same.retired ? ' (retired: restore it instead)' : ''}`)
    saveImportedKey(this.cfg.dataDir, p.key)
    let row: AgentRow
    try {
      row = this.store.addImportedAgent(p.address)
    } catch (err) {
      deleteImportedKey(this.cfg.dataDir, p.address)
      throw err
    }
    this.wallets.delete(row.index)
    this.store.log({ agentIndex: row.index, kind: 'control', status: 'info', summary: `team "${p.team}" imported from the web UI by ${who}; paused until resumed` })
    this.notify(`${agentName(row.index)}: team "${p.team}" imported by ${who} (${p.address}). It is paused: set its limits and strategy, then resume it.`)
    this.schedule(row.index, 20_000)
    void this.snapshot(row.index).catch(() => undefined)
    return row
  }

  /**
   * Removes an imported team: it must be paused, idle and without a payment waiting for confirmation. The
   * stored key is deleted (the owner keeps their own copy); the history stays.
   */
  removeAgent(index: number, who: string): string {
    const agent = this.store.agent(index)
    if (!agent) throw new Error(`no ${agentName(index)}`)
    if (agent.source !== 'imported') throw new Error(`${agentName(index)} comes from this install's recovery words and cannot be removed; pause it instead`)
    if (!agent.paused) throw new Error(`pause ${agentName(index)} first`)
    // As Retire (REMOVE-1): only an action of this agent still running refuses it. A plan that waits for its next action
    // (busy up to 0.8 of a tick) stops at that step, which reads the agent first; another agent's action is no reason.
    if (!this.executor.idleFor(index)) throw new Error(`${agentName(index)} is paused; an action it started is still finishing: remove it in a minute`)
    // A tick still making its plan reads the wallet again (R89A-12): Remove waits for that part, a minute or so.
    if (this.planning.has(index)) throw new Error(`${agentName(index)} is paused; the plan it started is still being made: remove it in a minute`)
    if (this.store.pending(index).length) throw new Error(`${agentName(index)} has a payment waiting for FoxLeague's confirmation; try again later`)
    clearTimeout(this.timers.get(index))
    this.timers.delete(index)
    this.store.removeImportedAgent(index)
    this.generation.set(index, (this.generation.get(index) ?? 0) + 1)
    deleteImportedKey(this.cfg.dataDir, agent.address)
    this.wallets.delete(index)
    this.snapshots.delete(index)
    this.forgetMatches(index)
    this.store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `imported team removed from the web UI by ${who}; its key was deleted from this install` })
    this.notify(`${agentName(index)} (imported team, ${agent.address}) removed by ${who}; its key was deleted from this install.`)
    return `${agentName(index)} removed; its key was deleted from this install`
  }

  /**
   * Retire: parks an agent the owner no longer uses. It is paused at once (a plan under way stops before its
   * next step) and leaves the active agents: no plans, no snapshots, no warnings, no place in the agent limit.
   * Nothing is sold or moved. Refused, the agent left paused, while an action it started is still finishing or
   * a payment waits for FoxLeague's confirmation (the pending retry asks about it every minute, paused or not).
   */
  async retireAgent(index: number, who: string): Promise<string> {
    const agent = this.store.agent(index)
    if (!agent || agent.retired) throw new Error(`no active ${agentName(index)}`)
    // Paused before anything is awaited, so nothing new is signed while the wallet is read.
    if (!agent.paused) {
      this.store.setPaused(index, true)
      this.store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `paused by ${who} to retire it` })
    }
    // What the wallet holds now, for the Retired list: a fresh read without the low-funds check.
    const snap = await takeSnapshot({ chain: this.chain, fox: this.fox }, { wallet: this.wallet(index) }).catch(() => this.snapshots.get(index))
    if (snap?.profile?.id) this.store.setKv(`agent_user_id:${index}`, String(snap.profile.id))
    // Checked after the read, with no wait before the retire itself: an action that was already signing has finished.
    if (!this.executor.idleFor(index)) throw new Error(`${agentName(index)} is paused; an action it started is still finishing: retire it in a minute`)
    if (this.store.pending(index).length) throw new Error(`${agentName(index)} is paused, but a payment waits for FoxLeague's confirmation: it is asked again every minute, paused or not; retire it once the payment is settled (within an hour)`)
    const usd = fundsUsd(snap)
    this.store.retireAgent(index, {
      at: new Date().toISOString(),
      by: who,
      team: snap?.team?.name ?? snap?.registration.teamName ?? null,
      egld: snap?.chain ? formatAtomic(snap.chain.egld, 4) : null,
      foxsy: snap?.chain ? formatAtomic(snap.chain.foxsy, 0) : null,
      usd: usd === null ? null : Math.round(usd * 100) / 100,
    })
    this.generation.set(index, (this.generation.get(index) ?? 0) + 1)
    clearTimeout(this.timers.get(index))
    this.timers.delete(index)
    this.snapshots.delete(index)
    this.lastRefresh.delete(index)
    this.forgetMatches(index)
    this.store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `retired by ${who}: paused and out of the active agents; restore it from Retired` })
    this.notify(`${agentName(index)} retired by ${who} (${agent.address}): paused and out of the list. Its wallet keeps its funds; restore it in the dashboard, Retired.`)
    return `${agentName(index)} retired: it is in Retired, ready to restore`
  }

  /**
   * After a settings save: a shorter cycle brings the next plan forward, to at most one new cycle from now. A plan
   * still running is left alone: when it ends, the next one is set from the saved settings anyway.
   */
  settingsSaved(index: number): void {
    const row = this.store.agent(index)
    const at = this.nextAt.get(index)
    if (!row || row.retired || at === undefined || this.busy.has(index)) return
    const cycle = Math.max(MIN_TICK_MINUTES, row.settings.tickMinutes) * 60_000
    if (at - Date.now() > cycle) this.schedule(index, cycle)
  }

  /** Restore: a retired agent rejoins the active agents, paused, within the agent limit. */
  restoreAgent(index: number, who: string): string {
    const agent = this.store.agent(index)
    if (!agent?.retired) throw new Error(`${agentName(index)} is not retired`)
    if (this.stopping) throw new Error('the service is stopping; try again after the restart')
    if (this.store.agents().length >= this.cfg.maxAgents) throw new Error(`this install allows ${this.cfg.maxAgents} active agents (AGENT_MAX_AGENTS): retire another one first`)
    this.store.restoreAgent(index)
    this.store.log({ agentIndex: index, kind: 'control', status: 'info', summary: `restored by ${who}; paused until resumed` })
    this.notify(`${agentName(index)} restored by ${who} (${agent.address}). It is paused: check its limits and strategy, then resume it.`)
    // Its first plan counts as one started by hand: Retire, Restore and Resume in a loop are no way round Plan now's limit.
    // It is booked, so Plan now waits for the call after it; a Restore again before it runs replaces it (R1220C-2).
    this.schedule(index, Math.max(20_000, this.handPlans(index).book()))
    void this.snapshot(index).catch(() => undefined)
    return `${agentName(index)} restored, paused: press Resume when it should play again`
  }

  async start(): Promise<void> {
    // Before the pid file is written: a second copy on this data folder would plan and pay for every agent a second
    // time (the per-agent lock, the busy set and the schedule live in one process) and take the file (EDGE-8).
    const other = otherServiceRunning(this.cfg.dataDir)
    if (other !== null) throw new AlreadyRunningError(other, join(this.cfg.dataDir, SERVICE_PID_FILE))
    this.started = true
    // A stop marker left by an agent that was killed while it stopped says nothing of this one.
    rmSync(join(this.cfg.dataDir, SERVICE_STOPPING_FILE), { force: true })
    writeFileSync(join(this.cfg.dataDir, SERVICE_PID_FILE), String(process.pid), { mode: 0o600 })
    const agents = this.ensureAgents()
    const local = await loadExtensions().catch(err => [`local extension failed to load: ${err instanceof Error ? err.message : String(err)}`])
    if (local.length) console.log(`local: ${local.join(', ')}`)
    this.notify(
      (local.length ? `local: ${local.join(', ')}\n` : '') +
      `foxleague-agent ${VERSION} started: ${agents.length} agent(s), strategist ${this.strategist ? `${this.strategist.model} (${this.strategist.effort})` : `OFF (${this.strategistOff()})`}, mode ${this.modeText()}${this.store.killSwitch ? ', KILL SWITCH ON' : ''}\n` +
        agents.map(b => `${agentName(b.index)} ${b.address}${b.paused ? ' paused' : ''}${this.aiNote(b)}`).join('\n') +
        retiredLine(this.store.retiredAgents()),
    )
    this.startTelegram()
    this.armSummary()
    this.armManualCheck()
    this.armPendingRetry()
    // Each agent's FoxLeague user id, for one that was never noted (retired or added before this version): the pooled
    // formation record leaves out the matches between the owner's teams.
    void this.noteOwnUserIds().catch(() => undefined)
    // A top-up whose outcome was not known when the last run ended (a restart while it was sent): ask Binance.
    if (this.telegram) void this.topups.settleUnclear().then(lines => { if (lines.length) this.telegram?.send(lines.join('\n')) }).catch(() => undefined)
    const creds = credentialsFromEnv()
    // 127.0.0.1 unless WEB_UI_HOST says otherwise: a container that publishes the port on the host's loopback only
    // binds 0.0.0.0 inside its own network namespace.
    if (creds) startWeb(this, creds, Number(process.env.WEB_UI_PORT ?? 8870), process.env.WEB_UI_HOST?.trim() || '127.0.0.1')
    else console.log(`web UI off: set it up with \`${this.cfg.isServer ? 'agentctl.sh' : './cli.sh'} set-web-password\``)
    // One first plan per model and effort at once, the others of that pair a few minutes later, so they read the
    // cache it writes instead of each writing it again (audit 2026-11-16, BEH-6 and P7); the shadow pairs too (BEH-6b).
    const first = firstPlanDelays(agents.map(b => ({ index: b.index, pair: this.pairOf(b), shadows: this.callsOf(b).slice(1).map(c => `${c.model}:${c.effort}`), plans: this.plansNow(b), tickMinutes: b.settings.tickMinutes })), Math.random)
    for (const b of agents) {
      this.schedule(b.index, first.get(b.index)!)
      void this.snapshot(b.index).catch(() => undefined)
    }
    // Last: a release counts as started only once everything above has come up.
    this.updater.start()
  }

  /** Set by a test: what ends the process after an update is in place. */
  exit: (code: number) => void = code => process.exit(code)

  /**
   * An update is in place: stop as for any restart (no new action; one already signing finishes and is booked),
   * then exit with the code the service manager restarts on. The launcher then starts the new release.
   */
  async restartForUpdate(): Promise<void> {
    await this.stop()
    setTimeout(() => this.exit(RESTART_EXIT_CODE), 1500)
  }

  private schedule(index: number, delayMs: number): void {
    clearTimeout(this.timers.get(index))
    if (this.stopping) return
    const due = Date.now() + delayMs
    this.nextAt.set(index, due)
    // A timer can fire a little before its moment by the wall clock. The plan would then start before our match is over,
    // or the active hours begin, and count as too early for the lock it was made for (R168A-1): it waits out the rest.
    const wait = (ms: number) => this.timers.set(index, setTimeout(() => {
      const early = due - Date.now()
      if (early >= 1 && early <= TIMER_EARLY_MS) return void wait(early)
      void this.tick(index, undefined, { scheduled: true }).catch(err => this.panic(err)).finally(() => this.scheduleNext(index))
    }, ms))
    wait(delayMs)
  }

  /**
   * Sleeps like setTimeout but wakes at once when the service stops, and does not sleep at all once it began to stop
   * (an abort listener added then never fires). Its listener goes when its timer fires (LIFE-3, audit 2026-11-22).
   * `index`: the agent whose routine plan waits here; a new match of its own wakes it too (KO-1).
   */
  private pause(ms: number, index?: number): Promise<void> {
    const signal = this.stopSignal.signal
    if (signal.aborted) return Promise.resolve()
    return new Promise(resolve => {
      const wake = () => {
        clearTimeout(t)
        signal.removeEventListener('abort', wake)
        if (index !== undefined && this.wakers.get(index) === wake) this.wakers.delete(index)
        resolve()
      }
      const t = setTimeout(wake, ms)
      signal.addEventListener('abort', wake, { once: true })
      if (index !== undefined) this.wakers.set(index, wake)
    })
  }

  /**
   * Graceful stop (SIGTERM, a deploy): no new tick and no new action; an action already signing or
   * waiting for its outcome finishes (up to 150 s, the unit allows 180) so it is booked, then exit.
   * Every caller waits for the one stop (UPD-A3): SIGTERM during an update's prepare and the restart for that
   * update both end the process only once the action in flight is done.
   */
  stop(): Promise<void> {
    this.stopRun ??= this.stopOnce()
    return this.stopRun
  }

  /** The stop that runs, shared by every caller of stop(). */
  private stopRun: Promise<void> | null = null

  private async stopOnce(): Promise<void> {
    this.stopping = true
    const pidFile = join(this.cfg.dataDir, SERVICE_PID_FILE)
    const stoppingFile = join(this.cfg.dataDir, SERVICE_STOPPING_FILE)
    // Said only by the service that holds the pid file; a marker that cannot be written leaves the stop as it was.
    if (serviceRunning(this.cfg.dataDir) === process.pid) {
      try {
        writeFileSync(stoppingFile, String(process.pid), { mode: 0o600 })
      } catch {
        // the stop goes on without it
      }
    }
    this.stopSignal.abort()
    // No cache keep-alive is sent once the service stops.
    for (const st of [this.strategist, ...this.agentStrategists.values(), ...this.shadowStrategists.values()]) st?.stopKeepAlive()
    for (const t of [...this.timers.values(), ...this.watchTimers.values()]) clearTimeout(t)
    clearTimeout(this.summaryTimer)
    clearTimeout(this.manualTimer)
    clearTimeout(this.pendingTimer)
    this.updater.stop()
    this.telegram?.stop()
    const until = Date.now() + 150_000
    // Plans (busy), single actions from Telegram /do or the web (the executor's per-agent locks) and a top-up
    // being sent to Binance, so its outcome is stored before the process ends.
    while ((this.busy.size || !this.executor.idle || !this.topups.idle) && Date.now() < until) await sleep(500)
    if (serviceRunning(this.cfg.dataDir) === process.pid) {
      rmSync(stoppingFile, { force: true })
      rmSync(pidFile, { force: true })
    }
  }

  /** An error nothing caught: stop every agent (kill switch) rather than crash and re-plan after a restart. */
  panic(err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('unhandled error:', err)
    if (this.stopping) return
    try {
      this.store.setKillSwitch(true)
    } catch {
      // the database itself failed: the next start refuses to act on it anyway
    }
    this.notify(`internal error, kill switch ON until you release it (dashboard or /kill off): ${msg}`)
  }

  private scheduleNext(index: number, now = Date.now()): void {
    const row = this.store.agent(index)
    if (!row || row.retired) return
    // A match drawn while the plan that just ended ran: its plan starts now (KO-1). One still running asks when it ends.
    if (!this.busy.has(index) && this.unseenMatches.delete(index)) return this.schedule(index, 0)
    const s = row.settings
    const jitter = (Math.random() * 2 - 1) * s.tickJitterMinutes
    let delay = Math.max(MIN_TICK_MINUTES, s.tickMinutes + jitter) * 60_000
    // After a plan with no action, twice the tick, with its jitter (audit 2026-11-16, P6: the owner's choice; it lowers
    // spending). Not past the game day's reset: the first plan after it keeps the normal tick, as any plan after one
    // that acted does.
    if (this.quiet.has(index)) {
      const doubled = Math.max(MIN_TICK_MINUTES, 2 * s.tickMinutes + jitter) * 60_000
      const reset = gameDayStart(new Date(now), this.snapshots.get(index)?.gameDay.resetHourUtc ?? 14).getTime() + 86_400_000
      if (now + doubled <= reset) delay = doubled
    }
    // A plan in time for every lineup lock of ours (KO-1): an hour before the first of a match session and, for each,
    // once our match before it is over. It alone may come sooner than the shortest cycle and it keeps to the active hours.
    const prep = nextPrepAt(this.upcomingOf(index), { now, cycleAt: now + delay, plannedAt: this.plannedAt.get(index) ?? -Infinity, seen: this.plannedMatches.get(index), hours: s.activeHoursUtc, busy: this.busy.has(index) })
    if (prep !== null && prep - now < delay) delay = prep - now
    this.schedule(index, delay)
  }

  /**
   * League + Knockout invitations (audit C3, the owner's Champions FoxLeague decision of 2026-10-24, then LK-ALL of
   * 2026-12-02): the agent accepts each one within the owner's limits (src/executor/invitations.ts); the owner hears of each
   * pending invitation once, in the activity and at once on Telegram, and once more if it becomes acceptable after a
   * refusal. From the planning snapshot's own read, whatever FoxLeague's create switch says (it gates only creating
   * one). The title and FoxLeague's refusal (which can quote a title players wrote) go to the owner only: the activity
   * row, which the next plan reads, is built from our own values (agent review of PR #30, rule 6).
   */
  private async noticeInvitations(index: number, snap: AgentSnapshot): Promise<void> {
    const agent = this.store.agent(index)
    if (!snap.profile || !agent) return
    for (const inv of snap.auth?.invitations ?? []) {
      const key = `league_invite_told:${index}:${inv.tournament_id}:${inv.can_accept ? 'open' : 'refused'}`
      if (this.store.getKv(key) || !(Date.parse(inv.expires_at) > Date.now())) continue
      this.store.setKv(key, new Date().toISOString())
      // A refusal can quote a title another player wrote (audit 2026-11-04, ATTACK-2).
      const title = foreign(String(inv.title)).slice(0, 80)
      const refusal = inv.can_accept ? '' : ` (FoxLeague says it cannot be accepted now: ${foreign(String(inv.refusal ?? 'no reason given')).slice(0, 160)})`
      const id = Number(inv.tournament_id)
      const terms = `${/^[a-z]+$/.test(String(inv.tier)) ? inv.tier : 'tier unknown'}, entry ${Number(inv.entry_fee_foxsy)} FOXSY`
      const until = `${new Date(Date.parse(inv.expires_at)).toISOString().slice(0, 16).replace('T', ' ')} UTC`
      this.store.log({ agentIndex: index, kind: 'tick', status: 'info', summary: `League + Knockout invitation T${id} (${terms}, until ${until}): the owner was told; the agent accepts it within the limits (LK-ALL)${inv.can_accept ? '' : '; FoxLeague says it cannot be accepted now'}` })
      this.notify(`${agentName(index)}: invited to the League + Knockout T${id} "${title}" (${terms}), until ${until}: the agent accepts it at its next plan within your limits (max entry ${agent.settings.maxEntryFeeFoxsy} FOXSY); you can also accept or decline it in FoxLeague yourself${refusal}`)
    }
  }

  /**
   * Whether `calls` more model calls are due within this many milliseconds, from the schedule: the planning ticks of
   * active agents (not paused, not waiting for funds) inside their active hours. An agent planning now has its entry at
   * the moment it fired: its next is set only after its plan's actions ran (up to 0.8 of its tick, runPlan), so it comes
   * that window plus one shortest cycle on (agent review of PR #29); each plan after it comes one such cycle later
   * (R128A-3). An agent's plans are counted until the first that falls outside its active hours.
   */
  private callExpectedWithin(within: number, now = Date.now(), pair?: { model: string; effort: string }, calls = 1): boolean {
    if (this.store.killSwitch) return false
    const horizon = now + within
    let due = 0
    for (const a of this.store.agents()) {
      if (a.paused || this.store.getKv(`waiting_funds:${a.index}`) === '1') continue
      // A cache belongs to one model and effort (Strategist.keepWarm): only the calls of that pair count.
      if (pair && !this.callsOf(a).some(c => c.model === pair.model && c.effort === pair.effort)) continue
      const cycle = (Math.max(MIN_TICK_MINUTES, a.settings.tickMinutes - a.settings.tickJitterMinutes) + a.settings.tickMinutes * PLAN_WINDOW_SHARE) * 60_000
      const at = this.nextAt.get(a.index)
      for (let next = at !== undefined && at > now ? at : now + cycle; next <= horizon && this.inActiveHours(a, new Date(next)); next += cycle) {
        if (++due >= calls) return true
      }
    }
    return false
  }

  /** The model and effort of an agent's real plan, the pair its cache belongs to. */
  private pairOf(agent: AgentRow): string {
    const ai = this.aiOf(agent)
    return `${ai.model}:${ai.effort}`
  }

  /** Whether a tick of this agent would ask the model now: a key for its model, no kill switch, not paused, in its hours, funded. */
  private plansNow(agent: AgentRow): boolean {
    return this.strategistGap(this.aiOf(agent).model) === null && !this.store.killSwitch && !agent.paused && this.inActiveHours(agent) && this.store.getKv(`waiting_funds:${agent.index}`) !== '1'
  }

  /**
   * The cache rule every strategist of the service is made with: whether `calls` more calls of its model at that effort
   * are due within `within`, the horizon the strategist takes from the model's read price (R128A-3); none once the
   * service stops.
   */
  private cacheRule(): KeepWarm {
    return (model, effort, within, calls = 1) => this.started && !this.stopping && this.callExpectedWithin(within, Date.now(), { model, effort }, calls)
  }

  /** What every strategist of the service is made with: a keep-alive's cost goes to the AI spend, its trouble to the owner. */
  private readonly strategistOptions = {
    book: (usd: number): void => {
      if (usd > 0) this.addModelUsd(usd)
    },
    say: (text: string): void => this.notify(text),
  }

  /** The model and effort of each call one plan of this agent makes: its real plan, then each of its shadow plans. */
  private callsOf(agent: AgentRow): { model: string; effort: string }[] {
    const ai = this.aiOf(agent)
    const playing = { model: ai.model, effort: ai.effort }
    return [playing, ...shadowRuns(this.shadowsOf(playing, agent.index))]
  }

  /** The shadow models next to this pair; one whose provider has no key here does not run (and never at another one). */
  private shadowsOf(playing: { model: string; effort: string }, index: number): ShadowChoices {
    return shadowChoices(this.store, playing, index, model => modelKeyGap(model, aiKeys(this.cfg)))
  }

  /**
   * The model and effort an agent plays with: its own where it has them, else the all-agents ones (agentChoice), with
   * why an own value is not used. Without a strategist (no AI key) the all-agents pair is the one saved for when there
   * is one. `own`: whether it differs from the all-agents pair.
   */
  aiOf(agent: Pick<AgentRow, 'settings'>): { model: string; effort: Effort; ignored: string[]; own: boolean } {
    const all = this.allAi()
    const ai = agentChoice(agent.settings, all)
    return { ...ai, own: ai.model !== all.model || ai.effort !== all.effort }
  }

  /**
   * The all-agents model and effort: the strategist's, or without one (no AI key yet) the pair saved for when there is
   * one. `ownModelEffort`: the effort an agent with a model of its own and no effort of its own plays (inheritedEffort,
   * R82A-1), never the high of the default pair.
   */
  allAi(): { model: string; effort: Effort; ownModelEffort: Effort } {
    const pair = this.strategist ? { model: this.strategist.model, effort: this.strategist.effort } : strategistChoice(this.store, this.cfg, () => undefined)
    return { ...pair, ownModelEffort: inheritedEffort(this.store) }
  }

  /** " · Haiku 5.5 at high" for an agent that plays another model or effort than the all-agents ones, else nothing. */
  aiNote(agent: Pick<AgentRow, 'settings'>): string {
    const ai = this.aiOf(agent)
    if (!this.strategist && this.strategistGap(ai.model)) return ''
    return ai.own ? ` · ${MODELS[ai.model]?.label ?? ai.model} at ${ai.effort}` : ''
  }

  /**
   * The strategist of a model: the all-agents one for its model, else one per model, made with its first plan (only a
   * model of the list gets one), also while the all-agents one is off for the lack of its own provider's key. Without a
   * key for its model it sends nothing (Strategist). Each serves its model at every effort, so the agents of one model
   * share its memory of the cache.
   */
  private strategistFor(model: string): Strategist {
    if (model === this.strategist?.model) return this.strategist
    if (!isKnownModel(model)) throw new Error(`no strategist for the model ${model}`)
    let own = this.agentStrategists.get(model)
    if (!own) {
      own = new Strategist(aiKeys(this.cfg), model, 'medium', this.cacheRule(), this.strategistOptions)
      this.agentStrategists.set(model, own)
    }
    return own
  }

  private inActiveHours(agent: AgentRow, now = new Date()): boolean {
    return insideActiveHours(agent.settings.activeHoursUtc, now)
  }

  /** One tick: snapshot, plan, run the actions spread over the window. */
  /**
   * Why a tick would not start now, or null when it would: the checks tick() makes first. /tick and Plan now ask
   * before they answer, so they never say "started" for a tick that does nothing (manual sync, 2026-10-24).
   * Only a plan started by hand has a number to stay under (SEC-47), not the schedule's own and not a /do request.
   */
  tickRefusal(index: number, ownerRequest?: string, scheduled = false): string | null {
    const agent = this.store.agent(index)
    if (!agent) return `no ${agentName(index)}`
    if (this.stopping) return 'stopping'
    if (this.store.killSwitch) return 'kill switch is on'
    if (agent.retired) return `${agentName(index)} is retired`
    if (agent.paused) return `${agentName(index)} is paused`
    if (!ownerRequest && !this.inActiveHours(agent)) return `${agentName(index)}: outside active hours`
    if (this.busy.has(index)) return `${agentName(index)} is still running its previous plan`
    const wait = scheduled || ownerRequest ? 0 : this.handPlans(index).waitMs()
    if (wait) return `${agentName(index)}: more than ${HAND_PLAN_ALLOWANCE[0]} plans were started by hand in a short time. Its own schedule goes on; start the next one by hand in ${minutesText(wait)}`
    return null
  }

  async tick(index: number, ownerRequest?: string, o: { loud?: boolean; scheduled?: boolean } = {}): Promise<string> {
    if (o.loud) {
      // Only what it added: a plan the owner started before (still running, so this tick is refused) stays loud (LIFE-4).
      const added = !this.loud.has(index)
      this.loud.add(index)
      try {
        return await this.tick(index, ownerRequest)
      } finally {
        if (added) this.loud.delete(index)
      }
    }
    // Only a plan with no action makes the next one wait twice the tick: any other outcome of this tick does not.
    this.quiet.delete(index)
    const refusal = this.tickRefusal(index, ownerRequest, o.scheduled)
    // A plan came in time for a lock from this moment on (KO-1). One the schedule tried and could not start counts too, so
    // it is not tried again and again; not one that met a plan still running.
    if (!ownerRequest && !this.busy.has(index) && (o.scheduled || !refusal)) this.plannedAt.set(index, Date.now())
    if (refusal) return refusal
    const agent = this.store.agent(index)!
    this.busy.add(index)
    this.planning.add(index)
    // Read before the first wait: a Retire while the plan is still being made ends it too (R85A-4).
    const generation = this.generation.get(index) ?? 0
    let asked: { model: string; effort: string } | undefined
    try {
      await this.retryPending(agent)
      const n = await creditRefunds({ store: this.store, chain: this.chain, fox: this.fox, wallet: this.wallet(index) }, agent, agent.dryRun || !this.executor.liveEnabled).catch(() => 0)
      if (n) this.store.log({ agentIndex: index, kind: 'tick', status: 'info', summary: n === 1 ? '1 refunded payment no longer counts against the budget' : `${n} refunded payments no longer count against the budget` })
      const waits = o.scheduled ? this.accountWait(index) : null
      if (waits) return waits
      const snap = await this.snapshot(index, true)
      // A stop that began while the snapshot was read: no plan is asked for (or paid) now (LIFE-3).
      if (this.stopping) return 'stopping'
      // What this plan knows of our matches: one drawn later gets a plan of its own (KO-1). An owner's request plans for none,
      // so one its snapshot lists first gets its plan right after it.
      if (ownerRequest) this.noticeNewMatches(index)
      else {
        const seen = snap.auth?.upcoming
        if (seen) this.plannedMatches.set(index, seen)
        // One drawn while this snapshot was read and not in it stays; with the list unread, this was its plan all the same.
        const unseen = seen ? (this.unseenMatches.get(index) ?? []).filter(m => !matchKeys(seen).has(matchKey(m))) : []
        if (unseen.length) this.unseenMatches.set(index, unseen)
        else this.unseenMatches.delete(index)
      }
      // Onboarding: the free team badge, once (plain code, never paid for; a failure never stops the tick).
      await ensureBadge({ store: this.store, fox: this.fox, notify: t => this.report(foreign(t)) }, index, this.wallet(index), snap.team, agent.dryRun || !this.executor.liveEnabled).catch(() => undefined)
      // League + Knockout invitations reach the owner (the agent accepts them within the limits, LK-ALL);
      // from the snapshot's own read, quiet when it failed.
      await this.noticeInvitations(index, snap).catch(() => undefined)
      const waiting = this.waitingForFunds(agent, snap)
      if (waiting) {
        if (this.store.getKv(`waiting_funds:${index}`) !== '1') this.store.log({ agentIndex: index, kind: 'tick', status: 'info', summary: waiting })
        this.store.setKv(`waiting_funds:${index}`, '1')
        return waiting
      }
      this.store.setKv(`waiting_funds:${index}`, '0')
      const gap = this.strategistGap(this.aiOf(agent).model)
      if (gap) {
        this.store.log({ agentIndex: index, kind: 'tick', status: 'info', summary: `snapshot taken; no strategist (${gap})`, detail: { warnings: snap.warnings } })
        return 'snapshot only (no strategist key)'
      }
      if (this.stopping) return 'stopping'
      // The model and effort this plan is asked from (makePlan reads the same): an account stop on one model is that model's.
      asked = this.aiOf(agent)
      for (const key of this.stopKeys(asked.model)) {
        const stop = this.accountStops.get(key)
        if (stop) this.accountStops.set(key, { ...stop, prober: index, askedAt: Date.now() })
      }
      if (!o.scheduled && !ownerRequest) this.handPlans(index).take()
      const plan = await this.makePlan(agent, snap, ownerRequest)
      this.failStreak.delete(index)
      // A plan that works ends the account's stop and its own model's, no other model's (R85A-3).
      const ended = this.stopKeys(asked.model).filter(k => this.accountStops.delete(k))
      if (ended.length) {
        const others = this.otherRefused(asked.model)
        const still = others ? ` Plans with ${others} are still refused.` : ''
        const provider = providerOf(asked.model)
        const what = !ended.includes(`account:${provider}`) ? `Plans with ${this.modelLabel(asked.model)}` : this.playsBesides(provider) ? `Plans with ${PROVIDERS[provider].models} models` : 'Plans'
        this.notify(`${what} work again: ${agentName(index)}'s plan went through. The agents that waited plan at their next tick.${still}`)
      }
      // What the plan weighed goes with its private creates: each action reads a fresh snapshot, up to 0.8 of a tick later.
      // No private split served: it was told the public one. An unread config told it nothing: no private create from this plan.
      const planFee = (snap.config?.private_tournament_prize_split ?? snap.config?.tournament_prize_split)?.platform_fee_percent
      plan.actions = plan.actions.filter(p => {
        if (p.action.type !== 'create_tournament' || !p.action.invite_user_ids?.length) return true
        if (snap.config) {
          if (typeof planFee === 'number') p.planPlatformFeePercent = planFee
          return true
        }
        this.store.log({ agentIndex: index, kind: p.action.type, status: 'info', summary: `dropped from this plan: ${describeAction(p.action)}: it could not read FoxLeague's settings, so it did not know the platform fee` })
        return false
      })
      // LK-ALL (the owner, 2026-12-02): every invitation the agent can accept goes first, by plain code; the executor
      // checks it like any join.
      plan.actions = withInvitationAccepts(snap, plan.actions, new Date(), agent.settings)
      if (!plan.actions.length) this.quiet.add(index)
      // From here the plan's actions wait for their moments and read the agent before each one (Remove may go).
      this.planning.delete(index)
      const running = this.runPlan(agent, plan.actions, !ownerRequest, snap, generation)
      // The real plan's actions are with runPlan, as ever. Only now, and without waiting for it, the shadow plan of
      // the same request starts (when one is switched on): it cannot throw and nothing here reads its answer.
      this.startShadow(index, plan)
      await running
      return plan.summary
    } catch (err) {
      const msg = describeModelError(err, providerOf(asked?.model ?? this.allAi().model))
      this.store.log({ agentIndex: index, kind: 'tick', status: 'error', summary: msg })
      this.tickFailed(index, err, msg, asked)
      return msg
    } finally {
      this.planning.delete(index)
      this.busy.delete(index)
      // The schedule's own tick sets the next one when it ends; after any other, a match drawn meanwhile asks for its plan.
      if (!o.scheduled && this.unseenMatches.has(index)) this.scheduleNext(index)
    }
  }

  /**
   * What the AI cost per UTC day (plans, the manager chat and /ask), the last 14 days. The first time it is
   * rebuilt from the plans in the activity log; the chat was only counted in the total before.
   */
  modelUsdByDay(): Record<string, number> {
    const saved = this.store.getKv('model_usd_days')
    if (saved) {
      try {
        return JSON.parse(saved) as Record<string, number>
      } catch {
        // rebuilt below
      }
    }
    const days: Record<string, number> = {}
    for (const r of this.store.plansSince(new Date(Date.now() - 14 * 86_400_000))) {
      try {
        const usd = (JSON.parse(r.detail ?? '{}') as { plan?: { usage?: { usd?: number } } }).plan?.usage?.usd
        if (typeof usd === 'number' && Number.isFinite(usd)) days[r.at.slice(0, 10)] = (days[r.at.slice(0, 10)] ?? 0) + usd
      } catch {
        // an unreadable row counts nothing
      }
    }
    this.store.setKv('model_usd_days', JSON.stringify(days))
    return days
  }

  private addModelUsd(usd: number, now = new Date()): void {
    this.store.setKv('model_usd_total', String(Number(this.store.getKv('model_usd_total') ?? 0) + usd))
    const days = this.modelUsdByDay()
    const day = now.toISOString().slice(0, 10)
    days[day] = (days[day] ?? 0) + usd
    const kept = Object.keys(days).sort().slice(-14)
    this.store.setKv('model_usd_days', JSON.stringify(Object.fromEntries(kept.map(d => [d, days[d]]))))
  }

  private async makePlan(agent: AgentRow, snap: AgentSnapshot, ownerRequest?: string): Promise<Plan> {
    const dry = agent.dryRun || !this.executor.liveEnabled
    const budget = budgetView(this.store, agent.index, agent.settings, dry, new Date(), snap.gameDay.resetHourUtc, snap.registration.registered)
    // While the agents' copy is behind FoxLeague, the plan is told what changed (P-W5).
    const input = { snapshot: this.withOneVOnes(agent, snap, dry), settings: agent.settings, budget, recent: this.store.planHistory(agent.index, 20), dryRun: dry, ...(ownerRequest ? { ownerRequest } : {}), watch: this.manualWatch.planNote(), watchPages: this.manualWatch.planPages() }
    // Rendered once and kept: a shadow plan, when one is switched on, is asked with these very words.
    const request = renderPlanRequest(input)
    // The model and effort this plan is asked from, read before the answer is awaited: the owner may switch the
    // strategist while the request is on its way, and this plan is still the earlier model's (agent review of PR #63,
    // R63A-2). The agent's own where it has them (the owner, 2026-11-13); an own value nobody knows is never used, and
    // the log says why once. An agent with a model of its own and no effort of its own inherits ownModelEffort (R82A-1).
    const all = this.allAi()
    const ai = agentChoice(agent.settings, all)
    const why = ai.ignored.length ? `${agentName(agent.index)}: ${ai.ignored.join('; ')}` : ''
    if (why && this.aiSaid.get(agent.index) !== why) console.log(`[${new Date().toISOString()}] ${why}`)
    this.aiSaid.set(agent.index, why)
    const playing = { model: String(ai.model), effort: String(ai.effort ?? '') }
    const own = ai.model !== all.model || ai.effort !== all.effort
    const plan = await this.strategistFor(ai.model).plan(input, request, ai.effort)
    const text =
      `${agentName(agent.index)} plan${ownerRequest ? ' (owner request)' : ''}: ${plan.summary}\n` +
      (plan.actions.length ? plan.actions.map((a, i) => `${i + 1}. ${describeAction(a.action)} (${a.reason})`).join('\n') : '(no actions)') +
      (plan.rejected.length ? `\nrejected proposals: ${plan.rejected.map(r => r.error).join('; ')}` : '') +
      `\nmodel cost $${plan.usage.usd.toFixed(4)}${own ? `, ${MODELS[playing.model]?.label ?? playing.model} at ${playing.effort} effort` : ''} (cache read ${plan.usage.cacheReadTokens} tokens)${plan.usage.servedBy !== playing.model ? providerOf(playing.model) === 'anthropic' ? `, served by ${plan.usage.servedBy} (fallback)` : `, answered as ${plan.usage.servedBy}` : ''}`
    // Counted before the plan is logged: a first count per day rebuilds from the logged plans, never twice.
    this.addModelUsd(plan.usage.usd)
    this.store.log({ agentIndex: agent.index, kind: 'plan', status: 'info', summary: cut(text, 2000), detail: { plan, stop: plan.stopReason } })
    this.store.setKv(`last_plan_${agent.index}`, text)
    // The model's words can repeat a title it read; nothing of a plan is a command or a link of ours.
    if (ownerRequest || this.loud.has(agent.index)) this.notify(untappable(text))
    else this.report(untappable(text))
    this.prepareShadow(agent.index, plan, request, playing)
    return plan
  }

  /**
   * Leaves what the shadow plans of this real plan need, when shadow plans are switched on for this agent (its own list,
   * else the all-agents one): the request's own words, the shadow models that get it each with its effort and the real
   * plan as plain data (as the model proposed it, before the tick drops anything). Off, which is the default, it keeps
   * nothing; the reason an entry of the setting does not run is said once in the log, per agent. It never throws: the
   * real plan must not depend on it. `playing`: the model and effort the real plan was asked from, as they were when
   * its request went out; each shadow is compared with that pair, whatever plays by now, and a repeat (`same`) is asked
   * at that very pair. A repeat is a shadow plan like any other from here on: its own strategist, guard key, row and cost.
   */
  private prepareShadow(index: number, plan: Plan, request: string, playing: { model: string; effort: string }): void {
    try {
      if (!this.cfg.anthropicApiKey && !this.cfg.deepseekApiKey) return
      const choices = this.shadowsOf(playing, index)
      const said = shadowNote(choices)
      const note = said ? `${agentName(index)}: ${said}` : null
      if (note && note !== this.shadowSaid.get(index)) console.log(`[${new Date().toISOString()}] ${note}`)
      this.shadowSaid.set(index, note)
      const runs = shadowRuns(choices)
      if (!runs.length) return
      this.shadowJobs.set(plan, {
        request, runs, realModel: playing.model, realEffort: playing.effort,
        real: { ...recordPlan(plan), usd: plan.usage.usd, servedBy: plan.usage.servedBy },
      })
    } catch (err) {
      console.error('shadow plan not prepared:', err instanceof Error ? err.message : err)
    }
  }

  /**
   * A shadow model's own strategist, one object per shadow model: its own connection, cache decision and fallback
   * memory, which sends a request once and never again by itself. Nothing of the playing strategist or of another
   * shadow model's is shared with it. Only a model of the list gets one, so there are never more than the list is long.
   * It serves its model at every effort: the effort goes with each request, so shadow plans of one model at several
   * efforts can be on their way at once. `effort` is its own only until then (the first one it was asked at).
   */
  private shadowStrategistFor(model: string, effort: Effort): Strategist {
    if (!isKnownModel(model)) throw new Error('not a model on the list')
    let strategist = this.shadowStrategists.get(model)
    if (!strategist) {
      strategist = new Strategist(aiKeys(this.cfg), model, effort, this.cacheRule(), { ...this.strategistOptions, retries: 0 })
      this.shadowStrategists.set(model, strategist)
    }
    return strategist
  }

  /**
   * Starts the shadow plans of a real plan, when any were prepared for it: one request per shadow model and effort, all
   * at once. The tick never waits for them and this never throws. One at a time per agent, shadow model and effort, so
   * a model that is slow to answer at one effort holds back only its own next shadow plan at that effort. None once the
   * service is stopping, and the stop does not wait for them either.
   */
  private startShadow(index: number, plan: object): void {
    try {
      const jobs = this.shadowJobs.get(plan)
      if (!jobs || this.stopping) return
      this.shadowJobs.delete(plan)
      const { runs, ...one } = jobs
      for (const { model, effort } of runs) {
        // Each by itself: one shadow model that cannot start or that fails keeps none of the others back.
        try {
          const key = `${index}:${model}:${effort}`
          if (this.shadows.has(key)) continue
          const run: Promise<void> = this.shadowPlan(index, { ...one, model, effort })
            .catch(err => console.error(`${agentName(index)}: shadow plan by ${model} (${effort}) failed:`, err instanceof Error ? err.message : err))
            .finally(() => {
              if (this.shadows.get(key) === run) this.shadows.delete(key)
            })
          this.shadows.set(key, run)
        } catch (err) {
          console.error(`${agentName(index)}: shadow plan by ${model} (${effort}) not started:`, err instanceof Error ? err.message : err)
        }
      }
    } catch (err) {
      console.error(`${agentName(index)}: shadow plans not started:`, err instanceof Error ? err.message : err)
    }
  }

  /**
   * One shadow plan: the request of the real plan, word for word, to one shadow model through its own strategist,
   * and a record of what came back. It returns nothing and hands nothing on. The answer becomes plain data
   * (recordPlan) for one activity row and for the report's table, and its cost is added to the AI spend so the bill
   * the owner sees stays true. It is asked once: a refusal, a cut-off answer, an error or no answer in time is
   * recorded as such in one line and never asked again. It writes no last plan, no chat and nothing else the playing
   * model or the next plan reads, and after a stop it writes nothing at all.
   */
  private async shadowPlan(index: number, job: ShadowJob): Promise<void> {
    if (this.stopping) return
    const started = Date.now()
    const cancel = new AbortController()
    let stopped: () => void = () => undefined
    const onStop = (): void => {
      cancel.abort()
      stopped()
    }
    this.stopSignal.signal.addEventListener('abort', onStop, { once: true })
    let timer: NodeJS.Timeout | undefined
    let outcome: ShadowOutcome
    let text: string
    let shadow: RecordedPlan = { summary: '', actions: [] }
    let usage: Plan['usage'] | null = null
    try {
      const strategist = this.shadowStrategistFor(job.model, job.effort)
      const gaveUp = new Promise<'gave up'>(resolve => {
        timer = setTimeout(() => resolve('gave up'), this.shadowTimeoutMs)
      })
      const stop = new Promise<'stopped'>(resolve => {
        stopped = () => resolve('stopped')
      })
      const answer = await Promise.race([strategist.planFromRequest(job.request, cancel.signal, job.effort), gaveUp, stop])
      if (answer === 'stopped') return
      if (answer === 'gave up') {
        outcome = 'timeout'
        text = `no answer within ${Math.round(this.shadowTimeoutMs / 1000)} s; given up`
      } else {
        outcome = answer.outcome
        shadow = recordPlan(answer.plan)
        text = shadow.summary
        usage = answer.plan.usage
      }
    } catch (err) {
      outcome = 'error'
      text = `error: ${describeModelError(err, providerOf(job.model))}`
    } finally {
      clearTimeout(timer)
      this.stopSignal.signal.removeEventListener('abort', onStop)
      // Ends a request that is still open (given up, or the service stops); an answer already read is not touched.
      cancel.abort()
    }
    // Nothing is written after a stop.
    if (this.stopping) return
    const ms = Date.now() - started
    const usd = usage?.usd ?? 0
    try {
      // Counted like a plan's cost, before its row is written.
      if (usd > 0) this.addModelUsd(usd)
      // An agent deleted meanwhile gets no row: its number may be given to a new agent.
      if (!this.store.agent(index)) return
      this.store.log({
        agentIndex: index, kind: SHADOW_KIND, status: 'info',
        summary: shadowLine({ model: job.model, effort: job.effort, usd, ms, text, ...(outcome === 'plan' ? { plan: shadow } : {}), ...(job.model === job.realModel && job.effort === job.realEffort ? { repeat: true } : {}) }),
        detail: { shadow: { model: job.model, effort: job.effort, outcome, usd, ms }, carriedOut: false },
      })
      this.store.addShadowPlan({
        agentIndex: index, realModel: job.realModel, realEffort: job.realEffort, shadowModel: job.model, shadowEffort: job.effort, outcome, real: job.real, shadow,
        inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, cacheReadTokens: usage?.cacheReadTokens ?? null, cacheWriteTokens: usage?.cacheWriteTokens ?? null, usd, ms,
      })
    } catch (err) {
      console.error(`${agentName(index)}: shadow plan not recorded:`, err instanceof Error ? err.message : err)
    }
  }

  /**
   * The snapshot a plan is made from, with what the executor reads from this agent's own activity log (the same
   * helpers, src/executor/rivals.ts): per rival, its 1v1s of the last 7 days and when the weekly limit frees, and the
   * tournaments and 1v1s it created itself. Nothing of the owner's other agents: each plays as if it were alone.
   */
  private withOneVOnes(agent: AgentRow, snap: AgentSnapshot, dry: boolean): AgentSnapshot {
    const now = new Date()
    const week = [...oneVOnesThisWeek(this.store, agent.index, dry, now)].map(([userId, times]) => ({ userId, count: times.length, freeAt: weeklyFreeAt(times, MAX_1V1_PER_OPPONENT_WEEK)?.toISOString() ?? null }))
    // Its own 1v1s another team has taken now count as accepted (BEH-2). FoxLeague's /tournaments/my carries no seat
    // count; the public list does (INT-3, audit 2026-11-22).
    const seats = (t: Tournament) => (typeof t.participant_count === 'number' ? t.participant_count : snap.market.openChallenges.find(x => x.id === t.id)?.participant_count)
    const seated = new Set((snap.auth?.myTournaments?.active ?? []).filter(t => t.max_teams === 2 && (seats(t) ?? 0) >= 2).map(t => t.id))
    const targeted = [...targetedRecord(this.store, agent.index, dry, now, seated)].map(([userId, r]) => ({ userId, sent: r.sent, accepted: r.accepted, unanswered: r.unanswered.length, freeAt: weeklyFreeAt(r.unanswered, MAX_UNANSWERED_PER_OPPONENT_WEEK)?.toISOString() ?? null }))
    // With the organizer deposit each of its own paid at the create: what removing its top is weighed against (R140A-1).
    // What the executor counts against the level's weekly limit for home stadiums, from the same ledger.
    const stadiums = this.store.foxsySpentSince(agent.index, 'shop:stadium', new Date(now.getTime() - 7 * 86_400_000), dry)
    const deposits = [...ownCreationDeposits(this.store, agent.index, now)].map(([tournamentId, depositFoxsy]) => ({ tournamentId, depositFoxsy }))
    return { ...snap, oneVOnes: { week, targeted }, ownCreations: [...ownCreations(this.store, agent.index, now)], ownCreationDeposits: deposits, ...(stadiums === null ? {} : { stadiumFoxsyWeek: stadiums }) }
  }

  /**
   * Runs the actions at random moments across the next window (at least minGapSeconds apart, the matches spaced by
   * their cooldowns, an action with a deadline before it: scheduleActions), each against a fresh snapshot. The
   * deadlines come from `planSnap`, the snapshot the plan was made from; without one every deadline is unread and its
   * action runs early. Routine actions pass the per-action probability; owner requests always run.
   */
  private async runPlan(agent: AgentRow, actions: PlannedAction[], routine: boolean, planSnap?: AgentSnapshot, generation: number = this.generation.get(agent.index) ?? 0): Promise<void> {
    if (!actions.length) return
    // `generation`: read by the tick before it began (now when not given). A Remove or a Retire since then ends the plan at its next step,
    // whatever comes back under the number (LIFE-2, R85A-4).
    const same = () => (this.generation.get(agent.index) ?? 0) === generation
    // The share the starts a snapshot or a refusal suggests leave room for (slots.ts, planLeadMs and nextPlanLeadMs).
    const share = routine ? agent.settings.tickMinutes * 60_000 * PLAN_WINDOW_SHARE : 0
    // Never spread past our next strategy lock: a sync or a recovery meant for that match must land before it. Nor past the
    // moment a match of ours is over when the plan for the lock after it starts then (KO-1).
    const until = planUntil(this.upcomingOf(agent.index), { now: Date.now(), plannedAt: routine ? (this.plannedAt.get(agent.index) ?? Date.now()) : Infinity, seen: this.plannedMatches.get(agent.index), hours: agent.settings.activeHoursUtc })
    // A plan whose window a match cuts prepares for it: it runs unsplit, so nothing is pushed past it.
    const beforeLock = until - Date.now() < share
    // Nor past the end of the active hours (CUT-1): nothing of a routine plan runs after them, so what it decided inside
    // them runs before they end. An owner's request runs at once, whatever the hour.
    const hoursEnd = routine ? activeHoursEnd(agent.settings.activeHoursUtc, new Date()) : Infinity
    const windowMs = Math.max(0, Math.min(share, until - Date.now(), hoursEnd - Date.now()))
    const gapMs = agent.settings.minGapSeconds * 1000
    const start = Date.now()
    // The matches keep FoxLeague's gates apart, the agent's last starts before this plan included (its own log).
    const before = lastMatchStarts(this.store, agent.index, new Date(start))
    // Each action's deadline by the plan's own snapshot, in ms after the start (the executor checks it again when it runs).
    const deadlines = actions.map(p => {
      const d = actionDeadline(p.action, planSnap)
      return typeof d === 'number' ? d - start : d
    })
    // What by the plan's snapshot can only run on the new game day waits for the reset (RESET-1). An owner's request
    // runs at once, as before: the executor tells them why it cannot.
    const holds = routine ? newDayHolds(actions, planSnap, agent.settings).map(h => (h ? { ms: h.at - start, why: h.why } : null)) : undefined
    const { kept, dropped } = scheduleActions(actions, { windowMs, gapMs, random: Math.random, lastMatchMs: before.match ? before.match.getTime() - start : null, lastRankedMs: before.ranked ? before.ranked.getTime() - start : null, deadlines, holds, ...(Number.isFinite(hoursEnd) ? { ends: { ms: hoursEnd - start, what: `the active hours end (${new Date(hoursEnd).toISOString().slice(11, 16)} UTC)` } } : {}) })
    for (const d of dropped) {
      const summary = `dropped from this plan: ${describeAction(d.p.action)}: ${d.reason} leaves no room before ${d.room ?? "the plan's window ends"}; the next plan can play it`
      this.store.log({ agentIndex: agent.index, kind: d.p.action.type, status: 'info', summary })
      // The owner asked for it (Telegram /do): they hear why it did not run, as the executor's refusal told them before.
      if (!routine) this.notify(`${agentName(agent.index)}: ${foreign(summary)}`)
    }
    // Pieces an extension cuts from an action (see src/extensions.ts) queue right behind it, at the usual gap.
    const queue: ScheduledAction[] = kept
    let last = -gapMs
    // The mode the plan was made in: a switch between dry run and live mid-plan ends the plan.
    const plannedDry = agent.dryRun
    // A match of ours drawn since (KO-1): a routine plan ends, the next one sees it. An owner's request runs to its end.
    const overtaken = (): boolean => {
      const m = routine ? this.unseenMatches.get(agent.index)?.[0] : undefined
      if (m) this.store.log({ agentIndex: agent.index, kind: 'tick', status: 'info', summary: `plan ended: T${Number(m.tournament_id)} has a new match of ours (its lineup locks ${utcMinute(m.strategy_locks_at).slice(11)}) that it did not see; a new plan starts` })
      return m !== undefined
    }
    while (queue.length) {
      if (overtaken()) return
      const { offset } = queue[0]!
      let planned = queue.shift()!.p
      let at = Math.max(offset, last + gapMs)
      if (planned.action.type === 'play_match') {
        // The action before it may have taken longer than planned: the real gates from the log, read again now.
        const starts = lastMatchStarts(this.store, agent.index, new Date())
        const ready = Math.max(
          starts.match ? starts.match.getTime() + Math.max(MATCH_RUNS_MS, MATCH_COOLDOWN_MS) : 0,
          planned.action.match_type === 'ranked' && starts.ranked ? starts.ranked.getTime() + RANKED_COOLDOWN_MS : 0,
        ) - start
        if (ready > at) {
          if (ready > windowMs + MATCH_DRIFT_MS) {
            const summary = `dropped from this plan: ${describeAction(planned.action)}: the last match started later than planned and its cooldown leaves no room before the plan's window ends; the next plan can play it`
            this.store.log({ agentIndex: agent.index, kind: planned.action.type, status: 'info', summary })
            if (!routine) this.notify(`${agentName(agent.index)}: ${foreign(summary)}`)
            continue
          }
          at = ready
        }
      }
      last = at
      const wait = start + at - Date.now()
      if (wait > 0) await this.pause(wait, routine ? agent.index : undefined)
      if (this.stopping || !same()) return
      const current = this.store.agent(agent.index)
      if (!current || current.paused || this.store.killSwitch) return
      if (current.dryRun !== plannedDry) {
        this.store.log({ agentIndex: agent.index, kind: 'tick', status: 'info', summary: `plan ended: it was made in ${plannedDry ? 'dry run' : 'live'} and the mode changed; the next plan starts fresh` })
        return
      }
      if (routine && !this.inActiveHours(current)) {
        this.store.log({ agentIndex: agent.index, kind: 'tick', status: 'info', summary: `plan ended: active hours are over (until ${String(current.settings.activeHoursUtc[1]).padStart(2, '0')}:00 UTC); the rest waits for tomorrow's plans` })
        return
      }
      if (overtaken()) return
      if (routine && !planned.piece && Math.random() > current.settings.actionProbability) {
        this.store.log({ agentIndex: agent.index, kind: planned.action.type, status: 'info', summary: `skipped by the action probability: ${describeAction(planned.action)}` })
        continue
      }
      const snap = await this.snapshot(agent.index)
      // A stop that came while the snapshot was read (tens of seconds): the action is not started. Nor for a team
      // removed meanwhile: the plan ends here, quietly (R89A-14).
      if (this.stopping || !this.store.agent(agent.index) || !same()) return
      // That snapshot may be the one that lists a match drawn since.
      if (overtaken()) return
      if (!planned.piece && extensions.splitAction && !beforeLock) {
        const pieces = extensions.splitAction(planned, snap, current.settings)
        // Not into more pieces than the active hours have room for at the usual gap, the actions after it included (CUT-1).
        if (pieces && pieces.length > 1 && Date.now() + (pieces.length + queue.length) * gapMs < hoursEnd) {
          queue.unshift(...pieces.slice(1).map(p => ({ p, offset: 0 })))
          planned = pieces[0]!
        }
      }
      const [result] = await this.executor.run(current, this.wallet(agent.index), snap, [planned])
      // A piece that did not go through: the rest of its group would only repeat the refusal.
      if (planned.piece && result && result.status !== 'confirmed' && result.status !== 'dry_run') {
        const group = planned.piece.group
        const before = queue.length
        for (let j = queue.length - 1; j >= 0; j--) if (queue[j]!.p.piece?.group === group) queue.splice(j, 1)
        const dropped = before - queue.length
        if (dropped) this.store.log({ agentIndex: agent.index, kind: planned.action.type, status: 'info', summary: `${dropped} more piece${dropped > 1 ? 's' : ''} of ${describeAction(planned.action)} dropped after piece ${planned.piece.index} of ${planned.piece.of}: ${result.status}` })
      }
    }
  }

  /**
   * Payments sent but not confirmed with FoxLeague yet: confirmed again with the same hash, never paid twice. Under the
   * agent's action lock, so a hash is never confirmed while the action that sent it still waits for its outcome.
   */
  private async retryPending(agent: AgentRow): Promise<void> {
    await this.executor.exclusive(agent.index, () =>
      retryPendingPayments({ store: this.store, fox: this.fox, chain: this.chain, notify: t => this.report(foreign(t)), alert: t => this.notify(foreign(t)) }, agent.index, this.wallet(agent.index)),
    )
  }

  /**
   * The pending-payment retry on its own timer, about every minute. The ticks alone come too rarely (every 2 hours
   * by default, none outside the active hours, while paused, retired or under the kill switch), and a confirm signs
   * and pays nothing, so only a stop ends it: a paid product or seat is delivered and a refund is credited.
   */
  private armPendingRetry(): void {
    clearTimeout(this.pendingTimer)
    if (this.stopping) return
    this.pendingTimer = setTimeout(() => void this.retryAllPending().finally(() => this.armPendingRetry()), this.pendingRetryMs)
  }

  /**
   * One pass over every agent with a pending payment (retired ones too); a pass still running skips the next. Never
   * throws: a pass that fails (the database busy with a CLI command next to the service) is logged and the next one
   * asks again; an error of this timer must never reach panic() and turn the kill switch on.
   */
  private async retryAllPending(): Promise<void> {
    if (this.retrying || this.stopping) return
    this.retrying = true
    try {
      for (const index of this.store.pendingAgents()) {
        if (this.stopping) return
        const agent = this.store.agent(index)
        if (!agent) continue
        await this.retryPending(agent).catch(err => console.error(`${agentName(index)}: pending payment retry failed:`, err instanceof Error ? err.message : err))
      }
    } catch (err) {
      console.error('pending payment retry pass failed (the next pass asks again):', err instanceof Error ? err.message : err)
    } finally {
      this.retrying = false
    }
  }

  // ---- Telegram commands ----

  private agentsArg(arg: string | undefined): number[] {
    if (!arg || arg === 'all') return this.store.agents().map(b => b.index)
    const n = numberToIndex(arg)
    if (n === undefined || !this.store.agent(n)) throw new Error(`no agent ${arg} (agents are numbered from 1)`)
    if (this.store.agent(n)!.retired) throw new Error(`${agentName(n)} is retired: restore it in the dashboard first`)
    return [n]
  }

  async command(cmd: string, args: string[], raw: string): Promise<string> {
    switch (cmd) {
      case 'start':
      case 'help':
        return [
          '/status  this install and its agents',
          '/agents  balances and today\'s spend',
          '/plan [N]  the last plan',
          '/tick N  plan and run now',
          '/pause [N|all]  /resume [N|all]',
          '/mode [dry|live confirm]  one mode for all agents',
          '/budget [N]',
          '/ask [N] question  about one team in full; it can compare all your teams',
          '/do N request  one-off action (same executor and caps). To join a tournament the field check would refuse (3 or more clearly stronger teams in it), send the action itself: /do N {"type":"join_tournament","tournament_id":1234}',
          '/strategy [N|all]  show the strategy; /strategy N|all steady|climber|hunter|predator|beast|zeus|<text>  replace it directly',
          '(any plain message)  talk to the manager: advice becomes a strategy proposal with Apply',
          '/clear  start a new conversation: the manager forgets the current one (it also does after an hour without a message)',
          '/kill on|off  pause every agent at once',
          '/log [N]  recent activity',
          '/keys [test]  which keys are set (masked); test checks them. Change keys in the web UI only',
          '/summary [today]  yesterday per agent (or today so far); it also comes by itself every morning',
          '/updates [daily|all]  daily: plans and action results wait for the morning summary; all: every update as it happens',
          '/upgrade  install the newest version of foxleague-agent when one is out: the agent restarts and says when it is back',
          '/topup [N | code [EGLD]]  EGLD from Binance: /topup N proposes a top-up for agent N, /topup <code> approves it (optionally fewer EGLD); alone, what waits',
        ].join('\n')
      case 'status': {
        const agents = this.store.agents()
        const up = this.updater.view()
        return [
          `foxleague-agent ${VERSION}${up.available ? ` (version ${up.available.version} is out: /upgrade installs it)` : ''}`,
          `mode ${this.modeText()}; kill switch ${this.store.killSwitch ? 'ON' : 'off'}; strategist ${this.strategist ? `${this.strategist.model} (${this.strategist.effort})` : 'off'}; model spend $${Number(this.store.getKv('model_usd_total') ?? 0).toFixed(2)}`,
          ...agents.map(b => `${agentName(b.index)}${b.paused ? ' PAUSED' : ''} ${b.address}${this.aiNote(b)}`),
        ].join('\n') + retiredLine(this.store.retiredAgents())
      }
      case 'agents': {
        const lines: string[] = []
        for (const b of this.store.agents()) {
          const snap = await takeSnapshot({ chain: this.chain, fox: this.fox }, { wallet: this.wallet(b.index) })
          const v = budgetView(this.store, b.index, b.settings, b.dryRun || !this.executor.liveEnabled, new Date())
          const worth = fundsUsd(snap)
          lines.push(
            renderDigest(snap).split('\n').slice(0, 5).join('\n'),
            `spent today $${v.spentTodayUsd.toFixed(2)}/${v.dailyCapUsd}, month $${v.spentMonthUsd.toFixed(2)}/${v.monthlyBudgetUsd}`,
            ...(worth === null ? [] : [`wallet worth about $${worth.toFixed(2)}${lowOnFunds(playableUsd(snap, b.settings.egldGasReserve), b.settings.topUpWarningUsd) ? ` (LOW: under the $${b.settings.topUpWarningUsd} top-up warning, gas reserve aside)` : ''}`]),
          )
        }
        return lines.join('\n')
      }
      case 'plan':
        return this.agentsArg(args[0]).map(i => untappable(this.store.getKv(`last_plan_${i}`) ?? `${agentName(i)}: no plan yet`)).join('\n\n')
      case 'tick': {
        const [i] = this.agentsArg(args[0])
        const refusal = this.tickRefusal(i!)
        if (refusal) return refusal.endsWith('outside active hours') ? `${refusal}: /do ${i! + 1} <request> runs outside them` : refusal
        void this.tick(i!, undefined, { loud: true })
        return `${agentName(i!)}: tick started; its plan and results follow here`
      }
      case 'pause':
      case 'resume':
        const targets = this.agentsArg(args[0])
        for (const i of targets) this.store.setPaused(i, cmd === 'pause')
        return `${cmd}d ${args[0] && args[0] !== 'all' ? whichAgents(targets) : 'all agents'}`
      case 'mode': {
        const to = args[0]?.toLowerCase()
        if (to === undefined) return `mode ${this.modeText()}`
        if (to !== 'dry' && to !== 'live') return 'usage: /mode [dry|live confirm]'
        if (to === 'live' && args[1]?.toLowerCase() !== 'confirm') return 'Going live signs real transactions for every agent that is not paused. Send /mode live confirm to go ahead.'
        return this.setMode(to === 'live', 'Telegram')
      }
      case 'budget':
        return this.agentsArg(args[0])
          .map(i => {
            const b = this.store.agent(i)!
            const v = budgetView(this.store, i, b.settings, b.dryRun || !this.executor.liveEnabled, new Date())
            return `${agentName(i)} (${v.dryRun ? 'dry-run ledger' : 'live'}): today $${v.spentTodayUsd.toFixed(2)}/${v.dailyCapUsd} (game day ${v.gameDay}), month $${v.spentMonthUsd.toFixed(2)}/${v.monthlyBudgetUsd}, setup $${v.spentSetupUsd.toFixed(2)}/${v.setupBudgetUsd}`
          })
          .join('\n')
      case 'ask': {
        const strategist = this.strategist
        if (!strategist) return `no strategist (${this.strategistOff()})`
        const provider = providerOf(strategist.model)
        const first = numberToIndex(args[0])
        const active = this.store.agents()
        if (!active.length) return 'every agent is retired: restore one in the dashboard first'
        // A number that names an agent picks it (a retired one is refused); otherwise the first active agent.
        const index = first !== undefined && this.store.agent(first) ? this.agentsArg(args[0])[0]! : active[0]!.index
        const question = first !== undefined ? raw.slice(args[0]!.length).trim() : raw
        if (!question) return 'usage: /ask [N] question'
        const snap = await takeSnapshot({ chain: this.chain, fox: this.fox }, { wallet: this.wallet(index) })
        const about = active.length > 1 ? { index, teams: this.teamsText({ index, snapshot: snap }), named: first !== undefined } : undefined
        const { answer, usd } = await strategist.ask(snap, question, about).catch((err: unknown) => {
          throw new Error(describeModelError(err, provider))
        })
        this.addModelUsd(usd)
        // Labelled with the agent the owner numbered; without a number the answer may be about any team or all (ASK-LABEL).
        return first !== undefined ? `${agentName(index)}: ${untappable(answer)}` : untappable(answer)
      }
      case 'do': {
        const [i] = this.agentsArg(args[0])
        const request = raw.slice(args[0]?.length ?? 0).trim()
        if (!request) return 'usage: /do N <request or action JSON>'
        if (this.stopping) return 'the service is stopping; try again after the restart'
        if (request.startsWith('{')) {
          // A phone's keyboard makes the quotes curly (DO-QUOTES-1); parseAction checks every field either way.
          const planned: PlannedAction = { action: parseAction(JSON.parse(straightQuotes(request))), reason: 'owner (Telegram /do)', byOwner: true }
          const snap = await takeSnapshot({ chain: this.chain, fox: this.fox }, { wallet: this.wallet(i!) })
          // The answer is the result itself, in every Telegram mode: an owner who hears nothing might ask twice.
          const [r] = await this.executor.run(this.store.agent(i!)!, this.wallet(i!), snap, [planned])
          return r ? resultText(i!, r) : 'nothing ran'
        }
        // Paused, the kill switch, a plan still running: the owner hears why, not "planning" (LIFE-4).
        const refusal = this.tickRefusal(i!, request)
        if (refusal) return refusal
        void this.tick(i!, request, { loud: true })
        return `${agentName(i!)}: planning "${request}"`
      }
      case 'strategy': {
        const targets = this.agentsArg(args[0])
        const text = raw.slice(args[0]?.length ?? 0).trim()
        if (!text) return targets.map(i => `${agentName(i)}: ${this.store.agent(i)!.settings.strategy}`).join('\n\n')
        const patch = validateSettingsPatch({ strategy: STRATEGY_PRESETS[text] ?? text })
        for (const i of targets) {
          this.store.updateSettings(i, patch)
          this.store.log({ agentIndex: i, kind: 'control', status: 'info', summary: 'strategy replaced (Telegram /strategy)' })
        }
        return `strategy set for ${whichAgents(targets)}`
      }
      case 'summary': {
        const today = zoneDate(Date.now(), this.summaryZone)
        // The day's check of FoxLeague's manual, the one already made today if there is one; this reply carries its line.
        await this.manualWatch.today(Date.now(), { quiet: true }).catch(() => null)
        return args[0] === 'today' ? this.summary(today, { soFar: true }) : this.summary(dayBefore(today))
      }
      case 'updates': {
        const to = args[0]?.toLowerCase()
        if (to !== 'daily' && to !== 'all') return `Telegram updates: ${this.updatesMode()} (${this.updatesMode() === 'daily' ? `plans and action results wait for the summary at ${String(this.summaryHour).padStart(2, '0')}:00 ${this.summaryZone}` : 'every update as it happens'}). Change with /updates daily or /updates all.`
        this.store.setKv('telegram_updates', to)
        this.store.log({ agentIndex: null, kind: 'control', status: 'info', summary: `Telegram updates set to ${to} (Telegram)` })
        return to === 'daily' ? `Done: plans and action results now wait for the summary at ${String(this.summaryHour).padStart(2, '0')}:00 ${this.summaryZone}. Urgent messages and top-up codes still come at once.` : 'Done: every plan and action result comes as it happens.'
      }
      case 'upgrade':
        // The owner's own chat asks: only a release signed by the maintainers and newer than this one is ever installed.
        try {
          return await this.updater.begin('Telegram')
        } catch (err) {
          if (!(err instanceof UpdateError)) throw err
          return `No update was started: ${err.message}.`
        }
      case 'topup': {
        const [first, amount] = args
        if (!first) return this.topups.listText()
        if (/^\d{6}$/.test(first)) return this.topups.approve(first, amount)
        if (first === 'all') return 'one agent at a time: /topup N, then /topup <code> to approve'
        const [i] = this.agentsArg(first)
        const row = this.store.agent(i!)!
        // Read without the low-funds check: that check may offer a top-up of its own, and two codes would go out.
        const snap = await takeSnapshot({ chain: this.chain, fox: this.fox }, { wallet: this.wallet(i!) })
        const playable = playableUsd(snap, row.settings.egldGasReserve)
        if (playable === null) return `${agentName(i!)}'s wallet could not be read right now; try again in a minute`
        return this.topups.offer(row, playable, snap.prices?.egldUsd ?? 0, 'owner')
      }
      case 'keys': {
        if (args[0] === 'test') return (await this.testKeys()).map(c => `${c.ok ? 'OK' : 'FAIL'}  ${c.text}`).join('\n')
        return [
          ...this.keyStatus().map(k => `${k.label}: ${k.masked || 'not set'}${k.source ? ` (${k.source})` : ''}`),
          'Change keys in the web UI admin panel, never in a chat.',
        ].join('\n')
      }
      case 'kill': {
        const on = args[0]?.toLowerCase()
        if (on !== 'on' && on !== 'off') return 'usage: /kill on|off'
        this.store.setKillSwitch(on === 'on')
        return `kill switch ${on}`
      }
      case 'clear':
        return this.clearChat('Telegram')
      case 'log':
        // A record, so no row offers a command: each one can repeat a title, the manager's summary of a strategy too.
        return this.store
          .activity(args[0] ? this.agentsArg(args[0])[0]! : null, 12)
          .map(r => `${r.at.slice(5, 16)} ${r.agentIndex === null ? '-' : `a${r.agentIndex + 1}`} [${r.status}] ${(r.kind === 'plan' ? untappable(r.summary) : foreign(r.summary)).slice(0, 200)}`)
          .join('\n') || 'no activity yet'
      default:
        return `unknown command /${cmd} (see /help)`
    }
  }
}

/** An action's result as the owner reads it: what FoxLeague answered can quote another player's title, so it stays on its line and has nothing to tap (SEC-35, SEC-37). */
function resultText(index: number, r: ExecutionResult): string {
  return formatResult(index, { ...r, summary: foreign(r.summary), reason: foreign(r.reason ?? '') })
}

/** One line naming the retired agents for /status and the start message (empty without any). */
function retiredLine(retired: AgentRow[]): string {
  return retired.length ? `\n${retired.length} retired (${whichAgents(retired.map(b => b.index))}): restore them in the dashboard, Retired` : ''
}

if (import.meta.main) {
  keepServiceLogBounded(loadConfig().dataDir)
  const service = new Service(loadConfig())
  service.start().catch(err => {
    // Changed recovery words: what to do, without a stack trace around it.
    console.error(err instanceof ChangedWordsError || err instanceof AlreadyRunningError ? err.message : err)
    process.exit(1)
  })
  let exiting = false
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      if (exiting) return
      exiting = true
      service.notify('foxleague-agent stopping')
      void service.stop().finally(() => setTimeout(() => process.exit(0), 1500))
    })
  }
  process.on('unhandledRejection', err => service.panic(err))
}

