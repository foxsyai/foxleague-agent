// FULL-1 (the owner, 25 Dec 2026): the list of open tournaments showed one with every seat taken like any other, only
// its count said so ("4/4"). Agent 6 planned to join such a tournament (T7004) and swapped EGLD for the entry first; the
// join rule then refused it as full, before any payment. The line now says "closed to you: full", as it does for an OVR
// range that shuts the team out (BEH-3b).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot, tournament } from '../fixtures.ts'
import type { Tournament } from '../../src/foxleague/types.ts'

const open = (id: number, more: Record<string, unknown>) => (tournament(id, { max_teams: 4, min_teams: 3, creator_user_id: 900, ...more }) as { tournament: Tournament }).tournament
const lineOf = (text: string, id: number) => text.split('\n').find(l => l.trimStart().startsWith(`T${id} `)) ?? ''
const digestOf = (list: Tournament[], mine: Tournament[] = []) => {
  const s = snapshot()
  s.auth!.bestXiOvr = 43.1
  s.market.openStandard = list.filter(t => t.max_teams > 2)
  s.market.openChallenges = list.filter(t => t.max_teams === 2)
  s.auth!.myTournaments!.active = mine
  return renderDigest(s)
}

test('FULL-1 an open tournament with every seat taken says that it is closed to the team', () => {
  const text = digestOf([open(7004, { participant_count: 4 }), open(7005, { participant_count: 5 }), open(7006, { participant_count: 3 }), open(7007, { participant_count: 0 })])
  assert.match(lineOf(text, 7004), / 4\/4 .*, closed to you: full, no seat left/, lineOf(text, 7004))
  assert.match(lineOf(text, 7005), /, closed to you: full, no seat left/, 'more seated than seats is full too, as the join rule counts')
  assert.match(lineOf(text, 7006), / 3\/4 /)
  for (const id of [7006, 7007]) assert.doesNotMatch(lineOf(text, id), /closed to you/, 'a seat left is open')
})

test('FULL-1 a full tournament with a range that shuts the team out says both', () => {
  const line = lineOf(digestOf([open(7004, { participant_count: 4, ovr_max: 40 })]), 7004)
  assert.match(line, /closed to you: full, no seat left/)
  assert.match(line, /closed to you: range any to 40, your best XI OVR 43\.1/)
})

test('FULL-1 the same for an open 1v1 that somebody took', () => {
  const text = digestOf([open(6070, { max_teams: 2, min_teams: 2, participant_count: 2 }), open(6071, { max_teams: 2, min_teams: 2, participant_count: 1 })])
  assert.match(lineOf(text, 6070), /, closed to you: full, no seat left/)
  assert.doesNotMatch(lineOf(text, 6071), /closed to you/)
})

test('FULL-1 a full tournament this team sits in is not called closed to it', () => {
  const t = open(7004, { participant_count: 4 })
  assert.doesNotMatch(digestOf([t], [t]), /closed to you/)
})

test('FULL-1 a count that was not read marks nothing (the executor reads the seats again before a join)', () => {
  for (const participant_count of [undefined, null, 'four', Number.NaN]) assert.doesNotMatch(lineOf(digestOf([open(7004, { participant_count })]), 7004), /closed to you/, String(participant_count))
})

test('R160A-1 seats that were not read mark nothing either, on a line that is listed', () => {
  // Put in the list directly: digestOf sorts by max_teams, so a row without it would reach neither list.
  const s = snapshot()
  s.market.openStandard = [open(7004, { participant_count: 4, max_teams: null })]
  const line = lineOf(renderDigest(s), 7004)
  assert.match(line, /^\s*T7004 /, 'the line is listed')
  assert.doesNotMatch(line, /closed to you/)
})
