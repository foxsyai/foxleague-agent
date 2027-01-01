// The squad of the tests of FoxLeague's `squad_replacement` (SQUAD-REPL-2 to SQUAD-REPL-6): the fixture's 18 (1 GK, 2 to 5
// DEF, 6 to 9 MID, 10 and 11 FWD; the bench 12 GK, 13 and 14 DEF, 15 and 16 MID, 17 and 18 FWD), spare cards outside
// it from 101 up and the switch as FoxLeague serves it.
import { TEST_SETTINGS, card, snapshot, tournament } from '../fixtures.ts'
import type { Action } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import type { AgentSnapshot, PlayerView } from '../../src/snapshot/snapshot.ts'

export const FROM = '2027-01-01T14:00:00Z'
export const AFTER = new Date('2027-01-01T18:00:00Z')
export const LIVE = { live: true, live_from: FROM }

const KEYS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
/** Seven equal stats, synced and live. */
export const flat = (v: number): Partial<PlayerView> => {
  const stats = Object.fromEntries(KEYS.map(k => [k, v]))
  return { synced: { ...stats }, live: { ...stats }, syncedTotal: v * 7 }
}
/** `n` spare midfielders as strong as the 18. */
export const spares = (n: number, more: Partial<PlayerView> = {}): PlayerView[] => Array.from({ length: n }, (_, i) => card(101 + i, 'MID', 'reserve', more))

/** A FoxLeague that serves no such setting. */
export const NONE = Symbol('no squad_replacement')
/** The 18 and `extra` spares; `switched` is the setting as served, NONE for none. */
export function squad(extra: PlayerView[], switched: unknown = LIVE): AgentSnapshot {
  const s = snapshot(extra)
  s.takenAt = AFTER.toISOString()
  if (switched !== NONE) (s.config as unknown as Record<string, unknown>).squad_replacement = switched
  return s
}
export const change = (s: AgentSnapshot, nonces: number[], more: Partial<PlayerView>): AgentSnapshot => {
  for (const p of s.players) if (nonces.includes(p.nonce)) Object.assign(p, more)
  return s
}
/** The card is gone from the roster: sold, sent, fused or in an auction (FoxLeague leaves that one out, INT-1). */
export const gone = (s: AgentSnapshot, ...nonces: number[]): AgentSnapshot => {
  s.players = s.players.filter(p => !nonces.includes(p.nonce))
  return s
}
/** Our own targeted 1v1 T950 against user 900 waits for its opponent. */
export const waiting = (s: AgentSnapshot, more: object = {}): AgentSnapshot => {
  s.auth!.myTournaments = { active: [{ ...(tournament(950, { max_teams: 2, min_teams: 2, creator_user_id: s.profile!.id, target_user_id: 900, targeted: true, participant_count: 1, ...more }) as { tournament: object }).tournament }], completed: [] } as never
  return s
}

/** Everything else a listing, a fusion and a 1v1 need, so only the squad decides. */
export const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({
  settings: TEST_SETTINGS, now: AFTER, canList: { can_list: true } as never, floorPrice: 700, canFuse: { can_fuse: true } as never, fusionPool: 5,
  opponent: { userId: 900, elo: 900, strength: 400 }, oneVOneWithOpponentThisWeek: 0, ...more,
})
export const said = (a: Action, s: AgentSnapshot, more: Partial<RulesContext> = {}): string => {
  const v = checkAction(a, s, ctx(more))
  return v.ok ? 'ok' : String(v.refusal)
}
export const list = (nonce: number): Action => ({ type: 'list_card', nonce, reserve_foxsy: 5000 })
export const fuse = (...player_nonces: number[]): Action => ({ type: 'fuse', player_nonces, position_of: 0 }) as Action
