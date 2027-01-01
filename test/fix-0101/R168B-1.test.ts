// R168B-1 (agent re-review of PR #168): the hours of a yellow card ban come from FoxLeague's /api/config and any whole
// number above 0 was taken as read. With about 2.4 billion hours the end of a ban is past the last date JavaScript can
// write, so the line on the cards close to a ban (BAN-1, src/snapshot/ban-risk.ts) threw "Invalid time value" while the
// digest was made and every plan of that agent failed before the model was asked. Hours of more than a year are now
// unread, which both lines on bans say in words, and a time that is no date is never written as one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot } from '../fixtures.ts'

const HALF_HOUR = 30 * 60_000
const BANS = { live: true, live_from: '2026-11-13T14:00:00Z', yellow_cards_per_ban: 3, ban_min_hours: 24, ban_min_hours_live_from: '2026-12-25T14:00:00Z', ban_min_hours_next: 24, ban_min_hours_next_live_from: '2026-12-29T18:00:00Z', injury_chance_bp_full_condition: 100, injury_chance_bp_condition_floor: 300, injury_days_out: [3, 9, 27] }
const T7802 = ['2026-12-31T18:45:00Z', '2026-12-31T19:45:00Z', '2026-12-31T23:20:00Z']
const ONE_RULE = { ban_min_hours_next: null, ban_min_hours_next_live_from: null }

/** The digest's two lines on bans before the 18:45 match of T7802, with a starter at 2 of 3 yellow cards. */
function lines(bans: object, kickoffs = T7802): { risk: string; rule: string } {
  const s = snapshot()
  s.takenAt = '2026-12-31T18:00:00Z'
  s.config!.card_bans = { ...BANS, ...bans } as never
  s.auth!.upcoming = { lead_minutes: 30, my_team_name: 'Agent', matches: kickoffs.map((k, i) => ({
    tournament_id: 7802, tournament_title: 'Cup', round_label: `Group A - Matchday ${i + 1}`, group_name: 'A', is_home: true, opponent_name: 'Rival', scheduled_at: k,
    strategy_locks_at: new Date(Date.parse(k) - HALF_HOUR).toISOString(), locked: false, phase: 'upcoming', home_score: null, away_score: null, tournament_match_id: `m${i}`,
  })) } as never
  s.auth!.myTournaments = { active: [{ id: 7802, title: 'Cup', format: 'groups_knockout', tier: 'bronze', max_teams: 8, min_teams: 6, entry_fee_foxsy: 100, status: 'active', deadline: '2026-12-31T17:00:00Z', starts_at: '2026-12-31T17:45:00Z' }], completed: [] } as never
  s.players[1]!.banYellows = 2
  const all = renderDigest(s).split('\n')
  return { risk: all.find(l => l.startsWith('One yellow card from a ban')) ?? 'no line', rule: all.find(l => l.startsWith('Cards and injuries:')) ?? 'no line' }
}

for (const hours of [2.4e9, Number.MAX_SAFE_INTEGER, 24 * 366 + 1]) {
  for (const [which, bans] of [['the rule in force', { ban_min_hours: hours, ban_min_hours_next: hours }], ['the first rule alone', { ban_min_hours: hours, ...ONE_RULE }]] as const) {
    test(`R168B-1: ${hours} hours of a ban (${which}) are unread, never a digest that fails`, () => {
      const { risk, rule } = lines(bans)
      assert.match(risk, /such a card misses at least your next tournament match \(T7802 at 2026-12-31T19:45\); until when it is out could not be read$/)
      assert.match(rule, /; how long a ban lasts at least could not be read;/)
    })
  }
}

test('R168B-1: hours up to a year are read as before', () => {
  const { risk, rule } = lines({ ban_min_hours: 24 * 366, ...ONE_RULE })
  assert.match(risk, /such a card is out until 2028-01-01T18:45: it misses 2 of your known tournament matches/)
  assert.match(rule, /also lasts at least 8784 hours from that kickoff/)
})

test('R168B-1: a kickoff at the end of all dates does not fail the digest either', () => {
  const { risk } = lines({}, ['+275760-09-12T23:30:00.000Z'])
  assert.match(risk, /such a card is out until a time that could not be read: it misses none of your known tournament matches/)
})
