// The free moves' calls to FoxLeague and how their answers are read, shared by the self-hosted executor and the hosted
// runner (src/hosted/runner.ts). Nothing here signs or pays: these are the moves of a session or an agent token.
// Moved from executor.ts unchanged, so the executor behaves exactly as before.
//
// The rule they share: only FoxLeague's own refusal says a move was not made. A timeout, a 502 or an answer that is not
// its envelope may come after the move, so the team or the active match read back decides; a read-back that fails
// leaves the move unknown, which is never taken for "not made".

import { ApiRefusal, type FoxLeague } from '../foxleague/api.ts'
import type { AgentWallet } from '../wallet/wallet.ts'

/**
 * FoxLeague runs at most 3 match simulations at once for the whole game (`match.sim_max_concurrent`): a start that finds
 * every slot busy waits up to 30 s there, then is refused with this text (its API description, POST /api/matches/play).
 * The start is pressed again after BUSY_PAUSE_MS, at most BUSY_RETRIES times (BUSY-1): a minute lets a running
 * simulation end. Nothing is paid again: a ticket bought before the first press stays for the next one.
 */
export const BUSY_RETRIES = 2
export const BUSY_PAUSE_MS = 60_000
export const serversBusy = (err: unknown): boolean => err instanceof ApiRefusal && /^Servers are busy\b/.test(err.message)
export const ordinal = (n: number): string => `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

/** FoxLeague's match servers stayed busy or a stop came while the start waited for them: no match started (BUSY-2). */
export class ServersBusy extends Error {
  readonly busy = true
}

/** FoxLeague's own refusal: nothing was done. Any other failure may come after the move. */
export function refusedByFoxLeague(err: unknown): boolean {
  return err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)
}

type Moves = Pick<FoxLeague, 'setLineup' | 'team' | 'activeMatch'>

/**
 * Saves a formation with its eleven and bench in one call (FoxLeague rc.78). Only FoxLeague's own refusal says nothing
 * was saved; after any other failure the team read back decides, and a team that cannot be read back is no save. The
 * bench counts too, as a test may change only the bench: every card named must be on it (FoxLeague completes a bench
 * of fewer than 7 itself) (audit of PR #51, R52A-M1).
 */
export async function saveEleven(fox: Moves, wallet: AgentWallet, formation: string, lineup: number[], substitutes: number[]): Promise<void> {
  try {
    await fox.setLineup(wallet, lineup, substitutes, formation)
  } catch (err) {
    if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) throw err
    const team = await fox.team(wallet.address, wallet).then(t => (t && !t.hidden ? t : null), () => null)
    if (!team || team.formation !== formation || team.lineup.join(',') !== lineup.join(',')) throw err
    if (!Array.isArray(team.substitutes) || substitutes.some(n => !team.substitutes.includes(n))) throw err
  }
}

/**
 * Puts the team's own formation, eleven and bench back after a casual test: tried twice, then read back. Null when it
 * is back; otherwise what the next plan must do (the test formation would play every match until then).
 */
export async function putBack(fox: Moves, wallet: AgentWallet, back: { formation: string; lineup: number[]; substitutes: number[] }, test: string): Promise<string | null> {
  let why = ''
  for (let i = 0; i < 2; i++) {
    try {
      await saveEleven(fox, wallet, back.formation, back.lineup, back.substitutes)
      return null
    } catch (err) {
      why = err instanceof Error ? err.message : String(err)
    }
  }
  return `the test formation ${test} may still be saved: ${back.formation} could not be put back (${why}); put back ${back.formation} with set_formation, lineup ${back.lineup.join(',')} | bench ${back.substitutes.join(',')}`
}

/**
 * A formation with its eleven, written together or not at all (FoxLeague rc.78). Throws FoxLeague's own refusal, and
 * the first error when the team read back shows nothing saved. `readBack`: the call failed but the team read back shows
 * the save (why it failed). `unknown`: the call failed and the team could not be read back (nothing is changed blind).
 */
export async function saveFormation(fox: Moves, wallet: AgentWallet, formation: string, lineup: number[], substitutes: number[]): Promise<{ saved: true; readBack?: string } | { saved: false; unknown: string }> {
  try {
    await fox.setLineup(wallet, lineup, substitutes, formation)
  } catch (err) {
    // Only FoxLeague's own refusal says nothing was saved. A timeout, a 502 or an answer that is not its envelope
    // may come after the save: the team read back says.
    if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) throw err
    const why = err instanceof Error ? err.message : String(err)
    const team = await fox.team(wallet.address, wallet).then(t => (t && !t.hidden ? t : null), () => null)
    if (!team) return { saved: false, unknown: why }
    if (team.formation !== formation || team.lineup.join(',') !== lineup.join(',')) throw err
    return { saved: true, readBack: why }
  }
  return { saved: true }
}

/**
 * After a start that failed with `err` (pressed at `pressed`, in ms): the match that started anyway, read back, or a
 * throw. Only FoxLeague's own refusal says no match started; an answer lost on the way (a timeout after its wait for a
 * match slot, a 502) may come after the start, so the active match read back says (audit C2). A read-back that fails
 * too leaves the start unknown (`startUnknown` on the error), which counts as a start (audit 2026-11-04, MONEY-2).
 */
export async function startReadBack(fox: Moves, wallet: AgentWallet, err: unknown, pressed: number): Promise<{ matchId: number; readBack: string }> {
  if (err instanceof ApiRefusal && !/^unexpected answer/.test(err.message)) throw err
  const active = await fox.activeMatch(wallet).catch(() => {
    throw Object.assign(err instanceof Error ? err : new Error(String(err)), { startUnknown: true })
  })
  if (typeof active?.match_id !== 'number') throw err
  // The previous match still airs is no start (FoxLeague's #638: the active match read returns it, 'finished',
  // for its whole broadcast; a start is refused until then). Ours was created after the press (a minute for the
  // two clocks), or without a readable time is still being played (R85-2).
  const created = Date.parse(active.created_at)
  if (Number.isFinite(created) ? created < pressed - 60_000 : active.status !== 'pending' && active.status !== 'simulating') throw err
  return { matchId: active.match_id, readBack: ` (the answer was lost: ${err instanceof Error ? err.message : String(err)}; the active match read back shows it)` }
}
