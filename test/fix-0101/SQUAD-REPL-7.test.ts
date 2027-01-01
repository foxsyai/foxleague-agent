// SQUAD-REPL-7 (found with SQUAD-REPL-6): when the wallet's cards could not be read the snapshot carries none of them, and
// the check of the agent's own open tournaments took that for a squad that cannot play: NO LONGER FITS, so the plan was
// told to leave a tournament it fits. Unknown is not zero (AGENTS.md rule 4): it could not check.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderDigest } from '../../src/snapshot/digest.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { tournament } from '../fixtures.ts'
import { AFTER, squad } from './squad.ts'

const H = 3600_000
const START = AFTER.getTime() + 10 * 24 * H
const iso = (ms: number) => new Date(ms).toISOString()

/** The agent's own tournament T7001, 10 days ahead, with the wallet's cards as the snapshot has them. */
function own(format: string, unread: boolean): string {
  const s: AgentSnapshot = squad([])
  s.auth!.myTournaments = { active: [{ ...(tournament(7001, { format, max_teams: 8, min_teams: 4, round_interval_minutes: 60, home_and_away: false, has_third_place_match: false, creator_user_id: s.profile!.id, starts_at: iso(START), deadline: iso(START - H), participant_count: 2 }) as { tournament: object }).tournament }], completed: [] } as never
  s.ownCreations = [7001]
  if (unread) {
    s.players = []
    s.warnings.push('players: HTTP 503')
  }
  return renderDigest(s).split('\n').find(l => l.startsWith('Your own T7001')) ?? ''
}

test('SQUAD-REPL-7 a roster that could not be read is unknown: the plan is not told to leave its own tournament', () => {
  for (const format of ['round_robin', 'single_elimination']) {
    assert.match(own(format, true), /could not check whether it still fits \(your roster could not be read\)/, format)
    assert.match(own(format, false), /: still fits your squad and schedule/, `${format}, control`)
  }
})
