// KEEPER-1: since FoxLeague's version of 30 Dec 2026 (#980 and #993, no switch) a goalkeeper plays in the field as the
// last resort: once no shirt finds a card by the lines, the shirt of a tired or transfer-locked outfield starter takes
// the best card left (`tournament_simulator.rs` settle_squad, `last_resort`; the same decision is the gate of a 1v1's
// join and create, squad_match_fitness). So 11 available cards are always enough. The agent never put a keeper in an
// outfield shirt and refused such a 1v1 (elevenAtLock).
//   KEEPER-1  the count, the order FoxLeague takes the keepers in and the strength of an eleven with a keeper in the
//             field (never above the saved eleven's); the words of the refusal and of the prompt.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAction, elevenAtLock, elevenFor1v1, type RulesContext } from '../../src/executor/rules.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import type { AgentSnapshot, PlayerView } from '../../src/snapshot/snapshot.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { OTHER, TEST_SETTINGS, card, snapshot, tournament } from '../fixtures.ts'

const KEYS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
/** Seven equal stats, synced and live; `more` is added to the first one. */
const flat = (v: number, more = 0): Partial<PlayerView> => {
  const stats = Object.fromEntries(KEYS.map((k, i) => [k, i ? v : v + more]))
  return { synced: { ...stats }, live: { ...stats }, syncedTotal: v * 7 + more }
}
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: TEST_SETTINGS, opponent: { userId: 900, elo: 900, strength: 400 }, oneVOneWithOpponentThisWeek: 0, now: new Date(), ...more })
const oneVOne = () => tournament(77, { max_teams: 2, min_teams: 2, format: 'knockout', creator_user_id: 900 }, [{ user_id: 900, wallet_address: OTHER }]) as TournamentDetail
const join = (s: AgentSnapshot, more: Partial<RulesContext> = {}) => checkAction({ type: 'join_tournament', tournament_id: 77 }, s, ctx({ tournament: oneVOne(), ...more }))
const challenge = (s: AgentSnapshot, more: Partial<RulesContext> = {}) => checkAction({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: 900, deadline_minutes: 60 }, s, ctx(more))
const with_ = (s: AgentSnapshot, nonces: number[], more: Partial<PlayerView>) => {
  for (const p of s.players) if (nonces.includes(p.nonce)) Object.assign(p, more)
  return s
}
const TIRED = { condition: 20 }
/** The fixture's squad: 1 the keeper, 2 to 5 DEF, 6 to 9 MID, 10 and 11 FWD; the bench 12 GK, 13 and 14 DEF, 15 and 16 MID, 17 and 18 FWD. */
const lock = (s: AgentSnapshot) => elevenAtLock(s, new Date())

test('KEEPER-1 with every fit field player on the pitch the bench keeper takes the last shirt: the 1v1 is joined and created', () => {
  // Seven outfield starters tired, six fit outfield cards on the bench, the bench keeper fit.
  const s = with_(snapshot(), [2, 3, 4, 5, 6, 7, 8], TIRED)
  assert.equal(lock(s).fit, 11)
  assert.ok(lock(s).eleven.includes(12), 'the bench keeper plays in the field')
  assert.equal(join(s).ok, true, String(join(s).refusal))
  assert.equal(challenge(s).ok, true, String(challenge(s).refusal))
  // The control: ten fit cards forfeit, whatever they are.
  const ten = with_(snapshot(), [2, 3, 4, 5, 6, 7, 8, 12], TIRED)
  assert.equal(lock(ten).fit, 10)
  assert.match(String(join(ten).refusal), /only 10 match-fit players for the eleven shirts \(condition >= 30, .*a keeper in the field or a field player in goal only as the last resort\)/)
  assert.doesNotMatch(String(join(ten).refusal), /never by a keeper/)
})

test('KEEPER-1 a keeper goes in the field only when no field player is left, after every shirt had its turn', () => {
  // FoxLeague's own test (a_keeper_plays_in_the_field_only_when_no_outfielder_is_left): a defender and a midfielder
  // tired, of the bench only the keeper and one midfielder fit.
  const s = with_(snapshot(), [2, 6, 13, 14, 16, 17, 18], TIRED)
  assert.deepEqual([lock(s).eleven[1], lock(s).eleven[5], lock(s).fit], [15, 12, 11])
  // One more field player in the wallet, weaker and of another line: the keeper stays on the bench.
  s.players.push(card(101, 'FWD', 'reserve', flat(10)))
  assert.deepEqual([lock(s).eleven[1], lock(s).eleven[5], lock(s).fit], [15, 101, 11])
  // A goal with no keeper takes its field player first, as before; the keeper's own shirt never waits.
  const goal = with_(snapshot([card(30, 'GK', 'reserve')]), [1, 2, 3, 4, 5, 6, 7, 8], TIRED)
  assert.deepEqual([lock(goal).eleven[0], lock(goal).fit], [12, 11])
  assert.ok(lock(goal).eleven.slice(1).includes(30), 'the second keeper plays in the field')
})

test('KEEPER-1 of several keepers the best whole OVR goes first; on a tie the bench, then the lower card number', () => {
  const taken = (extra: PlayerView[], unfit: number[] = []) => lock(with_(snapshot(extra), [2, 3, 4, 5, 6, 7, 8, ...unfit], TIRED)).eleven[7]
  assert.equal(taken([card(30, 'GK', 'reserve', flat(21))]), 30, 'a better keeper of the wallet')
  assert.equal(taken([card(30, 'GK', 'reserve', flat(20, 6))]), 12, 'the same whole OVR: the bench')
  assert.equal(taken([card(31, 'GK', 'reserve'), card(30, 'GK', 'reserve', flat(20, 0))], [12]), 30, 'the lower card number, whatever the order of the roster')
  // A goal without a keeper breaks its tie the same way.
  const goal = lock(with_(snapshot([card(31, 'FWD', 'reserve', flat(25)), card(30, 'DEF', 'reserve', flat(25))]), [1, 12], TIRED))
  assert.equal(goal.eleven[0], 30)
})

test('KEEPER-1 an injured starter\'s shirt comes after the tired ones and takes any card at once, as at FoxLeague\'s lock', () => {
  const until = new Date(Date.now() + 3 * 86_400_000).toISOString()
  const s = with_(with_(snapshot(), [2], { injuredUntil: until }), [6, 13, 14, 16, 17, 18], TIRED)
  assert.deepEqual([lock(s).eleven[1], lock(s).eleven[5], lock(s).fit], [12, 15, 11], 'the tired midfielder claims the midfielder first')
  const two = with_(with_(snapshot([card(30, 'GK', 'reserve', flat(25))]), [6], { injuredUntil: until }), [2, 13, 14, 15, 16, 17, 18], TIRED)
  assert.deepEqual([lock(two).eleven[1], lock(two).eleven[5], lock(two).fit], [12, 30, 11], 'the injured one takes the best keeper before the last resort of the tired one')
})

test('KEEPER-1 the strength of an eleven with a keeper in the field is lower, never higher than the saved one\'s', () => {
  const now = new Date()
  // Seven strong starters tired, a weak bench: as saved 4 x 420 + 7 x 420 x 0.64, as it would play 4 x 420 + 7 x 70.
  const s = snapshot()
  for (const p of s.players) Object.assign(p, flat(p.nonce >= 12 ? 10 : 60), { condition: p.nonce >= 2 && p.nonce <= 8 ? 28 : 100 })
  assert.equal(elevenFor1v1(s, now).strength, 2170)
  assert.match(String(join(s, { opponent: { userId: 900, elo: 1200, strength: 3000 } }).refusal), /lineup strength 3000 vs ours 2170 .*7 starters who are not match-fit would give the shirt to a weaker card/)
  // A strong keeper in the shirt of a weak tired starter makes no 1v1 easier than the saved eleven does.
  const strong = with_(snapshot(), [2, 3, 4, 5, 6, 7, 8], TIRED)
  const saved = 4 * 140 + 7 * 140 * 0.6
  Object.assign(strong.players.find(p => p.nonce === 12)!, flat(90))
  assert.ok(lock(strong).eleven.includes(12))
  assert.ok(Math.abs(elevenFor1v1(strong, now).strength - saved) < 1e-6, String(elevenFor1v1(strong, now).strength))
})

test('KEEPER-1 the prompt says it: a keeper in the field and a field player in goal only when none else is left', () => {
  const prompt = SYSTEM_PROMPT.replace(/\s+/g, ' ')
  assert.doesNotMatch(prompt, /never by a keeper|a keeper only by a fit keeper/)
  assert.match(prompt, /only when none is left does a field player go in goal or a keeper play in the field/)
})
