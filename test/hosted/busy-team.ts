// The largest plan request a team can make, for the hosted prompt budget (A-1): a squad of 45 cards with every mark,
// each list of the snapshot at the most the digest shows, the longest strategy, a full history and a full previous
// plan. Names and titles at the most characters the digest keeps of them.
import type { AgentSnapshot, PlayerView } from '../../src/snapshot/snapshot.ts'
import type { FormationRecordRow } from '../../src/snapshot/formations.ts'
import type { ActivityRow } from '../../src/store/db.ts'
import type { Tournament } from '../../src/foxleague/types.ts'
import type { PlanInput } from '../../src/strategist/strategist.ts'
import type { BudgetView } from '../../src/executor/budget.ts'
import { DEFAULT_SETTINGS } from '../../src/store/settings.ts'
import { card, snapshot, withFixture } from '../fixtures.ts'

const FORMATIONS = ['4-4-2', '4-4-2o', '4-3-3', '4-3-3w', '4-3-3b', '5-3-2', '4-2-3-1', '5-2-3']
const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()
const long = (n: number, w = 'Wanderers') => `${w} ${'x'.repeat(Math.max(0, n - w.length - 1))}`

function row(mine: string, theirs: string, played: number): FormationRecordRow {
  const wdl: [number, number, number] = [3, 2, 3]
  return { mine, theirs, played, won: 5, drawn: 2, lost: played - 7, goalsFor: 21, goalsAgainst: 17, edge: -4, bands: { stronger: wdl, even: wdl, weaker: wdl }, underdog: wdl }
}

function tournamentRow(id: number, more: Partial<Tournament> = {}): Tournament {
  return {
    id, creator_user_id: 900 + id, title: long(60, 'Open Cup'), description: null, format: 'groups_knockout', tier: 'silver', featured: false, max_teams: 32, min_teams: 6,
    entry_fee_foxsy: 2500, status: 'open', deadline: at(30 + id), starts_at: at(32 + id), round_interval_minutes: 60, has_third_place_match: true, sc_tournament_id: id,
    winner_user_id: null, runner_up_user_id: null, third_place_user_id: null, created_at: at(-5), started_at: null, ovr_min: 30, ovr_max: 44, completed_at: null, cancelled_at: null,
    participant_count: 9, target_user_id: null, challenge_deadline_minutes: null, is_private: false, home_and_away: false, developer_mode: false, ...more,
  }
}

/** The busiest snapshot: every list at the most the digest prints. */
export function busySnapshot(): AgentSnapshot {
  const rarities: PlayerView['rarity'][] = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary']
  const extra = Array.from({ length: 27 }, (_, i) => card(100 + i, (['GK', 'DEF', 'MID', 'FWD'] as const)[i % 4]!, 'reserve', {
    name: long(30, 'Maximiliano'), rarity: rarities[i % 5]!, cap: [30, 55, 75, 90, 100][i % 5]!, dirty: true, condition: 40 + i,
    synced: { speed: 41, accuracy: 42, defense: 43, power: 44, control: 45, vision: 46, stamina: 47 },
    live: { speed: 42, accuracy: 43, defense: 44, power: 45, control: 46, vision: 47, stamina: 48 },
    xp: { speed: 1900, accuracy: 1800, defense: 1700, power: 1600, control: 1500, vision: 1400, stamina: 1300 },
    competitiveMatches: 12, fusionMatchCredit: 3, fusionReadyAt: at(200), injuredUntil: i % 6 === 0 ? at(50) : null, banYellows: 2, suspended: i % 9 === 0, ageYears: 31.4,
  }))
  const s = withFixture(snapshot(extra))
  for (const p of s.players) Object.assign(p, { dirty: true, xp: { speed: 1900, accuracy: 1800, defense: 1700, power: 1600, control: 1500, vision: 1400, stamina: 1300 }, banYellows: 1 })
  s.profile!.team_name = long(20, 'Rosario')
  s.auth!.bestXiOvr = 41.7
  s.auth!.upcoming!.matches = Array.from({ length: 8 }, (_, i) => ({
    tournament_id: 60 + i, tournament_title: long(60, 'Silver Series'), round_label: 'Quarter-final 1', group_name: null, is_home: true, opponent_name: long(20, 'Dynamo'),
    scheduled_at: at(2 + i * 3), strategy_locks_at: at(1.5 + i * 3), locked: false, phase: 'upcoming', home_score: null, away_score: null,
  })) as never
  s.auth!.myTournaments!.active = Array.from({ length: 4 }, (_, i) => tournamentRow(60 + i, { status: 'active' })) as never
  s.auth!.challengesForMe = Array.from({ length: 3 }, (_, i) => ({ tournament_id: 700 + i, creator_team_name: long(20, 'Lyon'), creator_user_id: 800 + i, entry_fee_foxsy: 2000, deadline: at(1) })) as never
  s.formationRecord = { matches: 120, unread: 3, rows: FORMATIONS.flatMap(a => FORMATIONS.map(b => row(a, b, 9))), field: FORMATIONS.map(f => ({ formation: f, matches: 15 })) }
  s.formationPool = { matches: 300, unread: 0, rows: FORMATIONS.flatMap(a => FORMATIONS.map(b => row(a, b, 12))), field: FORMATIONS.map(f => ({ formation: f, matches: 40 })) }
  s.leagueFormations = { matches: 900, teams: 50, withStrength: 800, rows: FORMATIONS.flatMap(a => FORMATIONS.map(b => row(a, b, 20))), field: FORMATIONS.map(f => ({ formation: f, matches: 110 })) }
  s.casualBench = { matches: 40, unread: 0, rows: FORMATIONS.map(f => row(f, '4-4-2', 5)), field: [] }
  s.casualToday = 2
  s.market = {
    openStandard: Array.from({ length: 35 }, (_, i) => tournamentRow(200 + i)),
    openChallenges: Array.from({ length: 25 }, (_, i) => tournamentRow(400 + i, { max_teams: 2, min_teams: 2, format: 'knockout', title: long(60, 'Duel'), creator_user_id: 600 + i })),
    recentStandard: Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, tier: 'silver', format: 'round_robin', max_teams: 8, seated: 6, fee: 1500, status: 'completed', starts_at: at(-20 - i) })),
    scouted: Array.from({ length: 4 }, (_, i) => ({ id: 400 + i, elo: 1450, strength: 300, formations: ['4-3-3', '4-4-2', '5-3-2'] })),
    slots: Array.from({ length: 25 }, (_, i) => ({ id: 300 + i, title: long(40, 'Gold Night'), start: Date.now() + (5 + i * 9) * 3600_000, end: Date.now() + (7 + i * 9) * 3600_000 })),
    auctions: Array.from({ length: 25 }, (_, i) => ({
      nft_nonce: 5000 + i, name: long(30, 'Petrescu'), position: 'MID', rarity: rarities[i % 5], level: 22, speed: 60, accuracy: 61, defense: 62, power: 63, control: 64, vision: 65, stamina: 66,
      condition: 90, highest_bid: i % 2 ? 4200 : null, min_price: 4000, ends_at: at(10), transferred_at: at(-100), transfer_cooldown_hours: 504, ban_yellow_cards: 2, bans_pending: 1, injured_until: at(30),
    })) as never,
    boardOvrs: { all: Array.from({ length: 50 }, (_, i) => 30 + (i % 20)), takers: Array.from({ length: 10 }, (_, i) => 32 + i) },
    floors: rarities.map(r => ({ rarity: r, floor_price: 1500, count: 12 })) as never,
    prices: Object.fromEntries(rarities.map(r => [r, { price: 5200, tradingDays: 25, windowDays: 90 }])) as never,
    fields: Array.from({ length: 4 }, (_, i) => ({ id: 200 + i, seated: 9, seats: Array.from({ length: 9 }, (_, j) => ({ userId: 900 + j, elo: 1400, strength: 280 })) })) as never,
  }
  s.leaderboardNeighbours = Array.from({ length: 10 }, (_, i) => ({
    id: 800 + i, wallet_address: 'erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th', team_name: long(20, 'Atletico'), elo_rating: 1400 + i, league: 'Silver',
    accepted7d: 3, acceptedLast: [{ at: at(-5), afterMin: 12 }, { at: at(-30), afterMin: 40 }, { at: at(-60), afterMin: 3 }], openTaken7d: 2, matches: 300, strength: 290, winChance: 0.52, played: { matches: 40, days: 7 }, bestXiOvr: 40.2,
  }))
  s.oneVOnes = { week: s.leaderboardNeighbours.map(u => ({ userId: u.id, count: 1, freeAt: null })), targeted: s.leaderboardNeighbours.map(u => ({ userId: u.id, sent: 2, accepted: 1, unanswered: 1, freeAt: at(20) })) }
  s.eloPairs = s.leaderboardNeighbours.map(u => ({ userId: u.id, meetings: 2, noEloUntil: null }))
  s.warnings = Array.from({ length: 5 }, () => long(160, 'FoxLeague answered slowly'))
  return s
}

const budget: BudgetView = {
  gameDay: '2026-12-12', month: '2026-12', spentTodayUsd: 1.2, dailyCapUsd: 10, remainingTodayUsd: 8.8, spentMonthUsd: 40, monthlyBudgetUsd: 300, remainingMonthUsd: 260,
  setupBudgetUsd: 30, remainingSetupUsd: 0, swappedTodayUsd: 2, swapAllowanceTodayUsd: 10, swappedMonthUsd: 20, swapAllowanceMonthUsd: 300, remainingSwapTodayUsd: 8, remainingSwapMonthUsd: 280,
} as unknown as BudgetView

/** A full history: 19 entries at the most the request keeps of each (300 characters) and the previous plan in full (2,000). */
function history(): ActivityRow[] {
  const rows: ActivityRow[] = [{ id: 1, agentIndex: 0, at: at(-2), kind: 'plan', status: 'info', summary: long(2000, 'Plan:'), detail: null, costUsd: 0.01, txHash: null }]
  for (let i = 0; i < 25; i++) rows.push({ id: 2 + i, agentIndex: 0, at: at(-3 - i), kind: 'join_tournament', status: 'refused', summary: long(400, 'Refused:'), detail: null, costUsd: null, txHash: null })
  return rows
}

/** The plan input of the busiest team: the longest strategy (1,500 characters, the propose_strategy limit). */
export function busyPlanInput(): PlanInput {
  return {
    snapshot: busySnapshot(),
    settings: { ...DEFAULT_SETTINGS, strategy: long(1500, 'Zeus (level 6 of 6):') },
    budget,
    recent: history(),
    dryRun: false,
    watch: { pages: ['mechanics/shop', 'mechanics/fusion (new)'], keys: ['shop_prices_foxsy', 'elo_pair_cap (new)'], routes: [], held: ['buy'] },
  }
}
