// What one more yellow card costs the cards of the saved 18 that stand one from a ban (BAN-1). The snapshot had the yellow
// cards, the hours of a ban and our matches each on a line of their own; this puts them together for the plan. Numbers and
// parsed times only, tournaments by id: nothing other players wrote is read here. What could not be read is said so.

import { cardBansLive } from '../foxleague/levels.ts'
import type { FoxConfig } from '../foxleague/types.ts'
import type { AgentSnapshot, PlayerView } from './snapshot.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** The longest ban taken as read, in hours: a year. More is no ban FoxLeague means, and its end could be past the last date there is (R168B-1). */
const MAX_BAN_HOURS = 366 * 24

/** Hours of a ban and the kickoff from which a match makes one that long (as served, a readable time). */
export interface BanHours {
  hours: number
  from: string
}

/**
 * How long a ban lasts as `card_bans` serves it (digest.ts, banTime, has the rules): `none` while a ban has no time,
 * `unread` when the numbers are not what FoxLeague writes, else the first rule and the one after it.
 */
export function readBanTime(b: NonNullable<FoxConfig['card_bans']>): 'none' | 'unread' | { first: BanHours; next: BanHours | null } {
  const hours: unknown = b.ban_min_hours
  const from: unknown = b.ban_min_hours_live_from
  if ((from === undefined && hours === undefined) || from === null || hours === 0) return 'none'
  const isHours = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= MAX_BAN_HOURS
  const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
  const nextHours: unknown = b.ban_min_hours_next
  const nextFrom: unknown = b.ban_min_hours_next_live_from
  const oneRule = (nextHours === undefined && nextFrom === undefined) || (nextHours === null && nextFrom === null)
  const next = !oneRule && isHours(nextHours) && isTime(nextFrom) ? { hours: nextHours, from: nextFrom } : null
  if (!isHours(hours) || !isTime(from) || (!oneRule && !next)) return 'unread'
  return { first: { hours, from }, next }
}

/**
 * Until when a ban made by a match that kicks off then keeps a card out, as FoxLeague writes its `suspended_until`: the
 * hours from that kickoff, and one minute more under the second rule, so a match exactly the hours later is missed too.
 * Null: that kickoff comes before the first rule, its ban has no time.
 */
function banUntil(rule: { first: BanHours; next: BanHours | null }, kickoff: number): number | null {
  const first = Date.parse(rule.first.from)
  if (rule.next && kickoff >= Math.max(first, Date.parse(rule.next.from))) return kickoff + rule.next.hours * HOUR + MINUTE
  return kickoff >= first ? kickoff + rule.first.hours * HOUR : null
}

/** A coming match of ours with its lineup still open that is no 1v1; `cup` is false when its tournament's size is unread. */
interface Coming {
  id: number
  kickoff: number
  cup: boolean
}

/** Those matches by kickoff, and how many more there are whose time could not be read. */
function comingMatches(s: AgentSnapshot, now: number): { rows: Coming[]; untimed: number } {
  const mine = [...(s.auth?.myTournaments?.active ?? []), ...(s.auth?.myTournaments?.completed ?? [])]
  const rows: Coming[] = []
  let untimed = 0
  for (const m of s.auth?.upcoming?.matches ?? []) {
    const teams: unknown = mine.find(t => t.id === m.tournament_id)?.max_teams
    if (m.locked === true || m.phase !== 'upcoming' || teams === 2) continue
    const lock = Date.parse(String(m.strategy_locks_at))
    const kickoff = Date.parse(String(m.scheduled_at))
    if (!Number.isFinite(lock) || !Number.isFinite(kickoff)) untimed++
    else if (lock > now) rows.push({ id: m.tournament_id, kickoff, cup: typeof teams === 'number' && teams > 2 })
  }
  return { rows: rows.sort((x, y) => x.kickoff - y.kickoff), untimed }
}

/** The first of these matches the card can play: its place in the list, 'none' or 'unknown'. */
function nextFor(p: PlayerView, rows: Coming[]): number | 'none' | 'unknown' {
  if (p.disciplineUnread || p.transferLockedUntil === 'unknown') return 'unknown'
  // A ban to serve takes the next tournament match; whether the first one is one must be known.
  if (p.suspended && rows[0] && !rows[0].cup) return 'unknown'
  const free = Math.max(...[p.injuredUntil, p.suspendedUntil, p.transferLockedUntil].map(t => (t ? Date.parse(t) : -Infinity)))
  if (Number.isNaN(free)) return 'unknown'
  const at = rows.findIndex((m, i) => m.kickoff >= free && !(p.suspended && i === 0))
  return at < 0 ? 'none' : at
}

/** A number FoxLeague serves, or "unknown": a text in its place is never printed (SEC-33). */
const num = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : 'unknown')
/** A time to the minute; one past the last date there is never fails the digest (R168B-1). */
const minute = (ms: number) => (Number.isNaN(new Date(ms).getTime()) ? 'a time that could not be read' : new Date(ms).toISOString().slice(0, 16))
const named = (m: Coming) => `T${num(m.id)} at ${minute(m.kickoff)}${m.cup ? '' : ' (its size could not be read: a 1v1 does not count)'}`
/** The most matches named on one line; the number before them counts them all. */
const MATCHES_NAMED = 6

/** What a ban made in `rows[at]` costs: until when the card is out and which of our known matches it misses. */
function costText(rule: ReturnType<typeof readBanTime>, rows: Coming[], at: number, untimed: number): string {
  const { kickoff } = rows[at]!
  const later = rows.slice(at + 1)
  const untold = (n: number) => (n ? `, ${n} more could not be told (their tournament's size or time could not be read)` : '')
  const next = later[0] ? named(later[0]) : 'not listed yet'
  if (rule === 'unread') return `misses at least your next tournament match (${next})${untold(untimed)}; until when it is out could not be read`
  const until = rule === 'none' ? null : banUntil(rule, kickoff)
  if (until === null) return `misses your next tournament match (${next})${untold(untimed)}`
  const before = later.filter(m => m.kickoff < until)
  const cups = before.filter(m => m.cup)
  const list = `${cups.slice(0, MATCHES_NAMED).map(named).join(', ')}${cups.length > MATCHES_NAMED ? ` and ${cups.length - MATCHES_NAMED} more` : ''}`
  return `is out until ${minute(until)}: it misses ${cups.length ? `${cups.length} of your known tournament matches (${list})` : 'none of your known tournament matches'}${untold(before.length - cups.length + untimed)} and any match drawn later in the same tournament before then; at least your next tournament match whenever it is played`
}

/**
 * Each card of the saved eleven and bench that one more tournament yellow card would ban, named once: the match it would
 * be booked in, until when that ban keeps it out and which of our tournament matches fall before then. Cards with the
 * same next match share a line. Nothing while the bans are not live.
 */
export function banRiskLines(s: AgentSnapshot): string[] {
  const now = new Date(s.takenAt)
  const b = s.config?.card_bans
  if (!b || !cardBansLive(s.config, now)) return []
  const head = 'One yellow card from a ban in your 18: '
  const per: unknown = b.yellow_cards_per_ban
  if (typeof per !== 'number' || !Number.isInteger(per) || per < 1) return [`${head}unknown (how many yellow cards make a ban could not be read)`]
  const squad = s.players.filter(p => p.role !== 'reserve')
  const out: string[] = []
  const unread = squad.filter(p => p.yellowsUnread)
  const close = squad.filter(p => !p.yellowsUnread && p.banYellows >= per - 1)
  const cards = (list: PlayerView[]) => list.map(p => `#${num(p.nonce)} (${p.role === 'starter' ? 'XI' : 'bench'}, ${num(p.banYellows)} of ${per})`).join(', ')
  if (close.length && !s.auth?.upcoming) out.push(`${head}${cards(close)}: your coming matches could not be read, so what a ban costs is unknown`)
  else if (close.length) {
    const { rows, untimed } = comingMatches(s, now.getTime())
    const rule = readBanTime(b)
    const groups = new Map<number | 'none' | 'unknown', PlayerView[]>()
    for (const p of close) {
      const at = nextFor(p, rows)
      groups.set(at, [...(groups.get(at) ?? []), p])
    }
    const place = (k: number | 'none' | 'unknown') => (typeof k === 'number' ? k : k === 'none' ? rows.length : rows.length + 1)
    for (const [at, list] of [...groups].sort(([x], [y]) => place(x) - place(y))) {
      const what =
        at === 'unknown' ? 'which match the card plays next is unknown (its injury, its ban, its transfer lock or the size of a tournament could not be read)'
        : at === 'none' ? `no tournament match with an open lineup${rows.length ? ' that the card can play' : ''} is listed now${untimed ? ` (${untimed} more with a time that could not be read)` : ''}`
        : `booked in the next tournament match with an open lineup${at > 0 ? ' that the card can play' : ''}, ${named(rows[at]!)}, such a card ${costText(rule, rows, at, untimed)}`
      out.push(`${head}${cards(list)}: ${what}`)
    }
  }
  if (unread.length) out.push(`Yellow cards of ${unread.map(p => `#${num(p.nonce)}`).join(', ')} in your 18 unknown (they could not be read): each may be one yellow card from a ban`)
  return out
}
