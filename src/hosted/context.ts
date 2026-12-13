// The fresh details the rules read for an action of a team FoxLeague hosts (rules.ts RulesContext), read through the
// team's hosted FoxLeague client: the reads the self-hosted executor makes for the free moves (executor.ts `context`),
// without its store, its pending payments or the chain. What the host cannot know is left unknown, never made up:
// - widening an OVR range: the self-hosted rule widens only a tournament the agent created itself, never the owner's.
//   A hosted team's creations are paid proposals the player signed, and the host does not learn which went through, so
//   `ownCreation` is false and the rule refuses (the player widens a range in the app);
// - the paid kinds get no details here: while the backend serves no spend of the team, nothing that pays FOXSY is
//   proposed (host.ts TeamState.paidRefusal), and the rules refuse an unread detail anyway.
// A read that fails is unknown (null), which the rules refuse where it matters (AGENTS.md rule 4).

import type { Action } from '../executor/actions.ts'
import type { RulesContext } from '../executor/rules.ts'
import { ApiRefusal, rivalStrength, type FoxLeague } from '../foxleague/api.ts'
import { levelsLive } from '../foxleague/levels.ts'
import type { TournamentDetail } from '../foxleague/types.ts'
import type { AgentSnapshot } from '../snapshot/snapshot.ts'
import type { AgentWallet } from '../wallet/wallet.ts'

export type HostedContext = Omit<RulesContext, 'settings' | 'now'>

/** The fresh details of one free move: `starts` are the team's last match starts the host made (its own record). */
export async function hostedRulesContext(fox: FoxLeague, wallet: AgentWallet, snap: AgentSnapshot, a: Action, now: Date, starts: { match: Date | null; ranked: Date | null } = { match: null, ranked: null }): Promise<HostedContext> {
  const soft = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn()
    } catch {
      return null
    }
  }
  const out: HostedContext = { lastMatchStartAt: starts.match, lastRankedStartAt: starts.ranked }
  let tournament: TournamentDetail | null | undefined
  if (a.type === 'join_tournament' || a.type === 'leave_tournament' || a.type === 'widen_range') {
    try {
      tournament = await fox.tournament(a.tournament_id, wallet)
    } catch (err) {
      // FoxLeague's refusal is "no such tournament for you"; anything else is a failed read, which fails the move.
      if (!(err instanceof ApiRefusal)) throw err
      tournament = null
    }
    out.tournament = tournament
  }
  if (a.type === 'widen_range') out.ownCreation = false
  if (a.type === 'play_match' && a.match_type === 'ranked' && levelsLive(snap.config, now)) out.rankedTicket = await soft(() => fox.rankedTicket(wallet))
  const t = tournament?.tournament
  if (a.type === 'join_tournament' && t) {
    if ((t.ovr_min ?? null) !== null || (t.ovr_max ?? null) !== null) {
      const best = await soft(() => fox.bestXiOvr(wallet))
      out.bestXiOvr = typeof best?.best_xi_ovr === 'number' && Number.isFinite(best.best_xi_ovr) ? best.best_xi_ovr : null
    }
    if (t.format === 'league_knockout') {
      const pending = await soft(() => fox.leagueInvitations(wallet))
      out.invitation = pending === null ? null : (pending.find(i => i.tournament_id === a.tournament_id) ?? 'not invited')
    }
    const worthReading = t.max_teams > 2 && t.status === 'open' && new Date(t.deadline) > now && tournament!.participants.length < t.max_teams && !tournament!.participants.some(p => p.user_id === snap.profile?.id)
    if (worthReading && t.format !== 'league_knockout') {
      const seated = tournament!.participants.filter(p => p.user_id !== snap.profile?.id)
      out.field = await Promise.all(
        seated.map(async p => {
          const known = snap.leaderboardNeighbours.find(u => u.id === p.user_id)
          const elo = known?.elo_rating ?? (p.wallet_address ? ((await soft(() => fox.user(p.wallet_address!)))?.elo_rating ?? null) : null)
          const strength = typeof known?.strength === 'number' ? known.strength : p.wallet_address ? await soft(() => rivalStrength(fox, p.wallet_address!)) : null
          return { userId: p.user_id, strength, elo }
        }),
      )
    }
  }
  return out
}
