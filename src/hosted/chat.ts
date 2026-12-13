// The hosted chat (plan of 2026-12-12, sections 4.4 and 4.5): a player asks the team's manager in the app, and the host
// answers on its next tick. One model call a message, with the same tools and system block as a plan (one cache for
// both); its only tool read is propose_strategy, offered to the player with an Apply button (a submit_plan call is
// never read). Each call is metered like a plan (kind chat). FoxLeague's backend route is stream A-8 and not built yet:
// the host is written against the shape in backend.ts (GET /api/agent/host/chat, POST /api/agent/host/chat/{id}/reply).
//
// - At most CHAT_PER_DAY (10) answers a 14:00 UTC game day for each team, counted by the host (the backend's own count of
//   A-8 stays the first gate) and fewer when the Admin band says fewer. Past them the player gets a fixed answer.
// - Past the slow band of the period (no chat there, meter.ts), at the stop band and at the fleet's day cap: a fixed
//   answer and no model call. With FoxLeague's chat switch off the host does not even read the messages.
// - Usage the backend could not record holds the team's next message until it is (unknown is not zero).
// - A reply is written down before it is sent: one the backend did not take is sent again on later ticks, and the model
//   is never asked twice for one message. A call that fails is tried once more on the next tick, then answered with a
//   fixed text.
// - The request names no wallet (request.ts scrub) and frames the team's data and the earlier lines as data. A strategy
//   over FoxLeague's 1,500 characters (settings.ts strategyOf, the backend's own rule) is not offered: the reply says so.

import { renderDigest } from '../snapshot/digest.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import type { Store } from '../store/db.ts'
import { SNAPSHOT_HEADING, type HostedChatAnswer } from '../strategist/strategist.ts'
import { BYTES_PER_TOKEN } from '../strategist/edition.ts'
import { gameDayStart } from '../executor/match-starts.ts'
import { cut } from '../util/text.ts'
import { HostBackendError, type ChatReplyBody, type HostBackendClient, type HostChatMessage, type HostTeams, type HostTeamView } from './backend.ts'
import { usageBody } from './backend-body.ts'
import { HOSTED } from './constants.ts'
import type { HostMemory, UsageReport } from './host.ts'
import { HARD_TOTAL_TOKENS, scrub, systemTokens } from './request.ts'
import { strategyOf } from './settings.ts'

/** Answers a team gets in a game day: a limit FoxLeague sets, never the player (plan section 4.4). */
export const CHAT_PER_DAY = HOSTED.chatPerDay
/** The game day of the count starts at FoxLeague's daily reset. */
export const CHAT_RESET_HOUR_UTC = 14
/** The longest reply sent to the player. */
const REPLY_MAX = 4_000
/** Calls a message may fail before it gets a fixed answer. */
const ASKS_PER_MESSAGE = 2

const FIXED = {
  notRunning: 'The manager does not run for your team now.',
  slowed: "Your manager's AI budget for this period is nearly used up: plans go on less often until the period renews; chat is back then.",
  stopped: "Your manager's AI budget for this period is used up: chat is back when the period renews.",
  fleet: "FoxLeague's managers have used today's AI allowance: ask again after midnight UTC.",
  count: (n: number) => `You have used today's ${n} messages to your manager; the count starts again at ${CHAT_RESET_HOUR_UTC}:00 UTC.`,
  failed: 'Your manager could not answer just now: please ask again.',
}

// ---- what the host remembers of the chat ----

interface ChatState {
  /** When the model was asked for each team, in ms (the last two days): the count of the game day. */
  asked: Record<string, number[]>
  /** Replies written but not taken by the backend yet, by message id. */
  replies: Record<string, { body: ChatReplyBody; at: number }>
  /** Calls that failed, by message id. */
  failures: Record<string, { n: number; at: number }>
}

const CHAT_KEY = 'hosted_chat'
const KEEP_MS = 3 * 86_400_000

function loadChat(store: Store): ChatState {
  try {
    const raw = JSON.parse(store.getKv(CHAT_KEY) ?? '{}') as Partial<ChatState>
    return { asked: raw.asked ?? {}, replies: raw.replies ?? {}, failures: raw.failures ?? {} }
  } catch {
    // An unreadable record could hold this game day's count: the chat waits rather than answer past the limit.
    throw new Error('the record of the chat cannot be read: no message is answered until it is repaired (the day\'s count is unknown)')
  }
}

function saveChat(store: Store, s: ChatState, now: number): void {
  for (const [k, v] of Object.entries(s.asked)) {
    const kept = v.filter(t => now - t < 2 * 86_400_000)
    if (kept.length) s.asked[k] = kept
    else delete s.asked[k]
  }
  for (const [k, v] of Object.entries(s.replies)) if (now - v.at > KEEP_MS) delete s.replies[k]
  for (const [k, v] of Object.entries(s.failures)) if (now - v.at > KEEP_MS) delete s.failures[k]
  store.setKv(CHAT_KEY, JSON.stringify(s))
}

/** The team's answers since the game day began. */
export function chatsToday(asked: number[] | undefined, now: Date): number {
  const since = gameDayStart(now, CHAT_RESET_HOUR_UTC).getTime()
  return (asked ?? []).filter(t => t >= since && t <= now.getTime()).length
}

// ---- the request ----

export interface HostedChatInput {
  message: string
  strategy: string
  /** The team's hosted digest, or null when the team could not be read just now. */
  digest: string | null
  recent: HostChatMessage['recent']
  /** The team's own address and user id: written "your team" wherever they appear. */
  own: { address: string; userId: number | null }
}

const tokensOf = (text: string) => Math.ceil(Buffer.byteLength(text, 'utf8') / BYTES_PER_TOKEN)

/** The chat request of a hosted team, scrubbed; without the team's data when the whole prompt would be too large. */
export function renderHostedChat(c: HostedChatInput): string {
  const render = (digest: string | null): string =>
    scrub(
      [
        "## Chat with the player (FoxLeague's app); not a planning tick, plan no actions",
        `Do not call submit_plan. If the message gives direction on how your team should play, call propose_strategy once with the complete revised strategy (agents: [1]); the player confirms with an Apply button. If it is only a question or small talk, answer briefly in plain text and do not call the tool. A strategy is at most ${HOSTED.strategyMaxChars} characters: keep what still applies from the current one and the level name it starts with. The money limits, the level, the plan window, auto-approve and the model are set in the app or fixed by FoxLeague: you cannot change them; say so if asked. The player signs every payment in the app: you sign nothing. Write only the reply itself, to the player. Reply in a few sentences in the language the player's message below is written in (English if that is unclear): never pick a language from team names, player names or anything else.`,
        "## Your team's current strategy",
        c.strategy,
        SNAPSHOT_HEADING,
        digest === null ? "(your team's data could not be read just now)" : `<<<SNAPSHOT\n${digest}\nSNAPSHOT>>>`,
        // The earlier lines are framed and indented: a quote inside them can never pass for a heading or a new message.
        ...(c.recent.length ? ["## Recent chat (oldest first; the player's current message is the one after this block)", '<<<CHAT', ...c.recent.map(r => `${r.from}: ${r.text.replace(/\n/g, '\n    ')}`), 'CHAT>>>'] : []),
        "## The player's message",
        c.message,
      ].join('\n'),
      c.own,
    )
  const full = render(c.digest)
  return systemTokens() + tokensOf(full) <= HARD_TOTAL_TOKENS ? full : render(null)
}

// ---- one tick of the chat ----

export interface ChatDeps {
  backend: Pick<HostBackendClient, 'chatInbox' | 'postChatReply' | 'postUsage'>
  ents: Pick<HostTeams, 'teams' | 'bands' | 'fleet_cap_reached'>
  chatter: { chatFromRequest(request: string): Promise<HostedChatAnswer> }
  /** A fresh snapshot of the team (no research). */
  snapshot(userId: number): Promise<AgentSnapshot>
  /** Where the team's AI spend of the period stands against the bands (meter.ts): chat only while open. */
  meter(t: HostTeamView): 'open' | 'slowed' | 'stopped'
  /** The team's current strategy, as its plans read it. */
  strategy(t: HostTeamView): string
  memory: HostMemory
  store: Store
  now(): Date
  log(line: string): void
}

export type ChatOutcome = 'answered' | 'fixed answer' | 'waiting' | 'resent' | 'failed'

/** Answers the messages the backend lists: never throws for one message; its failure waits for the next tick. */
export async function answerChats(d: ChatDeps): Promise<Record<number, ChatOutcome>> {
  const state = loadChat(d.store)
  const now = d.now()
  const save = () => saveChat(d.store, state, now.getTime())
  const out: Record<number, ChatOutcome> = {}
  const messages = await d.backend.chatInbox()
  const teams = new Map(d.ents.teams.map(t => [t.user_id, t]))
  const limit = Math.max(0, Math.min(CHAT_PER_DAY, Math.floor(d.ents.bands.chat_per_day)))
  /** Teams whose usage is not recorded yet: their messages wait. */
  const held = new Set<number>()
  const views = new Map<number, Promise<{ digest: string | null; own: HostedChatInput['own'] }>>()
  const deliver = async (m: HostChatMessage, body: ChatReplyBody): Promise<boolean> => {
    try {
      await d.backend.postChatReply(m.id, body)
    } catch (err) {
      // It has its reply already (an earlier post that was taken although its answer was lost): nothing left to send.
      if (!(err instanceof HostBackendError && err.code === 'AGENT_CHAT_ANSWERED')) {
        d.log(`team ${m.user_id}: the reply to message ${m.id} was not taken: sent again next tick (${err instanceof Error ? cut(err.message, 200) : String(err)})`)
        return false
      }
    }
    delete state.replies[String(m.id)]
    save()
    return true
  }
  const fixed = async (m: HostChatMessage, text: string): Promise<void> => {
    out[m.id] = (await deliver(m, { user_id: m.user_id, text, strategy: null, changes: null, usage_id: null })) ? 'fixed answer' : 'failed'
  }
  for (const m of messages) {
    const pending = state.replies[String(m.id)]
    if (pending) {
      out[m.id] = (await deliver(m, pending.body)) ? 'resent' : 'failed'
      continue
    }
    const t = teams.get(m.user_id)
    if (!t) {
      await fixed(m, FIXED.notRunning)
      continue
    }
    const meter = d.meter(t)
    if (meter !== 'open') {
      await fixed(m, meter === 'stopped' ? FIXED.stopped : FIXED.slowed)
      continue
    }
    if (d.ents.fleet_cap_reached) {
      await fixed(m, FIXED.fleet)
      continue
    }
    if (chatsToday(state.asked[String(t.user_id)], now) >= limit) {
      await fixed(m, FIXED.count(limit))
      continue
    }
    if (held.has(t.user_id) || !(await recorded(d, t.user_id))) {
      held.add(t.user_id)
      out[m.id] = 'waiting'
      continue
    }
    const failures = state.failures[String(m.id)]?.n ?? 0
    if (failures >= ASKS_PER_MESSAGE) {
      await fixed(m, FIXED.failed)
      continue
    }
    // One snapshot a team a tick, however many of its messages wait.
    let read = views.get(t.user_id)
    if (!read) {
      read = d.snapshot(t.user_id).then(
        snap => ({ digest: renderDigest(snap, { hosted: true, tickMinutes: HOSTED.tickMinutes }), own: { address: snap.agent.address, userId: snap.profile?.id ?? null } }),
        err => {
          d.log(`team ${t.user_id}: chat without the team's data (${err instanceof Error ? cut(err.message, 200) : String(err)})`)
          return { digest: null, own: { address: t.wallet, userId: null } }
        },
      )
      views.set(t.user_id, read)
    }
    const { digest, own } = await read
    const request = renderHostedChat({ message: m.text, strategy: d.strategy(t), digest, recent: m.recent, own })
    // Counted before the call: a call that fails after the model answered may still be paid.
    const asks = (state.asked[String(t.user_id)] ??= [])
    asks.push(now.getTime())
    save()
    let answer: HostedChatAnswer
    try {
      answer = await d.chatter.chatFromRequest(request)
    } catch (err) {
      state.failures[String(m.id)] = { n: failures + 1, at: now.getTime() }
      save()
      out[m.id] = 'failed'
      d.log(`team ${t.user_id}: the manager could not answer message ${m.id} (${err instanceof Error ? cut(err.message, 200) : String(err)})`)
      continue
    }
    const usage: UsageReport = { kind: 'chat', model: HOSTED.model, effort: HOSTED.effort, inputTokens: answer.usage.inputTokens, outputTokens: answer.usage.outputTokens, cacheReadTokens: answer.usage.cacheReadTokens, cacheWriteTokens: answer.usage.cacheWriteTokens, usd: answer.usage.usd }
    let usageId: number | null = null
    try {
      usageId = (await d.backend.postUsage(usageBody(t.user_id, usage))).usage_id
    } catch {
      // Kept and recorded on a later tick; the team's next message waits until then.
      d.memory.unrecorded.set(t.user_id, usage)
      held.add(t.user_id)
    }
    let strategy: string | null = null
    let changes: string | null = null
    let note = ''
    if (answer.outcome === 'reply' && answer.proposal) {
      try {
        strategy = strategyOf(answer.proposal.strategy)
        changes = answer.proposal.changes || null
      } catch {
        note = `\n\n(The strategy your manager wrote is longer than ${HOSTED.strategyMaxChars.toLocaleString('en-US')} characters: it is not offered. Ask for a shorter one.)`
      }
    }
    const body: ChatReplyBody = { user_id: t.user_id, text: cut(`${answer.reply}${note}`, REPLY_MAX), strategy, changes, usage_id: usageId }
    state.replies[String(m.id)] = { body, at: now.getTime() }
    save()
    d.store.log({ agentIndex: t.user_id, kind: 'chat', status: 'info', summary: `chat message ${m.id} answered${strategy ? ' with a strategy to apply' : ''} (${answer.outcome})`, detail: { messageId: m.id, usageId, usd: usage.usd, outcome: answer.outcome } })
    out[m.id] = (await deliver(m, body)) ? 'answered' : 'failed'
  }
  return out
}

/** Records the team's unrecorded usage first; false when it still is not. */
async function recorded(d: ChatDeps, userId: number): Promise<boolean> {
  const u = d.memory.unrecorded.get(userId)
  if (!u) return true
  try {
    await d.backend.postUsage(usageBody(userId, u))
  } catch {
    return false
  }
  d.memory.unrecorded.delete(userId)
  return true
}
