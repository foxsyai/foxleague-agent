// Compact text rendering of a snapshot: for the CLI, Telegram and the strategist's prompt.

import { banTimeLive, cardBansLive, eloPairCapLive, fusionMode, leaveLockLive, levelsLive, organizerFeesLive, referralLive, shopDiscountLive, squadReplacementLive } from '../foxleague/levels.ts'
import { SMALLEST_ESTIMATE_MIN, ceilMinute, floorMinute, freeGaps, planLeadMs } from '../executor/slots.ts'
import { CREATE_START_MAX_MS, OFFERED_START_MIN_MS, PUBLIC_DEADLINE_MIN_MS } from '../executor/actions.ts'
import { OFFERED_STARTS_WHY, calendarLines, createsClosed, judgeGaps, ownTeamJudged, type GapRun } from './calendar.ts'
import { ownTournamentLines } from './own-tournaments.ts'
import { banRiskLines, readBanTime } from './ban-risk.ts'
import { MAX_TICK_MINUTES } from '../store/settings.ts'
import { auctionMinRaisePercent, cardOvrShown, casualCostRefusal, conditionAtStart, elevenFor1v1, elevenOvrToday, isTargeted, ownWaiting1v1s, paidSessionsToday, judgeField, lineupPositionsOk, lineupStrength, outInjured, outOfEdition, rosterUnread, scheduleRefusal, scheduleSpanMinutes, shopPrice, shopRateBp, squadShort, LK_KNOCKOUT_MATCHES, LK_KNOCKOUT_PLACES, LK_LEAGUE_MATCHES, MAX_1V1_PER_OPPONENT_WEEK, MAX_1V1_STRENGTH_RATIO, MIN_1V1_CHANCE, XP_BOOSTER_RENEW_HOURS, FIELD_LIMIT, STRONGER_ELO, STRONGER_SQUAD, TOP_REMOVAL_BEFORE_DEADLINE_MS, ovrTop, ownTopRoom, topDepositRefusal, topRemovalRefusal, topSeatsRefusal } from '../executor/rules.ts'
import { percent as chanceText, winChance } from './winchance.ts'
import { atomicToFloat, formatAtomic } from '../util/encoding.ts'
import { asSeen, cut } from '../util/text.ts'
import { agentName } from '../names.ts'
import { disciplineOf, fieldJudged, transferLockEnd, type AgentSnapshot, type PlayerView } from './snapshot.ts'
import { CASUAL_DAYS, ELO_BAND, EVEN_BAND, formationsToTest, LEAGUE_DAYS, LEAGUE_MIN_PLAYED, LEAGUE_TEAMS, type FormationRecordRow } from './formations.ts'
import { gateLine, matchGate, type MatchGate } from '../foxleague/gate.ts'
import { unknownSwitchLines } from '../foxleague/config-watch.ts'
import { MATCH_ID, hasStadiums, seatsText, stadiumChance, stadiumEdge, stadiumPrice, stadiumsFrom } from '../foxleague/stadiums.ts'
import type { FoxConfig, PrizeSplit, ShopStatus, Tournament } from '../foxleague/types.ts'

/**
 * What reads as a double quote after asSeen: the ASCII one, the typographic ones, guillemets, the marks of other scripts
 * with their look-alikes, plus two or more single quotes, primes, accents or apostrophe-like letters in a row (asSeen
 * writes a double prime as two and an acute accent as a space and a combining one; R1220B-3 added U+2760, U+05F2, U+02F6
 * and the doubled grave and acute accents, modifier accents, turned and reversed commas, Hebrew geresh, saltillos and
 * heavy comma ornaments). A list made by hand and partial: Unicode names no class for "looks like a double quote" and
 * the frame is the real guard. One single quote stays as it is.
 */
const DOUBLE_QUOTES = /["\u201c-\u201f\u00ab\u00bb\u301d-\u301f\u3003\u2e42\u275d\u275e\u2760\u{1f676}-\u{1f678}\u02ba\u02ee\u02f6\u05f2\u05f4]| \u030b|(?: \u0301){2,}|['`\u00b4\u2018-\u201b\u2032\u2035\u02b9\u02bb\u02bc\u02bd\u02c8\u02ca\u02cb\u05f3\ua78b\ua78c\u275b\u275c\u275f]{2,}/gu

/**
 * Text written by other players or servers (titles, team, card and listing names, error messages) as
 * data: control characters and line breaks become spaces, so it can never open a heading or a line of
 * its own in the prompt, and it is cut to a short length. Double quotes of every kind are swapped so a value cannot
 * close the quotes around it (SEC-34); the snapshot fence (<<<SNAPSHOT, SNAPSHOT>>>) and heading marks cannot be
 * written at all, not even with invisible characters between the letters or in fullwidth forms (asSeen, R2T-3). It is
 * cut on whole characters: half of an emoji would make the whole plan request unreadable for the model's API (audit
 * 2026-11-16, ATK-4).
 */
export function txt(v: unknown, max = 40): string {
  const s = asSeen(String(v ?? ''))
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')
    .replace(DOUBLE_QUOTES, "'")
    .replace(/#+/g, '')
    .replace(/<{2,}/g, '<')
    .replace(/>{2,}/g, '>')
    .replace(/SNAPSHOT/gi, 'snapshot')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > max ? `${cut(s, max - 1)}…` : s
}

/**
 * A word FoxLeague serves from a list of its own (a tier, a format, a status, a phase, a league, a position, a rarity, a
 * formation, a match kind): printed as served only with the shape of one (letters, digits, `_`, `-` and `+`, no space),
 * anything else through txt(). FoxLeague's server is the only one who writes them, but its words sit inside the fence
 * too (audit 2026-11-16, ATK-5).
 */
export function word(v: unknown, max = 24): string {
  return typeof v === 'string' && v.length <= max && /^[A-Za-z0-9][A-Za-z0-9_+-]*$/.test(v) ? v : txt(v, max)
}

/**
 * Our own words that quote FoxLeague's (a refusal of the rules naming a formation or a position): one line, no fence
 * marker, `#` and quotes kept (ATK-5).
 */
function oneLine(v: string, max = 300): string {
  const s = asSeen(v).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/<{2,}/g, '<').replace(/>{2,}/g, '>').replace(/SNAPSHOT/gi, 'snapshot').replace(/\s+/g, ' ').trim()
  return s.length > max ? `${cut(s, max - 1)}…` : s
}

/** A time FoxLeague serves (`2026-11-16T14:00:00Z`): printed as served only with the shape of one, else through txt() (ATK-5). */
export function when(v: unknown): string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(v) ? v : txt(v, 40)
}

/**
 * A number FoxLeague serves, or unknown when it is none: a missing block field never fails the plan (OPEN-3), and a text
 * in a number's place is never printed (SEC-33): the API client casts the answers, it does not check them. `missing` is
 * what a field left out reads as, where the line says it another way.
 */
const known = (v: unknown, missing = 'unknown'): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : v === null || v === undefined ? missing : 'unknown')

/** A yes or no the registration line prints: true, false or `?` for anything else (SEC-33). */
const flag = (v: unknown): string => (typeof v === 'boolean' ? String(v) : '?')

const SHORT: Record<string, string> = { speed: 'spd', accuracy: 'acc', defense: 'def', power: 'pow', control: 'ctl', vision: 'vis', stamina: 'sta' }
/** XP a stat's pool needs for +1 (FoxLeague's stat bump), and the pool from which the squad line shows it. */
export const XP_PER_POINT = 2000
export const XP_SHOWN_FROM = 1500

/** A stat's pool is shown only when a few sessions or a match bring the point, and only below the rarity cap (XP on a capped stat is lost). */
function statLine(p: PlayerView): string {
  return Object.keys(SHORT)
    .map(s => {
      const synced = p.synced[s] ?? 0
      const live = p.live[s] ?? 0
      const xp = p.xp?.[s]
      const pool = typeof xp === 'number' && xp >= XP_SHOWN_FROM && xp < XP_PER_POINT && live < p.cap ? ` (${xp}/${XP_PER_POINT})` : ''
      return `${SHORT[s]} ${known(synced)}${live !== synced ? `>${known(live)}` : ''}${pool}`
    })
    .join(' ')
}

/**
 * A card's ban as the plan reads it: a ban to serve (`word`: out of the team's next tournament match of more than 2
 * teams) and, while it is ahead, the ban's time (out of every such match that kicks off before it; FoxLeague #923). A
 * card with neither gives nothing.
 */
function suspension(p: Pick<PlayerView, 'suspended' | 'suspendedUntil'>, word: string): string {
  if (p.suspendedUntil) return `${word}-until ${p.suspendedUntil.slice(0, 16)} (${p.suspended ? 'and a ban to serve' : 'ban served'})`
  return p.suspended ? word : ''
}

/**
 * One card. With its rarity's match gate, the competitive matches read "played+credit of gate" and "at-gate" marks a
 * card that can be fused or listed. `perBan`: the yellow cards of a ban (FoxLeague's config), for the count toward one.
 */
export function playerLine(p: PlayerView, gate?: MatchGate, perBan?: number): string {
  const tags = [
    p.role === 'starter' ? `XI#${known(p.slot)}` : p.role === 'bench' ? 'bench' : 'res',
    p.dirty ? 'dirty' : '',
    p.listed ? 'LISTED' : '',
    p.transferLockedUntil ? `locked-until ${p.transferLockedUntil.slice(0, 16)}` : '',
    p.injuredUntil ? `INJURED-until ${p.injuredUntil.slice(0, 16)}` : '',
    suspension(p, 'SUSPENDED'),
    p.yellowsUnread ? 'yellow-unknown' : p.banYellows > 0 ? `yellow ${p.banYellows}${typeof perBan === 'number' && perBan > 0 ? `/${perBan}` : ''}` : '',
    p.disciplineUnread ? 'injury-and-ban-unknown' : '',
    p.fusionReadyAt === 'unknown' ? 'fusion-cooldown-unknown' : p.fusionReadyAt ? `fusion-cooldown-until ${p.fusionReadyAt.slice(0, 16)}` : '',
    gate && p.competitiveMatches >= gate.floor && p.competitiveMatches + p.fusionMatchCredit >= gate.gate ? 'at-gate' : '',
  ].filter(Boolean)
  const comp = (p.fusionMatchCredit ? `${known(p.competitiveMatches)}+${known(p.fusionMatchCredit)} credit` : known(p.competitiveMatches)) + (gate ? ` of ${known(gate.gate)}` : '')
  return `#${known(p.nonce)} ${txt(p.name, 30)} ${word(p.position)} ${word(p.rarity)}(cap ${known(p.cap)}) cond ${known(p.condition)} age ${known(p.ageYears)} comp ${comp} | ${statLine(p)} | tot ${known(p.syncedTotal)} [${tags.join(',')}]`
}

/**
 * The XP booster as FoxLeague's shop status reports it (flat fields). An unreadable status is said to be unknown,
 * never "none active". The expiry is printed as parsed, so no raw server text reaches the prompt.
 */
export function boosterLine(shop: ShopStatus | null | undefined, takenAt: string): string {
  if (!shop || typeof shop.xp_booster_active !== 'boolean') return 'XP booster: status unknown (shop status could not be read)'
  if (!shop.xp_booster_active) return 'XP booster: none active'
  const until = typeof shop.xp_booster_expires_at === 'string' ? Date.parse(shop.xp_booster_expires_at) : NaN
  if (!Number.isFinite(until)) return 'XP booster active, expiry unknown (no new one is bought until it is known)'
  const left = Math.max(0, (until - Date.parse(takenAt)) / 3600_000)
  return `XP booster active until ${new Date(until).toISOString()} (${left.toFixed(1)} h left; a new one restarts the 24 h and is refused while more than ${XP_BOOSTER_RENEW_HOURS} h are left)`
}

/**
 * The Shop's prices as the executor pays them (MNT-2b): the list prices FoxLeague's config serves and, while its
 * MetaStaking discount is live, this wallet's own prices and rate next to them (shopRateBp and shopPrice, the rules'
 * own). While the discount is live and the rate is unread, no price: the executor buys nothing in the Shop then.
 */
export function shopPriceLine(s: AgentSnapshot): string | null {
  const cfg = s.config
  if (!cfg) return null
  const now = new Date(s.takenAt)
  const p = cfg.shop_prices_foxsy
  const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
  const items: { name: string; list: number | null; unit: string; one: string }[] = [
    { name: 'XP booster', list: whole(p?.xp_booster), unit: '', one: '' },
    { name: 'Common pack', list: whole(cfg.common_pack_price_foxsy), unit: '', one: '' },
    { name: 'training slot', list: whole(p?.training), unit: ' each', one: ' for one' },
    { name: 'condition recovery', list: whole(p?.condition), unit: " for a card's 100 points", one: " for a card's 100 points" },
  ]
  const listed = (i: (typeof items)[number]) => `${i.name} ${i.list ?? 'unknown'}${i.unit}`
  const live = shopDiscountLive(cfg, now)
  const bp = shopRateBp(s.auth?.shop?.metastaking_discount_bp, cfg, now)
  if (!live && bp === 0) return `Shop prices (FOXSY): ${items.map(listed).join(', ')}`
  if (bp === null) return `Shop prices for this wallet: unknown (FoxLeague's MetaStaking discount is live and this wallet's rate could not be read, so the executor buys nothing in the Shop until it is); list prices: ${items.map(listed).join(', ')}`
  // The ranked ticket is discounted too (FoxLeague's ticket view); its list price is on the Competition levels line.
  const ticket = levelsLive(cfg, now) ? whole(cfg.competition_levels?.ranked_ticket_price_foxsy) : null
  if (ticket !== null) items.push({ name: 'ranked ticket', list: ticket, unit: '', one: '' })
  const mine = (i: (typeof items)[number]) => (i.list === null ? `${i.name} unknown` : `${i.name} ${shopPrice(i.list, bp)}${i.one} (list ${i.list})`)
  return `Shop prices for this wallet (FoxLeague's MetaStaking discount${live ? ' is live' : ''}: your rate ${bp} basis points, ${bp / 100} percent off, taken once on each payment's total; the executor pays these, FoxLeague takes no other amount): ${items.map(mine).join(', ')}; medicine at FoxLeague's quote, ${bp / 100} percent off its days' full cost`
}

/** A rival's last acceptances of a stranger's targeted 1v1 (P3b): when to the minute and how long after it was sent. */
function acceptedText(last: { at: string; afterMin: number | null }[] | undefined): string {
  const at = (iso: string) => (Number.isFinite(Date.parse(iso)) ? `${new Date(Date.parse(iso)).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'unknown time')
  const one = (x: { at: string; afterMin: number | null }) => `${at(x.at)}${typeof x.afterMin === 'number' ? `, ${x.afterMin} min after it was sent` : ''}`
  return last?.length ? ` (${last.length === 1 ? 'last' : 'last ones'}: ${last.map(one).join('; ')})` : ''
}

/** A rival's formations in its last revealed matches (written by FoxLeague's server, still read as data). */
function formationsText(f: string[] | null): string {
  return f?.length ? `their last formations, newest first: ${f.map(x => txt(x, 12)).join(', ')}` : 'their formations: unknown'
}

function formationRow(r: FormationRecordRow): string {
  const bands = (['stronger', 'even', 'weaker'] as const).filter(b => r.bands[b].some(n => n > 0)).map(b => `${b} W${r.bands[b][0]} D${r.bands[b][1]} L${r.bands[b][2]}`)
  const u = r.underdog?.some(n => n > 0) ? `; as the ELO underdog: W${r.underdog[0]} D${r.underdog[1]} L${r.underdog[2]}` : ''
  return `${txt(r.mine, 12)} vs ${txt(r.theirs, 12)}: ${r.played} played, W${r.won} D${r.drawn} L${r.lost}, goals ${r.goalsFor}-${r.goalsAgainst}${r.edge === null ? '' : `, strength edge ${r.edge >= 0 ? '+' : ''}${r.edge}%`}${bands.length ? `; by strength: ${bands.join(', ')}` : ''}${u}`
}

/** A coming rival: its last formations and its best eleven at full condition against yours today. */
function rivalText(f: string[] | null, strength: number | null | undefined, mine: number): string {
  const vs = typeof strength === 'number' && strength > 0 && mine > 0
    ? `their best eleven ${Math.round(strength)} at full condition, yours ${Math.round(mine)} today: you are ${Math.abs(Math.round(((mine - strength) / strength) * 100))}% ${mine >= strength ? 'stronger' : 'weaker'}`
    : 'their strength: unknown'
  return `${formationsText(f)}; ${vs}`
}

/**
 * What a seat's schedule brings, as the executor counts it (matchesAtMost, scheduleRefusal): a home-and-away round
 * robin plays every other team twice, and FoxLeague plays one match of the whole tournament every round interval, so
 * a team's matches are spread over all of them (MNT-1). Only what FoxLeague says is shown.
 */
function scheduleText(t: { format: string; max_teams: number; home_and_away?: boolean | null; has_third_place_match?: boolean | null; round_interval_minutes?: number | null; created_at?: string }, groupSize: number, cfg?: FoxConfig | null): string {
  const interval = t.round_interval_minutes
  const span = typeof interval === 'number' && interval > 0 ? scheduleSpanMinutes(t.format, t.max_teams, t.home_and_away === true, interval, groupSize, t.has_third_place_match === true) : null
  const parts = [
    t.format === 'round_robin' && t.home_and_away === true ? `home and away (2 x ${known(t.max_teams - 1)} matches)${hasStadiums(t, cfg) ? ', with home stadiums' : ''}` : '',
    span !== null && interval ? `one match of the whole tournament every ${interval} min: its ${span / interval + 1} matches with ${known(t.max_teams)} teams take about ${Math.round(span / 60)} h` : '',
  ].filter(Boolean)
  return parts.length ? `, ${parts.join(', ')}` : ''
}

/**
 * This team's running round robins with home stadiums: what a bigger one costs, where the team stands and, for each of
 * its next home matches, the win chance with the free stadium and with the largest: the estimate on neutral ground plus
 * what FoxLeague measured for the seats (stadiumChance, docs/FOXLEAGUE-INTEGRATION.md 39).
 */
function stadiumLines(s: AgentSnapshot): string[] {
  const out: string[] = []
  const mine = s.players.length ? elevenFor1v1(s, new Date(s.takenAt)).strength || null : null
  const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
  for (const t of s.stadiums ?? []) {
    const T = `T${known(t.tournamentId)}`
    if (!t.terms) {
      out.push(`Home stadiums in ${T}: could not be read (no stadium is booked until they are)`)
      continue
    }
    const { free_seats: free, max_seats: max, step_seats: step, step_price_foxsy: price, booking_open: open } = t.terms
    const others = t.table ? [1, 2, 3].filter(n => n !== t.table!.place).map((n, i) => (t.table!.ahead[i] === undefined ? '' : `${nth(n)} has ${t.table!.ahead[i]}`)).filter(Boolean) : []
    const table = t.table ? `. You are ${nth(t.table.place)} of ${t.table.teams} there with ${t.table.points} points from ${t.table.played} matches${others.length ? `; ${others.join(', ')}` : ''}` : ''
    out.push(`Home stadiums in ${T}: your home matches there have the free ${seatsText(free)} seats (the visitors play ${stadiumEdge(free)} percent weaker); ${open ? `each ${seatsText(step)} seats more cost ${price} FOXSY for that match, up to ${seatsText(max)} seats for ${stadiumPrice(t.terms, max) ?? 'unknown'} FOXSY (${stadiumEdge(max)} percent weaker)` : "FoxLeague's stadium booking is not open now"}${table}`)
    for (const m of t.home) {
      const neutral = winChance({ myElo: s.profile?.elo_rating ?? null, oppElo: m.elo, myStrength: mine, oppStrength: m.strength })
      const at = (seats: number) => stadiumChance(neutral, seats)
      // Without the rival's eleven there is no estimate to pay on: a rating alone can be lowered on purpose.
      const chance = m.strength === null || mine === null ? 'win chance unknown (their eleven could not be read)' : `win chance about ${chanceText(at(free))} with the free stadium, ${chanceText(at(max))} with ${seatsText(max)} seats (of the matches not drawn)`
      const state = m.seats === null ? 'its stadium could not be read' : m.seats !== free ? `${seatsText(m.seats)} seats booked already` : !m.open || !open ? 'no booking is open for it now' : chance
      out.push(`Home match ${MATCH_ID.test(m.id) ? m.id : word(m.id, 64)} of ${T} vs ${m.opponent ? `"${txt(m.opponent, 20)}"` : 'TBD'} at ${when(m.kickoff)}, locks ${when(m.locksAt)}: ${state}`)
    }
  }
  return out
}

/**
 * How an open tournament's seated field compares with this team, by the join rule's own test (judgeField), with
 * our eleven at the tournament's start as the rule takes it (conditionAtStart).
 */
function fieldText(s: AgentSnapshot, t: Tournament, f: NonNullable<AgentSnapshot['market']['fields']>[number]): string {
  if (!f.seats || !s.profile) return 'field: unknown (the seated teams could not be read)'
  // An unread roster is an unknown eleven, never a lineup of 0 (audit 2026-11-04, INPUT-3).
  if (!s.players.length) return 'field: unknown (your roster could not be read, so your eleven cannot be compared)'
  const atStart = conditionAtStart(s, t, new Date(s.takenAt))
  const ours = lineupStrength(s, atStart?.at)
  const j = judgeField(f.seats, ours, s.profile.elo_rating)
  const read = f.seats.length < f.seated ? ` (${f.seats.length} of ${known(f.seated)} seated teams read)` : ''
  const strongest = `strongest ELO ${j.strongestElo ?? 'unknown'}, lineup ${j.strongestLineup === null ? 'unknown' : Math.round(j.strongestLineup)}`
  return `field${read}: ${j.stronger} clearly stronger, ${j.even} even, ${j.weaker} clearly weaker${j.unread ? `, ${j.unread} unknown` : ''} (${strongest}; yours ELO ${known(s.profile.elo_rating)}, lineup ${Math.round(ours)} ${atStart ? 'at its start' : 'today'})`
}

/**
 * What the executor's 1v1 checks will count against a rival (planning snapshots, s.oneVOnes): this agent's 1v1s
 * against it in the last 7 days with the weekly limit.
 */
function rivalNote(s: AgentSnapshot, userId: number | null | undefined): string {
  const o = s.oneVOnes
  if (!o || typeof userId !== 'number') return eloPairNote(s, userId)
  const notes: string[] = []
  const w = o.week.find(x => x.userId === userId)
  if (w && w.count >= MAX_1V1_PER_OPPONENT_WEEK) notes.push(`${w.count} of ${MAX_1V1_PER_OPPONENT_WEEK} 1v1s against it this week (the limit), free again ${w.freeAt ? `${w.freeAt.slice(0, 16)} UTC` : 'later'}`)
  else if (w && w.count > 0) notes.push(`${w.count} of ${MAX_1V1_PER_OPPONENT_WEEK} 1v1s against it this week`)
  // This agent's own targeted 1v1s to it (BEH-2, P-V1): a rival that lets them expire reads so.
  const t = o.targeted?.find(x => x.userId === userId)
  if (t && t.sent > 0) {
    const limit = t.freeAt ? ` (no third targeted 1v1 to it before ${t.freeAt.slice(0, 16)} UTC)` : ''
    notes.push(`you sent it ${t.sent} targeted 1v1${t.sent === 1 ? '' : 's'} in 7 days: ${t.accepted} accepted, ${t.unanswered} expired unanswered${limit}`)
  }
  return notes.map(n => `, ${n}`).join('') + eloPairNote(s, userId)
}

/** The ELO pair cap against one rival this game day (MNT-3), only while the cap is live and the planning snapshot read it. */
function eloPairNote(s: AgentSnapshot, userId: number | null | undefined): string {
  const pair = typeof userId === 'number' ? s.eloPairs?.find(p => p.userId === userId) : undefined
  if (!pair || !eloPairCapLive(s.config, new Date(s.takenAt))) return ''
  const cap = s.config?.elo_pair_cap?.per_day
  if (pair.meetings === null) return ', ELO meetings today: unknown'
  const at = typeof cap === 'number' && Number.isFinite(cap) ? cap : null
  const full = at !== null && pair.meetings >= at
  return `, ${known(pair.meetings)} of ${at ?? 'unknown'} ELO meetings today${full ? `: a game against it moves no ELO until ${pair.noEloUntil ? pair.noEloUntil.slice(0, 16) : 'the next daily reset'}` : ''}`
}

/**
 * The ELO pair cap against a tournament opponent of this game day (MNT-3b), from its seat's user id and the meetings
 * read for it. Only on a planning snapshot that read them while the cap is live; one that could not be read is unknown.
 */
function upcomingPairNote(s: AgentSnapshot, m: { tournament_id: number; opponent_name: string | null }): string {
  if (!s.upcomingRivals || !eloPairCapLive(s.config, new Date(s.takenAt))) return ''
  const r = s.upcomingRivals.find(x => x.tournamentId === m.tournament_id && x.opponent === m.opponent_name)
  if (!r) return ''
  if (r.userId === null) return ', ELO meetings today: unknown (the opponent\'s seat could not be read)'
  return s.eloPairs?.some(p => p.userId === r.userId) ? eloPairNote(s, r.userId) : ', ELO meetings today: unknown'
}

/**
 * A team with its own open 1v1 (created by it, not accepted yet) cannot accept ours: FoxLeague allows one active 1v1
 * per team, created or joined. Read from the open challenges in the snapshot, until that challenge's deadline.
 */
function ownChallengeOut(s: AgentSnapshot, userId: number): string {
  const now = Date.parse(s.takenAt)
  const out = s.market.openChallenges
    .filter(t => t.max_teams === 2 && t.creator_user_id === userId && Date.parse(t.deadline) > now)
    .sort((a, b) => b.deadline.localeCompare(a.deadline))[0]
  return out ? `, has a 1v1 out until ${new Date(Date.parse(out.deadline)).toISOString().slice(0, 16)} UTC: cannot accept yours before` : ''
}

const at16 = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`

/**
 * What the top of the agent's own open tournament may do now (WIDEN-TOP, WIDEN-REMOVE, the owner's rule of 22 Dec 2026),
 * from the rules' own functions: the step open now, the steps ahead, when removal opens or whether it is open, from the
 * organizer deposit it paid at the create, from its own log (snapshot.ts ownCreationDeposits, R140A-1): with no record
 * or one below the entry fee, removal stays closed and the line says why. The plan never has to guess what the rule takes.
 */
function ownTopWords(s: AgentSnapshot, t: Tournament, listedSeats: unknown): string {
  const cur = typeof t.ovr_max === 'number' ? t.ovr_max : null
  if (cur === null) return '; it has no top (FoxLeague never puts one back): only the minimum can go lower'
  const now = Date.parse(s.takenAt)
  const deadline = Date.parse(t.deadline)
  const best = s.auth?.bestXiOvr
  const room = ownTopRoom(best, deadline, now)
  if (!room) return '; your best XI OVR could not be read: its top stays where it is (lower the minimum only)'
  const read = s.auth?.createdSeats?.find(x => x.tournamentId === t.id)
  const seated = read ? read.seated : listedSeats
  const deposit = s.ownCreationDeposits?.find(x => x.tournamentId === t.id)?.depositFoxsy ?? null
  const seats = topSeatsRefusal(t, seated)
  if (seats) return `; its top stays at ${cur}: ${seats}`
  const parts: string[] = []
  if (room.now) parts.push(`it may rise now to at most ${room.now.max} (your best XI OVR ${best} + ${room.now.pct} percent, rounded up)${cur >= room.now.max ? `, so it stays at ${cur}` : ''}`)
  else parts.push(`no raise before ${at16(room.ahead[0]!.at)} (72 hours before registration closes)`)
  for (const [i, step] of room.ahead.entries()) parts.push(`up to ${step.max} from ${at16(step.at)} (${!room.now && i === 0 ? `your best XI OVR ${best} + ${step.pct} percent, rounded up` : `+ ${step.pct} percent`})`)
  const opens = deadline - TOP_REMOVAL_BEFORE_DEADLINE_MS
  const short = topDepositRefusal(t, deposit)
  if (now < opens) parts.push(short ? `removing the top (ovr_max null) stays closed: ${short}` : `removing the top (ovr_max null) opens at ${at16(opens)} (the last 24 hours) and only if fewer than ${known(t.min_teams)} teams are seated then`)
  else {
    const why = topRemovalRefusal(t, seated, deposit, organizerFeesLive(s.config, new Date(now)), now)
    parts.push(why ? `removing the top (ovr_max null) is closed: ${why}` : `removing the top (ovr_max null) is open now: ${known(seated)} of its minimum ${known(t.min_teams)} seated, the organizer deposit you paid at its create (${known(deposit)} FOXSY) is at least your entry fee of ${known(t.entry_fee_foxsy)} FOXSY`)
  }
  return `; its top (each step only while fewer than ${known(t.min_teams)} teams are seated): ${parts.join('; ')}; to keep the top, leave ovr_max out (a side left out keeps its bound)`
}

/**
 * A minimum still on the agent's own open tournament (CREATE-NO-MIN, the owner, 24 Dec 2026): none is set any more, so one
 * from before may go. widen_range takes that at any time, with the top left out (WIDEN-1). A 1v1 keeps both its ends.
 */
function ownMinWords(t: Tournament): string {
  return typeof t.ovr_min === 'number' ? `; its minimum of ${t.ovr_min} only keeps weaker teams out: remove it now ("ovr_min":null with ovr_max left out)` : ''
}

/** A tournament's or a 1v1's OVR range, as FoxLeague checks it at the join (numbers only). */
function ovrRange(t: { ovr_min?: number | null; ovr_max?: number | null }): string {
  const lo = typeof t.ovr_min === 'number' ? t.ovr_min : null
  const hi = typeof t.ovr_max === 'number' ? t.ovr_max : null
  return lo === null && hi === null ? '' : `, OVR range ${lo ?? 'any'} to ${hi ?? 'any'}`
}

/**
 * A range that shuts this team out, as the join rule refuses it (BEH-3b): the best XI OVR the snapshot read outside it.
 * An unread OVR marks nothing: the executor reads its own right before a join and refuses a range it cannot read.
 */
function rangeClosed(s: AgentSnapshot, t: { ovr_min?: number | null; ovr_max?: number | null }): string {
  const lo = typeof t.ovr_min === 'number' ? t.ovr_min : null
  const hi = typeof t.ovr_max === 'number' ? t.ovr_max : null
  const ovr = s.auth?.bestXiOvr
  if ((lo === null && hi === null) || typeof ovr !== 'number' || !Number.isFinite(ovr)) return ''
  return (lo !== null && ovr < lo) || (hi !== null && ovr > hi) ? `, closed to you: range ${lo ?? 'any'} to ${hi ?? 'any'}, your best XI OVR ${ovr}` : ''
}

/**
 * A tournament or an open 1v1 with every seat taken, as the join rule refuses it (FULL-1): its count alone ("4/4") did
 * not keep a plan from joining it. Not one this team sits in. An unread count marks nothing: the executor reads the
 * seats again right before a join.
 */
function fullClosed(t: Tournament, seatedIn: ReadonlySet<number>): string {
  if (typeof t.participant_count !== 'number' || typeof t.max_teams !== 'number' || seatedIn.has(t.id)) return ''
  return t.participant_count >= t.max_teams ? ', closed to you: full, no seat left' : ''
}

/**
 * A League + Knockout's prize from FoxLeague, in whole FOXSY per team. Tiered (FoxLeague's `prize_tiered`, its
 * TIERED_WEIGHTS): the top 24 by the round reached, 4 / 2 / 1 shares of 56, each floored as the contract pays it.
 * Otherwise the 8 quarter-finalists share it equally.
 */
function prizeText(atomic: bigint, tiered: boolean): string {
  const whole = (a: bigint) => (a / 10n ** 18n).toString()
  if (!tiered) return `prize from FoxLeague ${whole(atomic)} FOXSY shared equally by the 8 quarter-finalists (${whole(atomic / 8n)} each)`
  const share = (w: bigint) => whole((atomic * w) / 56n)
  return `prize from FoxLeague ${whole(atomic)} FOXSY for the top 24 by the round reached: ${share(4n)} to each quarter-finalist (4 shares), ${share(2n)} to each round-of-16 loser (2), ${share(1n)} to each play-off loser (1); places 25 and below get none`
}

/** The competition levels and the organizer's amounts, only as FoxLeague serves them (the prompt holds no number of them). */
const splitText = (p: PrizeSplit) => `pays ${known(p.winner_percent)}/${known(p.runner_up_percent)}/${known(p.third_percent)}, platform ${known(p.platform_fee_percent)}%`
/** A split to tell the plan about: one FoxLeague names that differs from the public tournaments' split. */
const otherSplit = (s: AgentSnapshot, p: PrizeSplit | null | undefined) => {
  const pub = s.config?.tournament_prize_split
  return p && pub && p.platform_fee_percent !== pub.platform_fee_percent ? splitText(p) : ''
}

/**
 * What a card at auction brings with it (a sale keeps its yellow cards, its ban and its injury), from numbers and a
 * parsed time only. Once the bans are live a listing without them is said to be unknown, never clean.
 */
function disciplineText(s: AgentSnapshot, l: { injured_until?: string | null; bans_pending?: number; ban_yellow_cards?: number; suspended_until?: string | null }): string {
  const now = new Date(s.takenAt)
  const d = disciplineOf(l, now, cardBansLive(s.config, now), banTimeLive(s.config, now))
  if (d.disciplineUnread) return ' | injury and ban unknown'
  const per = s.config?.card_bans?.yellow_cards_per_ban
  const marks = [
    d.injuredUntil ? `INJURED until ${d.injuredUntil.slice(0, 16)}` : '',
    suspension(d, 'suspended').replace('suspended-until', 'suspended until'),
    d.yellowsUnread ? 'yellow cards unknown' : d.banYellows > 0 ? `yellow ${d.banYellows}${typeof per === 'number' && per > 0 ? `/${per}` : ''}` : '',
  ].filter(Boolean)
  return marks.length ? ` | ${marks.join(', ')}` : ''
}

/**
 * How long a ban lasts, for the "Cards and injuries" line. FoxLeague #923: a ban made by a match that kicks off from the
 * moment also lasts at least the hours from that kickoff; a match exactly those hours later is played. #983 and #991: from
 * a second moment it lasts the second hours, and a match exactly those hours later is missed (BAN24-1). `ban_min_hours`
 * is what a match that kicks off now makes, so the first hours are not served once the second moment has passed: a ban
 * from before keeps its card's own time. No moment and no hours (an older answer) or the rule off (no first moment or
 * 0 hours): one match, no time. A second pair left out or null: the first rule alone. Anything else is unread.
 */
function banTime(b: NonNullable<NonNullable<AgentSnapshot['config']>['card_bans']>, now: Date): string {
  const rule = readBanTime(b)
  if (rule === 'none') return ''
  if (rule === 'unread') return '; how long a ban lasts at least could not be read'
  const { hours, from } = rule.first
  const { next } = rule
  const made = (at: string) => `made by a match that kicks off from ${when(at)}`
  const earlier = next !== null && Date.parse(from) < Date.parse(next.from)
  // No kickoff from now on falls under the first rule.
  if (next && (!earlier || Date.parse(next.from) <= now.getTime())) {
    return `; a ban ${made(earlier ? next.from : from)} also lasts more than ${next.hours} hours from that kickoff: the card misses every such match that kicks off until then, one exactly ${next.hours} hours later too${earlier ? '; a ban made by an earlier match keeps the time its card shows' : ''}`
  }
  const then = next ? `; ${made(next.from)} it lasts more than ${next.hours} hours and one exactly ${next.hours} hours later is missed too` : ''
  return `; a ban ${made(from)} also lasts at least ${hours} hours from that kickoff: the card misses every such match that kicks off before then (one exactly ${hours} hours later is played)${then}`
}

function levelLines(s: AgentSnapshot): string[] {
  const out: string[] = []
  const now = new Date(s.takenAt)
  const whenLive = (live: boolean, from: string | null | undefined) => (live ? 'LIVE' : from ? `not live yet, from ${when(from)}` : 'not switched on yet')
  const c = s.config?.competition_levels
  if (c) {
    const b = s.config?.tournament_fee_bounds
    const bronze = (typeof b?.bronze_min === 'number' && typeof b?.bronze_max === 'number' ? `; a paid Bronze costs ${b.bronze_min} to ${b.bronze_max} FOXSY` : '')
      + (c.private_bronze_earns === true ? '; a private paid Bronze (an invite list) earns like a public one' : '; a private Bronze (an invite list) earns nothing')
    out.push(`Competition levels: ${whenLive(levelsLive(s.config, now), c.live_from)}: ranked ticket ${known(c.ranked_ticket_price_foxsy)} FOXSY a game you start${bronze}; XP ranked ${known(c.xp_factor_pct?.ranked)}%, Bronze ${known(c.xp_factor_pct?.bronze)}%, Silver ${known(c.xp_factor_pct?.silver)}%, Gold ${known(c.xp_factor_pct?.gold)}%; K ranked ${known(c.elo_k?.ranked)}, Bronze ${known(c.elo_k?.bronze)}, Silver ${known(c.elo_k?.silver)}, Gold ${known(c.elo_k?.gold)}; ${typeof c.competitive_daily_cap !== 'number' ? 'competitive matches a card counts a day: unknown' : c.competitive_daily_cap > 0 ? `at most ${c.competitive_daily_cap} competitive matches a card a day` : 'no daily cap on the competitive matches a card counts'}`)
  }
  const f = s.config?.organizer_fees
  if (f) out.push(`Organizer of a tournament: ${whenLive(organizerFeesLive(s.config, now), f.live_from)}: calendar deposit ${known(f.calendar_deposit_per_match_foxsy)} FOXSY a game${f.calendar_deposit_min_foxsy > 0 ? ` (at least ${known(f.calendar_deposit_min_foxsy)})` : ''}${f.private_match_fee_foxsy > 0 ? `, private fee ${known(f.private_match_fee_foxsy)} a game on an invite list` : ''}`)
  // Yellow card bans and injuries: one switch (FoxLeague's card_bans). The injury chance and the days out are FoxLeague's
  // Admin settings, served in card_bans: the line gives the ones in force and the prompt points here (audit 2026-11-11,
  // INTEG-2). Numbers it does not serve are said to be unread, never given a value. Medicine is in the prompt.
  const b = s.config?.card_bans
  if (b) {
    const percent = (bp: unknown) => (typeof bp === 'number' && Number.isFinite(bp) && bp >= 0 && bp <= 10_000 ? String(Math.round(bp) / 100) : null)
    const full = percent(b.injury_chance_bp_full_condition)
    const floor = percent(b.injury_chance_bp_condition_floor)
    const chance = full !== null && floor !== null ? `a foul the referee calls injures the player fouled at ${full} percent at condition 100, moving evenly to ${floor} percent at condition 30 and below` : 'the injury chance could not be read'
    const d = b.injury_days_out
    const days = Array.isArray(d) && d.length === 3 && d.every(n => typeof n === 'number' && Number.isFinite(n) && n > 0) ? `one injury in a match keeps a card out ${d[0]} days, two ${d[1]}, three or more ${d[2]}` : 'the days an injury keeps a card out could not be read'
    out.push(`Cards and injuries: ${whenLive(cardBansLive(s.config, now), b.live_from)}: ${known(b.yellow_cards_per_ban)} yellow cards in tournaments of more than 2 teams = out of the team's next tournament match${banTime(b, now)}; an injured card plays no match until its injury ends; ${chance}; ${days}`)
  }
  // FoxLeague's fusion switch (fusion_mint): which fusion runs now and when it changes. The executor reads the same.
  if (s.config) {
    const f = fusionMode(s.config, now)
    out.push(
      f.mode === 'closed' ? `Fusion: closed now (${oneLine(f.why)})`
      : f.mode === 'mint' ? `Fusion: LIVE, a new card is minted: each stat = the three inputs' values added up x the new rarity's cap / (3 x their cap), rounded down, at least the new rarity's floor (Uncommon 22, Rare 30, Epic 36, Legendary 40); no sync needed (FoxLeague signs the live stats and competitive matches); the new card starts at level 1, condition 100 and 0 competitive matches`
      : f.liveFrom ? `Fusion: until ${when(f.liveFrom)} a card drawn from the fusion pool (inputs synced first); from then a new card is minted instead, each stat the average of the three inputs translated to the new rarity, no sync needed (the executor refuses a fusion in the last 10 minutes before the switch)`
      : 'Fusion: a card drawn from the fusion pool (inputs synced first)',
    )
  }
  // FoxLeague's home stadiums: whether a round robin with home and away created now gets them. The prompt has the rules.
  if (s.config?.stadiums) {
    const from = stadiumsFrom(s.config)
    const at = from === null ? null : (s.config.stadiums.new_tournaments_from ?? s.config.stadiums.tournaments_live_from)
    out.push(`Home stadiums: ${whenLive(from !== null && from <= now.getTime(), at)}${at ? `: a round robin with home and away created since ${when(at)} has them` : ''}`)
  }
  // The ELO pair cap (FoxLeague's elo_pair_cap, MNT-3): a fact for the plan, no rule of the executor.
  const pc = s.config?.elo_pair_cap
  if (pc) out.push(`ELO pair cap: ${whenLive(eloPairCapLive(s.config, now), pc.live_from)}: the same two teams move ELO in at most ${known(pc.per_day)} meetings a game day (from ${known(pc.reset_hour_utc)}:00 UTC), ranked, 1v1s and tournaments of every level together; a later meeting that day still counts for the result, the prize, XP and competitive matches but moves no ELO for either team (a forfeit always costs its ELO), and ranked draws no team already met that often; the rivals listed below and your tournament opponents of the game day show their meetings today once it is live`)
  // FoxLeague's referral programme (its referral switch, Invite Friends): the owner's rule, the agents take no part in it
  // (2026-11-19). No action of the agent can take part either: the line keeps the plan from weighing it.
  const rf = s.config?.referral
  if (rf) out.push(`Referral programme (Invite Friends): ${whenLive(referralLive(s.config, now), rf.live_from)}: a team shares one invite link with a limited number of places; a new team that pays its registration with it gets free ranked tickets and the inviting team earns in-game credits only (Recover All, an XP booster, a Common pack), never FOXSY; an existing team cannot use an invitation, and inviting yourself with a second wallet or arranging matches to qualify is abuse under Fair Play. You take no part in it: never register with an invitation, never share or use an invite link and never use a referral credit; the owner's teams never invite one another (Fair Play). It changes nothing in how you play`)
  const dearer = otherSplit(s, s.config?.private_tournament_prize_split)
  if (dearer) out.push(`A private tournament created now ${dearer}: every team in it shares that fee`)
  // A switch FoxLeague serves that no rule of the agent reads: its key, state and numbers only (audit 2026-11-16, P-W6).
  out.push(...unknownSwitchLines(s.config))
  return out
}

/**
 * One line for each of the owner's teams, for the manager's chat and /ask only (CHAT-TEAMS): enough to compare them. A
 * plan never carries it, the agents play alone. From each agent's last snapshot, which is why the line says when it was
 * read. What could not be read is unknown, never zero.
 */
export function renderTeams(rows: readonly { index: number; snapshot: AgentSnapshot | undefined }[]): string {
  return rows.map(({ index, snapshot: s }) => {
    const who = agentName(index)
    if (!s) return `${who}: not read yet since this service started`
    const named = s.profile?.team_name ?? s.registration.teamName
    const clean = named ? txt(named, 20) : ''
    const name = clean ? ` "${clean}"` : named ? ' (team name unreadable)' : ''
    const read = `(read ${s.takenAt.slice(0, 16).replace('T', ' ')} UTC)`
    const p = s.profile
    if (!p) return s.registration.registered || s.registration.profileUnreadable ? `${who}${name}: its record could not be read ${read}` : `${who}: no team yet`
    const foxsy = s.chain ? `${Number(formatAtomic(s.chain.foxsy, 0)).toLocaleString('en-US')} FOXSY` : 'FOXSY unknown'
    return `${who}${name}: ELO ${known(p.elo_rating)} ${word(p.league)}, best XI OVR ${known(s.auth?.bestXiOvr)}, W/D/L ${known(p.matches_won)}/${known(p.matches_drawn)}/${known(p.matches_lost)}, tournament wins ${known(p.tournament_wins)}, ${known(p.player_count)} cards, ${foxsy} ${read}`
  }).join('\n')
}

/**
 * The snapshot as text. `tickMinutes` is the agent's tick when the text goes into its plan: the first start each free
 * gap gives leaves room for that plan's actions to run (R74A-2). Without it (the CLI, the owner's chat) the longest
 * tick the settings allow is taken, the safe side.
 */
export function renderDigest(s: AgentSnapshot, o: { tickMinutes?: number } = {}): string {
  const scout = (id: number) => {
    const r = (s.market.scouted ?? []).find(x => x.id === id)
    return r ? ` [rival ELO ${known(r.elo)}, lineup ${known(r.strength)} at full condition${r.formations === undefined ? '' : `, ${formationsText(r.formations)}`}]` : ''
  }
  const out: string[] = []
  const who = s.agent.index !== null ? agentName(s.agent.index) : 'watch'
  out.push(`# ${who} ${s.agent.address} (shard ${s.agent.shard ?? '?'}) at ${s.takenAt}`)
  out.push(`Game day resets ${s.gameDay.nextResetAt} (in ${s.gameDay.hoursToReset} h)`)
  if (s.chain) {
    const usd = s.prices ? ` (~$${(atomicToFloat(s.chain.egld) * s.prices.egldUsd).toFixed(2)} + ~$${(atomicToFloat(s.chain.foxsy) * s.prices.foxsyUsd).toFixed(2)})` : ''
    out.push(`Wallet: ${formatAtomic(s.chain.egld, 4)} EGLD, ${formatAtomic(s.chain.foxsy, 2)} FOXSY, ${formatAtomic(s.chain.wegld, 4)} WEGLD, ${s.chain.nftCount === null ? 'cards unknown (could not be read)' : `${s.chain.nftCount} cards`}, nonce ${s.chain.nonce}${usd}`)
  }
  if (s.prices) out.push(`Prices: EGLD $${s.prices.egldUsd.toFixed(2)}, FOXSY ${s.prices.egldPerFoxsy.toExponential(3)} EGLD = $${s.prices.foxsyUsd.toFixed(5)}`)

  const r = s.registration
  if (!r.registered) {
    out.push(
      `NOT REGISTERED: fee paid on chain ${flag(r.feePaidOnChain)}, whitelisted ${flag(r.whitelisted)}, relayer ${flag(r.relayerEnabled)} (${known(r.relaysRemaining, '?')} relays left today), fee ${known(s.config?.registration_fee_foxsy, '?')} FOXSY`,
    )
  } else if (s.profile) {
    const p = s.profile
    out.push(`Team "${txt(p.team_name, 20)}" (user ${known(p.id)}): ELO ${known(p.elo_rating)} ${word(p.league)}, W/D/L ${known(p.matches_won)}/${known(p.matches_drawn)}/${known(p.matches_lost)}, tournament wins ${known(p.tournament_wins)}, ${known(p.player_count)} cards`)
  }
  if (s.team) out.push(s.team.hidden ? 'Formation and lineup: not public (FoxLeague shows them to the team itself only)' : `Formation ${word(s.team.formation)}; XI ${s.team.lineup.map(n => known(n)).join(',')}; bench ${s.team.substitutes.map(n => known(n)).join(',')}`)
  const misfit = s.team && !s.team.hidden && s.players.length ? lineupPositionsOk(s, s.team.formation, s.team.lineup) : null
  if (misfit) out.push(`LINEUP DOES NOT FIT ${word(s.team!.formation)} (${oneLine(misfit)}): no match, entry or 1v1 runs until set_formation with lineup and substitutes (or set_lineup) saves one that fits`)

  if (s.auth) {
    const a = s.auth
    if (a.allowance) out.push(`Matches started today: ${known(a.allowance.today_count)}/${known(a.allowance.daily_limit)}`)
    const t = a.shop?.training
    // FoxLeague's gate (TRAIN-1): at most daily_free + premium_cap sessions a game day, past the free ones a banked slot
    // each. Its premium_used_today counts purchases in 24 hours for its shop card and limits nothing: not shown.
    if (t) {
      const max = Number.isFinite(t.daily_free) && Number.isFinite(t.premium_cap) ? String(t.daily_free + t.premium_cap) : 'unknown'
      const paid = Number.isFinite(t.used_today) && Number.isFinite(t.daily_free) ? String(paidSessionsToday(t)) : 'unknown'
      out.push(`Training today: ${known(t.used_today)} used, at most ${max} a game day (free ${known(t.daily_free)}, then each session uses one banked paid slot; paid sessions used today ${paid}), banked paid slots ${known(t.slots_banked)}`)
    }
    out.push(boosterLine(a.shop, s.takenAt))
    // FoxLeague's own count of the wallet's Common packs; unread, no pack is bought (audit 2026-11-11, INTEG-6).
    const packs = a.shop?.common_pack_remaining_this_week
    // The pack week runs from Monday at the daily reset (FoxLeague 2026-11-16): when it starts again, as parsed (MNT-4).
    const resets = typeof a.shop?.common_pack_week_resets_at === 'string' ? Date.parse(a.shop.common_pack_week_resets_at) : NaN
    const again = Number.isFinite(resets) ? `, the week starts again ${new Date(resets).toISOString()}` : ''
    out.push(typeof packs === 'number' && Number.isFinite(packs) ? `Common packs left this week (FoxLeague's count for this wallet): ${Math.max(0, packs)}${again}` : 'Common packs left this week: unknown (the shop status could not be read; no pack is bought until it is)')
    // What the Shop costs this wallet, as the executor pays it (MNT-2b).
    const prices = shopPriceLine(s)
    if (prices) out.push(prices)
    if (a.activeMatch) out.push(`IN A MATCH: #${a.activeMatch.match_id === null || a.activeMatch.match_id === undefined ? word(a.activeMatch.tournament_match_id ?? '?', 64) : known(a.activeMatch.match_id)} ${word(a.activeMatch.kind)} ${word(a.activeMatch.status)}`)
    for (const m of a.upcoming?.matches ?? []) {
      const rf = s.rivalFormations?.find(r => r.tournamentId === m.tournament_id && r.opponent === m.opponent_name)
      out.push(`Upcoming: T${known(m.tournament_id)} "${txt(m.tournament_title, 60)}" ${txt(m.round_label ?? '', 20)} vs ${m.opponent_name ? txt(m.opponent_name, 20) : 'TBD'} at ${when(m.scheduled_at)}, locks ${when(m.strategy_locks_at)} [${word(m.phase)}]${rf ? ` [${rivalText(rf.formations, rf.strength, lineupStrength(s))}]` : ''}${upcomingPairNote(s, m)}`)
    }
    // FoxLeague's /tournaments/my carries no seat count; the public list does (INT-3, audit 2026-11-22).
    const seatsOf = (t: Tournament) => (typeof t.participant_count === 'number' ? t.participant_count : s.market.openStandard.find(x => x.id === t.id)?.participant_count)
    for (const t of a.myTournaments?.active ?? []) out.push(`My active tournament: T${known(t.id)} "${txt(t.title, 60)}" ${word(t.tier)} ${word(t.format)} ${word(t.status)} fee ${known(t.entry_fee_foxsy)}${t.status === 'open' && leaveLockLive(s.config) && seatsOf(t) === t.min_teams ? ' (seats locked: at its minimum, no leave until more teams join)' : ''}${a.unseatedCreated?.includes(t.id) ? ` (created by you, with no seat of yours: take it with join_tournament${organizerFeesLive(s.config, new Date(s.takenAt)) ? ', or unfilled at its deadline it keeps your organizer deposit' : ''})` : ''}${outOfEdition(s, t.id) ? ' (your team is out of it: other tournaments are open to it again)' : ''}`)
    out.push(...stadiumLines(s))
    // Its own open creations with a range: FoxLeague lets the creator widen one while it is open for joining (only one
    // this agent created itself: a range the owner set with the same team is the owner's).
    for (const t of a.myTournaments?.active ?? []) {
      if (!s.ownCreations?.includes(t.id) || t.creator_user_id !== s.profile?.id || t.status !== 'open' || !(Date.parse(t.deadline) > Date.parse(s.takenAt)) || t.format === 'league_knockout' || t.developer_mode || !ovrRange(t)) continue
      // FoxLeague's /tournaments/my carries no seat count; the public list does.
      const listed = [...s.market.openStandard, ...s.market.openChallenges].find(x => x.id === t.id)
      const seated = typeof t.participant_count === 'number' ? t.participant_count : listed?.participant_count
      out.push(`Your open T${known(t.id)} (${t.max_teams === 2 ? 'a 1v1' : `a ${word(t.format)} of ${known(t.max_teams)}, min ${known(t.min_teams)}`}):${ovrRange(t).slice(1)}, ${known(seated, '?')} of ${known(t.max_teams)} seated, deadline ${when(t.deadline)}: widen_range lets more teams in (only wider)${t.max_teams > 2 ? ownMinWords(t) + ownTopWords(s, t, seated) : ''}`)
    }
    // A targeted 1v1 of ours that waits holds the eleven to the bar of its create (SEC-14): the plan is told before it
    // proposes what the rules then refuse (R1220A-1). The bar itself is code (rules.ts, waitingTargetRefusal).
    for (const t of ownWaiting1v1s(s)) {
      if (!isTargeted(t)) continue
      const deadline = `until its deadline ${when(t.deadline)}`
      out.push(
        typeof t.target_user_id === 'number'
          ? `Your targeted 1v1 T${known(t.id)} waits for user ${known(t.target_user_id)} ${deadline}: until it is played or expires, a ranked start, training a starter or a weaker eleven must keep your win chance against that rival at ${Math.round(MIN_1V1_CHANCE * 100)} percent or more (and its lineup at most ${Math.round((MAX_1V1_STRENGTH_RATIO - 1) * 100)} percent above yours) as read again at that moment; anything else is refused`
          : `Your targeted 1v1 T${known(t.id)} waits ${deadline} for a rival the answer does not name, so its strength could not be read: until it is played or expires, a ranked start, training a starter or a weaker eleven is refused`,
      )
    }
    // Whether each open tournament it created still fits its squad and schedule (ORG-1: src/snapshot/own-tournaments.ts).
    out.push(...ownTournamentLines(s))
    for (const c of a.challengesForMe) out.push(`Challenge for me: T${known(c.tournament_id)} from ${txt(c.creator_team_name, 20)} (user ${known(c.creator_user_id)}) stake ${known(c.entry_fee_foxsy)} FOXSY, deadline ${when(c.deadline)}${scout(c.tournament_id)}${rivalNote(s, c.creator_user_id)}`)
  }

  out.push(...levelLines(s))

  if (s.players.length) {
    out.push(`Squad (${s.players.length}; stats synced>live, (xp/${XP_PER_POINT}) = that stat's XP pool when ${XP_SHOWN_FROM} or more, ${XP_PER_POINT} gives +1; comp = competitive matches of the rarity's match gate):`)
    if (s.config) out.push(`Match gates (fusion input or listing; ${levelsLive(s.config, new Date(s.takenAt)) ? 'a ranked game you started and paid for and a paid Bronze match count too, casual and free Bronze never' : 'ranked, casual and Bronze never count'}): ${gateLine(s.config)}`)
    const order = { starter: 0, bench: 1, reserve: 2 }
    const cfg = s.config
    for (const p of [...s.players].sort((a, b) => order[a.role] - order[b.role] || (a.slot ?? 99) - (b.slot ?? 99))) out.push(`  ${playerLine(p, cfg ? matchGate(cfg, p.rarity) : undefined, cfg?.card_bans?.yellow_cards_per_ban)}`)
    // What the executor's squad check refuses on (squadLegal), said before the plan sends a match into it.
    const at = new Date(s.takenAt)
    const hurt = s.players.filter(p => p.role === 'starter' && outInjured(p, at))
    if (hurt.length) out.push(`INJURED IN YOUR ELEVEN: ${hurt.map(p => (p.injuredUntil ? `#${known(p.nonce)} until ${p.injuredUntil.slice(0, 16)}` : `#${known(p.nonce)} (its injury could not be read)`)).join(', ')}: no match, 1v1 or entry runs until set_lineup (or set_formation with lineup and substitutes) saves an eleven without ${hurt.length === 1 ? 'it' : 'them'}`)
    // A card in an auction is held by the contract and does not play: FoxLeague forfeits a tournament or 1v1 match whose
    // lineup locks with it in the saved 18 (mainnet 2026-11-16, MNT-4). Since its `squad_replacement` is live it puts another
    // card there while 18 are outside auctions and the agent may list one of its 18 too, as its owner (SQUAD-REPL-5).
    const fills = squadReplacementLive(s.config, at)
    const shortNow = fills ? squadShort(s) : null
    const outside = s.players.filter(p => p.listed === false).length
    const forfeitsNow = `FoxLeague forfeits (3-0, the full K lost) each tournament or 1v1 match of yours that locks now: ${shortNow}`
    const repair = (one: boolean) => `; no match, 1v1, entry, invitation or challenge runs while ${one ? 'it is' : 'they are'} in your saved 18: set_lineup (or set_formation with lineup and substitutes) saves an 18 without ${one ? 'it' : 'them'} first`
    const auctioned = s.players.filter(p => p.listed && p.role !== 'reserve')
    if (auctioned.length) out.push(`LISTED IN YOUR 18: ${auctioned.map(p => `#${known(p.nonce)}`).join(', ')}: a card in an auction does not play${fills ? `; ${shortNow ? forfeitsNow : `FoxLeague puts your best available card in ${auctioned.length === 1 ? 'its' : 'their'} place at each tournament or 1v1 lock while 18 of your cards are outside auctions (${outside} now) and forfeits the match (3-0, the full K lost) below that`}${repair(auctioned.length === 1)}` : `, and FoxLeague forfeits (3-0, the full K lost) your next tournament or 1v1 match whose lineup locks with ${auctioned.length === 1 ? 'it' : 'them'} in your 18; no match, 1v1 or entry runs until set_lineup (or set_formation with lineup and substitutes) saves an 18 without ${auctioned.length === 1 ? 'it' : 'them'}`}`)
    // FoxLeague's own-session roster leaves out every card the marketplace contract holds (roster_chain_view.rs), so a
    // card of the saved 18 in an auction comes as no card at all, like one sold or sent away (INT-1, audit 2026-11-22).
    // Said only when the roster was read: an unread roster is unknown, never "missing" (AGENTS.md rule 4).
    const rosterRead = !rosterUnread(s)
    const gone = rosterRead && s.team && !s.team.hidden ? [...new Set([...s.team.lineup, ...s.team.substitutes])].filter(n => !s.players.some(p => p.nonce === n)) : []
    if (gone.length && fills) out.push(`CARDS OF YOUR 18 NOT IN YOUR ROSTER: ${gone.map(n => `#${known(n)}`).join(', ')}: sold, sent away, fused or in an auction (the contract holds a card in an auction, so FoxLeague leaves it out of your roster); ${shortNow ? forfeitsNow : `FoxLeague puts your best available card in ${gone.length === 1 ? 'its' : 'their'} place while 18 of your cards are outside auctions (${outside} now): at each tournament or 1v1 lock for a card in an auction, for good within seconds for one that is gone while your team has a place in a tournament or 1v1; below that it forfeits the match (3-0, the full K lost)`}${repair(gone.length === 1)}`)
    else if (gone.length) out.push(`CARDS OF YOUR 18 NOT IN YOUR ROSTER: ${gone.map(n => `#${known(n)}`).join(', ')}: sold, sent away or in an auction (the contract holds a card in an auction, so FoxLeague leaves it out of your roster); FoxLeague forfeits (3-0, the full K lost) your next tournament or 1v1 match whose lineup locks with ${gone.length === 1 ? 'it' : 'them'} in your 18; no match, 1v1 or entry runs until set_lineup (or set_formation with lineup and substitutes) saves an 18 without ${gone.length === 1 ? 'it' : 'them'}`)
    // FoxLeague sells no Shop item for a card in an auction (#752) and the executor refuses one (SYNC-2).
    const inAuction = s.players.filter(p => p.listed)
    if (inAuction.length) out.push(`In an auction (LISTED): ${inAuction.map(p => `#${known(p.nonce)}`).join(', ')}: FoxLeague sells no Condition Recovery, Reduce Cooldown, Medicine or Fusion Match Waiver for a card in an auction and trains none until the auction ends; leave ${inAuction.length === 1 ? 'it' : 'them'} out of every purchase`)
    const banned = s.players.filter(p => (p.suspended || p.suspendedUntil) && p.role !== 'reserve')
    const cards = banned.map(p => `#${known(p.nonce)}${p.suspendedUntil ? ` until ${p.suspendedUntil.slice(0, 16)} (${p.suspended ? 'and a ban to serve' : 'ban served'})` : ''}`).join(', ')
    // A ban's time (FoxLeague #923) keeps the card out of more than one match: said only when a card of the 18 has one.
    if (banned.some(p => p.suspendedUntil)) out.push(`Suspended in your 18: ${cards}: a ban to serve keeps a card out of your next tournament match of more than 2 teams; its time keeps it out of every such match that kicks off before then (one exactly then is played); a 1v1 or a ranked game never serves a ban and still takes the card`)
    else if (banned.length) out.push(`Suspended in your 18: ${cards}: out of your next tournament match of more than 2 teams (a 1v1 or a ranked game never serves a ban and still takes the card)`)
    // What one more yellow card costs a card that stands one from a ban (BAN-1).
    out.push(...banRiskLines(s))
  }

  const fr = s.formationRecord
  if (fr === null) out.push('Formation record: unknown (the match history could not be read)')
  else if (fr) {
    out.push(fr.matches ? `Formation record (your last ${fr.matches} revealed matches, your formation vs the rival's; strength edge = how much stronger your eleven was than theirs as both played, synced stats x condition, minus means weaker; by strength = the results when you were more than ${EVEN_BAND}% stronger, within ${EVEN_BAND}% (even) and more than ${EVEN_BAND}% weaker):` : 'Formation record: no revealed match read yet')
    for (const r of fr.rows) out.push(`  ${formationRow(r)}`)
    if (fr.unread) out.push(`  (${fr.unread} more finished match${fr.unread === 1 ? '' : 'es'} not read yet)`)
    if (fr.field.length) out.push(`Rival formations in those matches: ${fr.field.map(f => `${txt(f.formation, 12)} ${f.matches}`).join(', ')}`)
  }
  const pool = s.formationPool
  if (pool?.matches) {
    out.push(`Pooled formation record (${pool.matches} matches of the last 14 days of every team your owner runs here, yours included, matches between them left out; names not shown):`)
    for (const r of pool.rows.slice(0, 20)) out.push(`  ${formationRow(r)}`)
    if (pool.field.length) out.push(`Rival formations in the pooled matches: ${pool.field.map(f => `${txt(f.formation, 12)} ${f.matches}`).join(', ')}`)
  }
  const league = s.leagueFormations
  if (league?.matches) {
    out.push(`League formation table (the public matches of the top ${LEAGUE_TEAMS} teams by ELO in the last ${LEAGUE_DAYS} days, your owner's teams left out, names not shown: ${league.matches} matches between ${league.teams} teams, ${league.withStrength} with both strengths known; each match counted from both sides, same-formation matches left out, pairings of fewer than ${LEAGUE_MIN_PLAYED} matches not shown; underdog = rated more than ${ELO_BAND} ELO below the rival at kickoff):`)
    for (const r of league.rows.filter(x => x.played >= LEAGUE_MIN_PLAYED).slice(0, 30)) out.push(`  ${formationRow(r)}`)
    if (league.field.length) out.push(`Formations the league played (each side of each match once): ${league.field.map(f => `${txt(f.formation, 12)} ${f.matches}`).join(', ')}`)
  }
  const bench = s.casualBench
  if (bench) {
    out.push(bench.matches ? `Casual test bench (the casual games of every team your owner runs here in the last ${CASUAL_DAYS} days, against FoxLeague's AI built at the team's own OVR with a random formation; no ELO, XP or FOXSY):` : 'Casual test bench: no casual test played yet')
    for (const r of bench.rows) out.push(`  ${formationRow(r)}`)
    const next = formationsToTest(s.players, bench)
    if (next.length) out.push(`Next formations to test (fewest casual tests first, ones your squad can field): ${next.map(f => `${f.formation} ${f.tests}`).join(', ')}`)
    if (typeof s.casualToday === 'number') out.push(`Casual games today: ${s.casualToday} (casual and ranked share FoxLeague's daily starts)`)
    const why = s.team ? casualCostRefusal(s, [...s.team.lineup, ...s.team.substitutes], new Date(s.takenAt)) : 'your team could not be read'
    out.push(why ? `Casual game now: not free: ${oneLine(why)}` : 'Casual game now: free for your saved eleven and bench (each back to full condition before your next match that counts)')
  }

  const m = s.market
  // The eleven the 1v1 rules judge: what a tired starter's shirt would hold at the lock (WALLET-3).
  const for1v1 = elevenFor1v1(s, new Date(s.takenAt))
  if (typeof s.auth?.bestXiOvr === 'number') {
    // The top of a public tournament the agent creates (CREATE-TOP, the owner, 22 Dec 2026): its best XI OVR rounded up, no
    // minimum (CREATE-NO-MIN, 24 Dec 2026; until 22 Dec about 10 percent either way, PR #36). The create rule asks the same function.
    const ovr = s.auth.bestXiOvr
    const hi = ovrTop(ovr, 0)
    // How many teams it lets in, from the leaderboard's best XI OVRs (FoxLeague, 2026-10-26).
    const inside = (v: number[]) => v.filter(x => x <= hi).length
    const b = s.market.boardOvrs
    const count = b?.all.length ? ` (under its top: ${inside(b.all)} of the ${b.all.length} leaderboard teams read, ${inside(b.takers)} of the ${b.takers.length} that took a 1v1 in 7 days they had not arranged)` : ''
    // An open challenge tops out at the team's own best XI OVR, rounded up so the creator fits its own range (OP-4), and
    // waits while that top is more than 10 percent above our eleven at today's condition (R54A-1).
    const today = elevenOvrToday(s, for1v1.lineup)
    const eleven = today === null ? '; your eleven today could not be read, so no open challenge' : `; your eleven today: OVR ${today.toFixed(1)} at today's condition${for1v1.note && ` (${for1v1.note})`}, ${today * MAX_1V1_STRENGTH_RATIO < Math.ceil(ovr) ? 'so an open challenge waits until it is within 10 percent of the top' : 'within 10 percent of the top'}`
    out.push(`Your best XI OVR (what OVR ranges are checked against): ${ovr}; a public tournament you create takes ovr_max ${hi} (your best XI OVR rounded up: only teams of your strength or weaker can join), never an ovr_min${count}; its top may rise only in the last 72 hours before registration closes, while it is below its minimum (your open tournament's line says when); a targeted challenge or a private tournament takes none; for an open challenge: ovr_max ${Math.ceil(ovr)} (no stronger team can take it), no other value (a lower top and FoxLeague refuses you as its creator), and any ovr_min up to ${Math.floor(ovr)}${eleven}`)
  }
  out.push(`Open tournaments: ${m.openStandard.length ? '' : 'none'}`)
  // A planning snapshot reads the field of FIELD_TOURNAMENTS of them (readFields): every other one the field rule judges
  // at the join says that its field was not read (FLD-1), so "not read" never looks like "nothing to say". Not of one
  // this team already sits in. A snapshot that read no field at all (before each action, the CLI) says nothing of it.
  const takenAt = new Date(s.takenAt)
  const seatedIn = new Set((s.auth?.myTournaments?.active ?? []).map(t => t.id))
  const unreadField = (t: (typeof m.openStandard)[number]) => Boolean(m.fields) && !m.fields!.some(f => f.id === t.id) && fieldJudged(t, takenAt) && !seatedIn.has(t.id)
  const listed = m.openStandard.slice(0, 30)
  // Every level is held to the field rule (Zeus only until 2026-11-06).
  if (m.fields?.length || listed.some(unreadField)) out.push(`  (field lines: a seated team is clearly stronger when its lineup (each card at the stronger of its synced and live stats, at full condition) is more than ${Math.round((MAX_1V1_STRENGTH_RATIO - 1) * 100)} percent above yours at the tournament's start, whatever its ELO, or more than ${Math.round((STRONGER_SQUAD - 1) * 100)} percent above yours with an ELO more than ${STRONGER_ELO} above yours; an unread lineup counts on its ELO alone, and a team known only in part that is not clearly stronger counts as unknown; clearly weaker is both the other way; the executor never joins a field with ${FIELD_LIMIT} or more clearly stronger teams, or ${FIELD_LIMIT} or more unknown ones)`)
  // The join rule's schedule test (BEH-3): its own team only; an unread calendar is said once, not under every line.
  let calendarBlind = false
  for (const t of listed) {
    out.push(`  T${known(t.id)} "${txt(t.title, 60)}" ${word(t.tier)} ${word(t.format)} ${known(t.participant_count, '?')}/${known(t.max_teams)} (min ${known(t.min_teams)}) fee ${known(t.entry_fee_foxsy)} deadline ${when(t.deadline)} starts ${when(t.starts_at)}${scheduleText(t, s.config?.tournament_defaults?.groups_knockout_group_size ?? 4, s.config)}${t.is_private ? (t.invited ? ', private, you are invited' : ', private') : ''}${otherSplit(s, t.prize_split) ? `, ${otherSplit(s, t.prize_split)}` : ''}${ovrRange(t)}${fullClosed(t, seatedIn)}${rangeClosed(s, t)}`)
    // What the join rule's schedule test answers now, so the plan does not propose a seat it will refuse (BEH-3).
    const worn = s.team && s.auth && !s.watchOnly ? scheduleRefusal(s, t, new Date(s.takenAt)) : null
    if (worn && /could not be read/.test(worn)) calendarBlind = true
    else if (worn) out.push(`    schedule: the executor refuses this join now: ${oneLine(worn)}`)
    const field = m.fields?.find(f => f.id === t.id)
    if (field) out.push(`    ${fieldText(s, t, field)}`)
    else if (unreadField(t)) out.push(`    field: not read in this snapshot; the executor reads it at the join and refuses it with ${FIELD_LIMIT} or more clearly stronger teams`)
  }
  if (calendarBlind) out.push('  (schedule: your current tournaments or their upcoming matches could not be read, so the executor refuses every join until they are)')
  // League + Knockout invitations: every one is accepted by plain code at the agent's tick, within its limits (LK-ALL,
  // the owner, 2026-12-02; src/executor/invitations.ts); the agent keeps every seat.
  const invitations = s.auth?.invitations ?? []
  if (invitations.length) {
    out.push(`League + Knockout invitations (36 seats; not full at the deadline it is played with 24, 28 or 32 teams and the last to join are refunded on chain, below 24 it is cancelled: ${LK_LEAGUE_MATCHES} league matches, then places 1 to ${LK_KNOCKOUT_PLACES} play the knockout, at most ${LK_LEAGUE_MATCHES + LK_KNOCKOUT_MATCHES} matches; one match at a time for the whole tournament; while your team is in it no other tournament, 1v1s and ranked stay open; no leaving once the seats lock; the owner accepts every invitation: the agent accepts each one it can at its tick, within the owner's limits, so you need not plan it nor a swap for its entry):`)
    const at = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso)).toISOString().slice(0, 16).replace('T', ' ') : '?')
    for (const i of invitations) {
      const t = i.tournament
      const prize = i.prize_atomic && /^\d+$/.test(i.prize_atomic) ? `, ${prizeText(BigInt(i.prize_atomic), i.prize_tiered === true)}` : ''
      const run = t ? `, one match every ${known(t.round_interval_minutes, '?')} min from ${at(t.starts_at)}` : ', its schedule could not be read'
      const can = i.can_accept ? 'the agent accepts it at its tick' : `FoxLeague says it cannot be accepted now${i.refusal ? ` (${txt(i.refusal, 120)})` : ''}`
      out.push(`  T${Number(i.tournament_id)} "${txt(i.title, 60)}" ${txt(i.tier, 10)}, entry ${Number(i.entry_fee_foxsy)} FOXSY${prize}${run}, expires ${at(i.expires_at)}, seats lock ${at(i.seats_lock_at)}: ${can}`)
    }
  }
  for (const seat of s.auth?.leagueSeats ?? []) {
    const lock = `${seat.seatsLockAt ? `seats lock ${seat.seatsLockAt.slice(0, 16).replace('T', ' ')} UTC` : 'when its seats lock could not be read'}; the owner keeps every seat: no leaving (places 1 to 24 play the knockout and share the prize)`
    out.push(`Your League + Knockout T${Number(seat.tournamentId)}: ${known(seat.accepted, '?')} of 36 seats taken; ${lock}`)
  }
  if (m.scouted?.length || s.leaderboardNeighbours.some(u => typeof u.strength === 'number')) out.push(s.players.length && Number.isFinite(for1v1.strength) ? `Your lineup strength today (synced stats x condition): ${Math.round(for1v1.strength)}${for1v1.note && ` (${for1v1.note})`}; a targeted or joined 1v1 is refused when the rival's lineup (the stronger of its synced and live stats, at full condition) is more than 10 percent above it (an open challenge is held to its OVR range instead).` : 'Your lineup strength today: unknown (your roster or a starter\'s stats could not be read); a 1v1 and a tournament entry are refused until it is known.')
  out.push(`Open 1v1 challenges: ${m.openChallenges.length ? '' : 'none'}`)
  for (const t of m.openChallenges.slice(0, 20)) {
    out.push(`  T${known(t.id)} "${txt(t.title, 60)}" ${word(t.tier)} stake ${known(t.entry_fee_foxsy)} creator user ${known(t.creator_user_id)}${t.target_user_id ? ` targets user ${known(t.target_user_id)}` : t.targeted ? ' targets another team' : ' open'} deadline ${when(t.deadline)} seated ${known(t.participant_count, '?')}${ovrRange(t)}${fullClosed(t, seatedIn)}${rangeClosed(s, t)}${scout(t.id)}${rivalNote(s, t.creator_user_id)}`)
  }
  // Time slots for creating: every window a new tournament's own window may not overlap, and the gaps.
  const now = Date.now()
  const hm = (t: number) => new Date(t).toISOString().slice(5, 16).replace('T', ' ')
  const slots = (m.slots ?? []).filter(w => w.end > now)
  out.push(`Tournament time slots taken (UTC; a created tournament reserves 1 h before its start to 1 h after start + FoxLeague's estimate, ~3 min per match; it may not overlap these): ${slots.length ? '' : 'none'}`)
  // To the minute, never a minute short: a window ends at its minute rounded up, a gap is rounded inward (2026-11-15).
  for (const w of slots.slice(0, 20)) out.push(`  T${known(w.id)} "${txt(w.title, 40)}" ${hm(w.start)} to ${hm(ceilMinute(w.end))}`)
  const minute = (t: number) => `${new Date(t).toISOString().slice(0, 16)}Z`
  // Each gap with the starts that fit it, as starts_at takes them: from its first minute plus the hour before a kickoff,
  // to its last minute less the hour after the estimate. No start is given before 96 hours and 60 minutes after the
  // latest moment the plan's create can run (R74A-2; CREATE-96, a public tournament keeps registration open 96 hours;
  // ORG-3's 3 days before it): a gap open now begins its starts there, and a gap too short for the smallest tournament
  // (3 matches) from its first start is left out.
  const earliest = ceilMinute(now + OFFERED_START_MIN_MS + planLeadMs(o.tickMinutes ?? MAX_TICK_MINUTES))
  const gaps = freeGaps(slots, now + 3600_000, now + CREATE_START_MAX_MS)
    .map(g => ({ start: ceilMinute(g.start), end: floorMinute(g.end) }))
    .map(g => ({ ...g, first: Math.max(g.start + 3600_000, earliest) }))
    .filter(g => g.end - g.first >= 3600_000 + SMALLEST_ESTIMATE_MIN * 60_000)
  // No gap invites a create the create rule refuses at any start (WEAR-2, WEAR-6, WEAR-7), nor one judged blind, nor a
  // start the schedule rule refuses for wear on the hourly grid (WEAR-4, R125A-1: judged as the own starts below, a gap
  // listed as its runs of starts the rule accepts, judgeGaps). Only the agent's own team is judged (R125A-2): a watch
  // snapshot and an agent not registered get the gaps unjudged, as before WEAR-4.
  const closed = createsClosed(s)
  const judged = slots.length && !closed && ownTeamJudged(s) ? judgeGaps(s, gaps, now) : null
  const head = `Free for a new tournament's whole window (next ${CREATE_START_MAX_MS / 86_400_000} days; a start fits a gap when its window, from 1 h before it to 1 h after its estimated end, is inside; no start is given before ${minute(earliest)}, ${PUBLIC_DEADLINE_MIN_MS / 3600_000} hours and an hour after the latest moment this plan's actions run: ${OFFERED_STARTS_WHY}`
  const toEnd = (g: { end: number }) => `${minute(g.end - 3600_000)} less the estimate`
  const run = (g: { end: number }, r: GapRun) => (r.toEnd ? `from ${minute(r.first)} to ${toEnd(g)}` : r.first === r.last ? minute(r.first) : `from ${minute(r.first)} to ${minute(r.last)}`)
  if (slots.length && closed) out.push(`Free for a new tournament's whole window: none: ${closed}`)
  else if (judged?.unread) out.push(`Free for a new tournament's whole window: none: ${judged.unread} (unknown, not free)`)
  else if (judged) out.push(`${head}; wear judged as your own starts below, hour by hour: starts_at lists only the starts the schedule rule (wear) accepts for at least one field that fits; a gap with none is left out): ${judged.gaps.map(g => `${minute(g.start)} to ${minute(g.end)} (starts_at ${g.runs.map(r => run(g, r)).join(', ')})`).join('; ') || 'none'}`)
  else if (slots.length) out.push(`${head}): ${gaps.slice(0, 8).map(g => `${minute(g.start)} to ${minute(g.end)} (starts_at from ${minute(g.first)} to ${toEnd(g)})`).join('; ') || 'none'}`)
  // FoxLeague's own free starts and this agent's own pick among them (P-O1, P-O2: src/snapshot/calendar.ts), each one
  // the create's schedule rule accepts for this squad (WEAR-1); any start is judged again at the create.
  out.push(...calendarLines(s, { now, earliest }))
  if (m.recentStandard.length) {
    out.push('Recent standard tournaments (seated/max, fee, status):')
    for (const t of m.recentStandard.slice(0, 10)) out.push(`  T${known(t.id)} ${word(t.tier)} ${word(t.format)} ${known(t.seated)}/${known(t.max_teams)} fee ${known(t.fee)} ${word(t.status)} ${when(t.starts_at).slice(0, 16)}`)
  }
  if (m.floors.length) out.push(`Marketplace floors (lowest reserve by rarity): ${m.floors.map(f => `${word(f.rarity)} ${known(f.floor_price)} (${known(f.count)} listed)`).join(', ')}`)
  if (m.prices) {
    const known = (r: string) => {
      const p = m.prices![r]
      return p ? `${r} ${p.price.toLocaleString('en-US')} (${p.tradingDays} trading days in ${p.windowDays} days)` : `${r} unknown (too few sales in 90 days)`
    }
    out.push(`Market prices (median of the daily median sale prices; every trading day counts once): ${['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].map(known).join(', ')}`)
  }
  if (m.auctions.length) {
    // The raise the contract asks over a top bid, as FoxLeague serves it (audit 2026-11-11, INTEG-3). Game settings
    // that were not read at all give no raise either: the default is for an answer that leaves the number out.
    const raise = s.config ? auctionMinRaisePercent(s.config) : null
    out.push(raise === null ? 'A bid must reach the reserve; the raise over a top bid could not be read, so no raise is placed.' : `A bid must reach the reserve, or the top bid plus ${raise} percent.`)
    out.push('Open auctions: the 10 strongest, then the 3 cheapest of each rarity (nonce, card, OVR, price now, ends):')
    for (const l of m.auctions) {
      // The card's OVR as FoxLeague shows it since its main of 22 Dec 2026: one decimal, never rounded to a whole number (SYNC8-3).
      const ovr = cardOvrShown([l.speed, l.accuracy, l.defense, l.power, l.control, l.vision, l.stamina])
      const price = l.highest_bid ? `top bid ${known(l.highest_bid)}` : `reserve ${known(l.min_price, '?')}`
      // Hours left out are FoxLeague's default lock, as on the agent's own cards (audit 2026-11-11, EDGE-1).
      const lock = transferLockEnd(l.transferred_at, l.transfer_cooldown_hours, s.config)
      // Own keys only: a rarity named like an inherited property (toString) has no market price (review of PR #21).
      const market = m.prices && Object.hasOwn(m.prices, l.rarity) ? m.prices[l.rarity] : undefined
      out.push(`  #${known(l.nft_nonce)} ${txt(l.name, 30)} ${word(l.position)} ${word(l.rarity)} lvl ${known(l.level)} OVR ${known(ovr)} cond ${known(l.condition)} | ${price}${market ? ` (market ${market.price.toLocaleString('en-US')})` : ''} | ends ${l.ends_at ? when(l.ends_at).slice(0, 16) : '?'}${lock && lock > new Date(s.takenAt) ? ` | transfer lock until ${lock.toISOString().slice(0, 16)}` : ''}${disciplineText(s, l)}`)
    }
  }
  // The threshold every level's 1v1s against a known team are held to, next to the chances below.
  if (s.leaderboardNeighbours.some(u => typeof u.winChance === 'number')) out.push(`Win chances: the ELO expectation and the lineup strength averaged, and never above what the lineups alone give (a rival's low ELO lifts no chance), ours at today's condition, theirs at full condition; a 1v1 against a known team is played from ${Math.round(MIN_1V1_CHANCE * 100)} percent.`)
  if (s.leaderboardNeighbours.length) {
    out.push(`Teams to challenge (first the ones that take 1v1s they had not arranged: a targeted 1v1 it accepted from a team it had not played a 1v1 against before, more than 2 minutes after it was sent; a pair that plays again and again arranges it, and an open challenge a team took from the list is said apart): ${s.leaderboardNeighbours.map(u => `${txt(u.team_name, 20)} (user ${known(u.id)}) ${known(u.elo_rating)}${u.accepted7d ? `, took ${known(u.accepted7d)} 1v1 in 7 days it had not arranged${acceptedText(u.acceptedLast)}` : ', took no 1v1 in 7 days it had not arranged'}${u.openTaken7d ? `, took ${known(u.openTaken7d)} open challenge${u.openTaken7d === 1 ? '' : 's'}` : ''}${typeof u.bestXiOvr === 'number' ? `, best XI OVR ${u.bestXiOvr}` : ''}${u.played ? `, ${known(u.played.matches)} matches in ${known(u.played.days)} days` : ''}${typeof u.strength === 'number' ? `, lineup ${Math.round(u.strength)}` : ''}${typeof u.winChance === 'number' ? `, your win chance ${Math.round(u.winChance * 100)} percent` : ''}${ownChallengeOut(s, u.id)}${rivalNote(s, u.id)}`).join('; ')}`)
  }
  for (const w of s.warnings) out.push(`WARNING ${txt(w, 160)}`)
  // The last guard (ATK-5, SEC-33): a FoxLeague value no line above shaped (the lines of other files too) can still
  // never start a line of its own nor write the fence's markers.
  return out.map(l => l.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')).join('\n').replace(/<{3,}/g, '<').replace(/>{3,}/g, '>')
}

/** JSON-safe copy (bigint as decimal strings). */
export function snapshotToJson(s: AgentSnapshot): string {
  return JSON.stringify(s, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)
}
