// A round robin of ours with home stadiums in the shapes FoxLeague answers (routes/divisions_stadiums.rs and
// routes/tournaments.rs, main 4fe448e2d): the terms of the tournament, its matches and our upcoming rows.

import { snapshot, tournament } from '../fixtures.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'

export const HOME = 'b8HcT0vW3qLs-Jm6Nd2yUe'
export const NEXT = 'Zk4_pQ7rTn1XwB9cVf5sGa'
export const AWAY = 'Qm2LrY8tKd6JhN3bWx0PzE'
export const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()

/** The stadium terms of a tournament with an entry fee of 1,000 FOXSY: each 10,000 seats above the free ones cost 10. */
export const TERMS = { booking_open: true, step_price_foxsy: 10, free_seats: 10_000, max_seats: 100_000, step_seats: 10_000 }

const row = (id: string, home: string, away: string, hours: number, more: Record<string, unknown> = {}) => ({
  id, home_team_name: home, away_team_name: away, scheduled_at: inHours(hours), status: 'scheduled', round_number: 1, round_label: 'Round 1', stadium_seats: 10_000, stadium_booking_open: true, ...more,
})

/** T60 as GET /api/tournaments/60 answers it: two home matches of ours and one away. */
export function detail(o: { stadiums?: unknown; home?: Record<string, unknown>; next?: Record<string, unknown>; away?: Record<string, unknown>; t?: Record<string, unknown> } = {}): Record<string, unknown> {
  const t = tournament(60, { status: 'active', format: 'round_robin', home_and_away: true, max_teams: 8, created_at: inHours(-48), ...o.t }) as { tournament: object }
  return {
    tournament: t.tournament,
    participants: [
      { id: 1, user_id: 100, team_name: 'Agent', wallet_address: 'erd1agent', elo_rating: 1200 },
      { id: 2, user_id: 900, team_name: 'Rival', wallet_address: 'erd1rival', elo_rating: 1200 },
      { id: 3, user_id: 901, team_name: 'Third Town', wallet_address: 'erd1third', elo_rating: 1300 },
    ],
    standings: [
      { participant_id: 3, played: 4, won: 4, drawn: 0, lost: 0, goals_for: 8, goals_against: 1, points: 12 },
      { participant_id: 2, played: 5, won: 3, drawn: 0, lost: 2, goals_for: 6, goals_against: 4, points: 9 },
      { participant_id: 1, played: 5, won: 2, drawn: 1, lost: 2, goals_for: 5, goals_against: 5, points: 7 },
    ],
    stadiums: 'stadiums' in o ? o.stadiums : TERMS,
    matches: [
      row(HOME, 'Agent', 'Rival', 3, o.home),
      row(NEXT, 'Agent', 'Third Town', 27, o.next),
      row(AWAY, 'Rival', 'Agent', 15, o.away),
    ],
  }
}

/** Our snapshot in T60: the three matches still to play, the strategy lock 30 minutes before each. */
export function inSeason(more: { home?: Record<string, unknown> } = {}): AgentSnapshot {
  const s = snapshot()
  const up = (id: string, hours: number, isHome: boolean, opponent: string, extra: Record<string, unknown> = {}) => ({
    tournament_id: 60, tournament_title: 'T60', round_label: 'Round 1', group_name: null, is_home: isHome, opponent_name: opponent, scheduled_at: inHours(hours), strategy_locks_at: inHours(hours - 0.5),
    locked: false, phase: 'upcoming', tournament_match_id: id, home_score: null, away_score: null, ...extra,
  })
  s.config = { ...s.config!, stadiums: { tournaments_live_from: inHours(-72), new_tournaments_from: inHours(-72) } } as never
  s.auth!.myTournaments!.active = [(detail() as { tournament: never }).tournament]
  s.auth!.upcoming!.matches = [up(HOME, 3, true, 'Rival', more.home), up(AWAY, 15, false, 'Rival'), up(NEXT, 27, true, 'Third Town')] as never
  return s
}

export const BUY = { type: 'buy', product: 'stadium', tournament_id: 60, tournament_match_id: HOME, seats: 60_000 } as const
export const quote = (seats = 60_000, price = ((seats - 10_000) / 10_000) * 10, id = HOME) => ({ bookings: [{ tournament_match_id: id, seats, price_foxsy: price }], total_foxsy: price })
