// SYNC-11: FoxLeague's manual of 27 Dec 2026 (main 134df8525), live on mainnet since that evening. Its rule for a player
// who cannot play changed (#957): the place goes to the best available card of the WHOLE wallet, not of the bench alone.
//   SYNC11-1   the agents' manual keeps FoxLeague's wording of that day; every page is decided (the commit it is synced to
//              is pinned by the newest sync test, SYNC-12).
//   WALLET-1   the 1v1 match-fit count asks the cards outside the 18 too, as FoxLeague's gate does since #957.
//   WALLET-2   guard: a card FoxLeague would not bring on (tired, injured, listed, in its transfer cooldown) is not
//              counted, nor one that could not be read; a keeper for an outfield shirt is, since FoxLeague's version of
//              30 Dec 2026 and only as the last resort (KEEPER-1 of SYNC-12).
//   WALLET-3   the strength a 1v1 is judged by is the eleven that would play: a tired starter counts as the card
//              FoxLeague puts in that shirt, never as more than itself.
//   WALLET-4   the order of the cards is FoxLeague's own (its shared vectors, out_cards_vectors.json).
//   WALLET-5   the plan is told the same rules: the whole wallet, medicine by the day, no booking of a stadium.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import * as rules from '../../src/executor/rules.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import type { PlayerView } from '../../src/snapshot/snapshot.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { OTHER, TEST_SETTINGS, card, snapshot, tournament } from '../fixtures.ts'

const KEYS = ['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina']
/** Seven equal stats, synced and live. */
const flat = (v: number): Partial<PlayerView> => {
  const stats = Object.fromEntries(KEYS.map(k => [k, v]))
  return { synced: { ...stats }, live: { ...stats }, syncedTotal: v * 7 }
}
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: TEST_SETTINGS, opponent: { userId: 900, elo: 900, strength: 400 }, oneVOneWithOpponentThisWeek: 0, now: new Date(), ...more })
const oneVOne = () => tournament(77, { max_teams: 2, min_teams: 2, format: 'knockout', creator_user_id: 900 }, [{ user_id: 900, wallet_address: OTHER }]) as TournamentDetail
const join = (s: ReturnType<typeof snapshot>, more: Partial<RulesContext> = {}) => checkAction({ type: 'join_tournament', tournament_id: 77 }, s, ctx({ tournament: oneVOne(), ...more }))
const challenge = (s: ReturnType<typeof snapshot>, more: Partial<RulesContext> = {}) => checkAction({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: 900, deadline_minutes: 60 }, s, ctx(more))
/**
 * Starters 2 to 8 (4 DEF, 3 MID) tired: one more than the six outfield cards of the bench. Its keeper is tired too, so
 * only `extra` can take the seventh shirt (a fit keeper takes it since FoxLeague's version of 30 Dec 2026, KEEPER-1).
 */
const sevenTired = (extra: PlayerView[]) => {
  const s = snapshot(extra)
  for (const p of s.players) if ((p.nonce >= 2 && p.nonce <= 8) || p.nonce === 12) p.condition = 20
  return s
}

test('SYNC11-1 the agents\' manual keeps FoxLeague\'s wording of 27 Dec; every page is decided (the commit it is synced to is pinned by the newest sync test, SYNC-12)', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual, /\*\*Your whole wallet counts\.\*\*/)
  assert.match(manual, /## Home stadiums/)
  assert.deepEqual(undecidedPages(['mechanics/tournaments.mdx', 'mechanics/tactics.md']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { pages: Record<string, string> }
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  assert.match(readFileSync(RECORD_FILE, 'utf8'), /"stadiums\.tournaments_live_from"/)
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { routes: Record<string, string | null> }
  assert.equal(Object.keys(shapes.routes).length, 58, 'no route the agent calls came or went, with the two stadium routes (STAD-23)')
})

test('WALLET-1 a fit card outside the 18 takes a tired starter\'s shirt: the 1v1 is joined and created', () => {
  const s = sevenTired([card(30, 'MID', 'reserve')])
  assert.equal(join(s).ok, true, String(join(s).refusal))
  assert.equal(challenge(s).ok, true, String(challenge(s).refusal))
})

test('WALLET-2 guard: a card FoxLeague would not bring on is not counted', () => {
  const until = new Date(Date.now() + 3 * 86_400_000).toISOString()
  const out: [string, PlayerView][] = [
    ['tired', card(30, 'MID', 'reserve', { condition: 29 })],
    ['injured', card(30, 'MID', 'reserve', { injuredUntil: until })],
    ['its injury unread', card(30, 'MID', 'reserve', { disciplineUnread: true })],
    ['listed for sale', card(30, 'MID', 'reserve', { listed: true })],
    ['its listing unread', card(30, 'MID', 'reserve', { listed: undefined as unknown as boolean })],
    ['its stats unread', card(30, 'MID', 'reserve', { syncedTotal: Number.NaN })],
    ['in its transfer cooldown', card(30, 'MID', 'reserve', { transferLockedUntil: until })],
  ]
  for (const [why, extra] of out) {
    const v = join(sevenTired([extra]))
    assert.equal(v.ok, false, why)
    assert.match(String(v.refusal), /only 10 match-fit players/, why)
  }
  // FoxLeague's rule of 30 Dec 2026 (it was "never" until then): a fit keeper takes the outfield shirt, but only when no
  // outfield card is left for it.
  const keeper = sevenTired([card(30, 'GK', 'reserve')])
  assert.equal(join(keeper).ok, true, String(join(keeper).refusal))
  assert.ok(rules.elevenAtLock(keeper, new Date()).eleven.includes(30))
  const cover = sevenTired([card(30, 'GK', 'reserve'), card(31, 'FWD', 'reserve')])
  assert.deepEqual([30, 31].map(n => rules.elevenAtLock(cover, new Date()).eleven.includes(n)), [false, true])
})

test('WALLET-3 a tired starter counts as the card that takes its shirt, never as more than itself', () => {
  // Six strong starters under the field minimum, six weak outfield cards on the bench: FoxLeague plays the weak ones.
  const s = snapshot()
  for (const p of s.players) Object.assign(p, flat(p.nonce >= 12 ? 10 : 60), { condition: p.nonce >= 2 && p.nonce <= 7 ? 28 : 100 })
  // As saved: 5 x 420 + 6 x 420 x 0.64 = 3712.8. As it would play: 5 x 420 + 6 x 70 = 2520.
  const rival = { userId: 900, elo: 1200, strength: 3500 }
  for (const v of [join(s, { opponent: rival }), challenge(s, { opponent: rival })]) {
    assert.equal(v.ok, false, 'the stake would be paid on six starters who do not play')
    assert.match(String(v.refusal), /lineup strength 3500 vs ours 2520/)
    assert.match(String(v.refusal), /6 starters who are not match-fit would give the shirt to a weaker card/)
  }
  // The open challenge is held to its range's top the same way.
  const open = checkAction({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: null, deadline_minutes: 60, ovr_min: 40, ovr_max: 45 }, s, ctx({ bestXiOvr: 45 }))
  assert.match(String(open.refusal), /your eleven today \(OVR 32\.7/)
  // The plan reads the number the rule uses.
  s.leaderboardNeighbours = [{ user_id: 900, strength: 3500 }] as never
  assert.match(renderDigest(s), /Your lineup strength today \(synced stats x condition\): 2520 \(6 starters who are not match-fit/)
  // A stronger card in the shirt makes no 1v1 easier than the saved eleven does.
  const strong = snapshot()
  for (const p of strong.players) Object.assign(p, flat(p.nonce >= 12 ? 60 : 20), { condition: p.nonce === 2 ? 20 : 100 })
  assert.match(String(join(strong, { opponent: { userId: 900, elo: 1200, strength: 3000 } }).refusal), /vs ours 1484/)
})

test('WALLET-4 the shirt goes to the card FoxLeague would pick: line, then its score, then the bench, then the lower number', () => {
  // The scores of FoxLeague's shared vectors (out_cards_vectors.json), one of each card and shirt line.
  const lines: PlayerView['position'][] = ['GK', 'DEF', 'MID', 'FWD']
  const scored: [PlayerView['position'], PlayerView['position'], number[], number][] = [
    ['GK', 'MID', [66, 4, 91, 44, 6, 83, 39], 59240],
    ['GK', 'FWD', [66, 6, 10, 63, 67, 66, 69], 63925],
    ['DEF', 'GK', [5, 82, 38, 44, 97, 10, 92], 61795],
    ['DEF', 'DEF', [94, 23, 33, 88, 55, 40, 66], 116665],
    ['DEF', 'MID', [3, 13, 83, 96, 64, 10, 81], 60110],
    ['MID', 'GK', [83, 54, 38, 96, 81, 33, 14], 75420],
    ['MID', 'MID', [68, 98, 74, 16, 74, 78, 17], 121805],
    ['FWD', 'DEF', [62, 83, 22, 56, 42, 71, 2], 58650],
    ['FWD', 'FWD', [92, 9, 89, 5, 93, 74, 20], 110335],
  ]
  for (const [position, shirt, stats, score] of scored) {
    const synced = Object.fromEntries(KEYS.map((k, i) => [k, stats[i]!]))
    assert.equal(rules.shirtScore({ position, synced }, lines.indexOf(shirt)), score, `${position} in a ${shirt} shirt`)
  }
  const tiredDefender = (extra: PlayerView[]) => {
    const s = snapshot(extra)
    s.players.find(p => p.nonce === 2)!.condition = 20
    return rules.elevenAtLock(s, new Date())
  }
  const slot2 = (extra: PlayerView[]) => tiredDefender(extra).eleven[1]
  assert.equal(slot2([]), 13, 'the first bench defender')
  assert.equal(slot2([card(30, 'DEF', 'reserve', flat(21))]), 30, 'a better defender of the wallet')
  assert.equal(slot2([card(5000, 'DEF', 'reserve')]), 13, 'a tie goes to the bench')
  assert.equal(slot2([card(30, 'MID', 'reserve', flat(30))]), 13, 'a stronger midfielder does not pass a defender')
  assert.equal(tiredDefender([]).fit, 11)
  // The goal: a fit keeper first; with none the best outfielder goes in, so the side is not forfeited for want of one.
  const goal = (extra: PlayerView[]) => {
    const s = snapshot(extra)
    for (const n of [1, 12]) s.players.find(p => p.nonce === n)!.condition = 20
    return rules.elevenAtLock(s, new Date())
  }
  assert.equal(goal([card(30, 'GK', 'reserve')]).eleven[0], 30)
  assert.deepEqual([goal([card(31, 'FWD', 'reserve', flat(25))]).eleven[0], goal([]).fit], [31, 11])
})

test('WALLET-5 the plan is told the same: the whole wallet, medicine by the day', () => {
  const prompt = SYSTEM_PROMPT.replace(/\s+/g, ' ')
  assert.doesNotMatch(prompt, /bench plays one short|by a fit bench card|11 available of your 18|11 fit of the 18|shortens an injury by whole days/)
  assert.match(prompt, /from your whole wallet/)
  assert.match(prompt, /a last part of a day counts as a whole day/)
})
