// Whether a team is out of a League + Knockout (Champions FoxLeague) that still runs, from FoxLeague's public answer for
// it (GET /api/tournaments/{id}). FoxLeague frees such a team for other tournaments at once (next-foxleague
// league_invitations.rs still_in_league_knockout, out_of_league_knockout; the owner of FoxLeague, 16 Oct 2026). The
// answer shows only what has aired, as FoxLeague's rule reads only what has aired.

import { LK_KNOCKOUT_PLACES } from '../executor/rules.ts'
import type { TournamentDetail } from '../foxleague/types.ts'

type Row = Record<string, unknown>

/**
 * The rounds whose loser is out: a round of another name proves nothing. Not the semi-finals (their losers play the
 * third place match) nor the final round, which ends the edition for each team that played in it.
 */
const LOSER_OUT = new Set(['Play-off', 'Round of 16', 'Quarterfinal'])

const rowsOf = (v: unknown): Row[] | null => (Array.isArray(v) && v.every(r => typeof r === 'object' && r !== null) ? (v as Row[]) : null)
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
/** Played and aired: FoxLeague gives a forfeited match (3-0) the status "forfeit", never "finished" (public_match_status). */
const finished = (m: Row) => (m.status === 'finished' || m.status === 'forfeit') && isCount(m.home_score) && isCount(m.away_score)

/**
 * True only when it is proven that `userId`'s team has no match left in this League + Knockout. FoxLeague's rule, in the
 * three ways it can go out:
 * - a tie of the play-off, the round of 16 or the quarter-finals lost: the goals of both legs, then leg 2's penalties;
 * - past place 24 of the league: all 24 places of the knockout are drawn and other teams hold them;
 * - its final or third place match played.
 * Matches name their teams and carry no id, so a name two participants share proves nothing. Anything missing, unread or
 * unclear is "not out" (rule 4): the agent then waits until the edition is over, as it did before.
 */
export function outOfLeagueKnockout(detail: TournamentDetail | null | undefined, userId: number): boolean {
  if (detail?.tournament?.format !== 'league_knockout') return false
  const participants = rowsOf(detail.participants)
  const rounds = rowsOf(detail.rounds)
  const matches = rowsOf(detail.matches)
  if (!participants || !rounds || !matches) return false
  const name = participants.find(p => p.user_id === userId)?.team_name
  if (typeof name !== 'string' || !name || participants.filter(p => p.team_name === name).length !== 1) return false
  const plays = (m: Row) => m.home_team_name === name || m.away_team_name === name
  const own = matches.filter(plays)
  if (!own.length || !own.every(finished)) return false
  const labels = new Map(rounds.filter(r => r.round_type === 'knockout').map(r => [r.round_number, r.round_label]))
  const knockout = matches.filter(m => labels.has(m.round_number))
  const mine = knockout.filter(plays)
  if (!mine.length) return drawnWithout(name, knockout, participants)
  return mine.some(m => {
    const label = labels.get(m.round_number)
    if (label === 'Final') return true
    return typeof label === 'string' && LOSER_OUT.has(label) && m.leg === 2 && lostTie(name, m, knockout)
  })
}

/** All 24 places of the knockout are drawn, each to a participant of its own and none of them this team. */
function drawnWithout(name: string, knockout: Row[], participants: Row[]): boolean {
  const names = new Set(participants.map(p => p.team_name))
  const held = new Map<number, unknown>()
  for (const m of knockout) {
    for (const [place, team] of [[m.home_seed_place, m.home_team_name], [m.away_seed_place, m.away_team_name]]) {
      if (place === null || place === undefined) continue
      if (!isCount(place) || place < 1 || place > LK_KNOCKOUT_PLACES || typeof team !== 'string' || team === name || !names.has(team)) return false
      if (held.has(place) && held.get(place) !== team) return false
      held.set(place, team)
    }
  }
  return held.size === LK_KNOCKOUT_PLACES && new Set(held.values()).size === LK_KNOCKOUT_PLACES
}

/** The tie that ended with `leg2` is lost for this team. Level on goals with no penalties told is not (FoxLeague decides it by the league place). */
function lostTie(name: string, leg2: Row, knockout: Row[]): boolean {
  const first = knockout.filter(m => m.round_number === leg2.round_number && m.bracket_position === leg2.bracket_position && m.leg === 1)
  const leg1 = first[0]
  if (first.length !== 1 || !leg1 || !isCount(leg2.bracket_position) || !finished(leg1) || leg1.home_team_name !== leg2.away_team_name || leg1.away_team_name !== leg2.home_team_name) return false
  const home = Number(leg2.home_score) + Number(leg1.away_score)
  const away = Number(leg2.away_score) + Number(leg1.home_score)
  const atHome = leg2.home_team_name === name
  if (home !== away) return atHome ? home < away : away < home
  const [homePens, awayPens] = [leg2.home_penalty, leg2.away_penalty]
  if (!isCount(homePens) || !isCount(awayPens) || homePens === awayPens) return false
  return atHome ? homePens < awayPens : awayPens < homePens
}
