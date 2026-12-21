// R135A-3 (low; the agent review of PR #135): the dry-run line of a Champions FoxLeague leave named one POST. Since
// CHAMP-LEAVE-SIG the live leave of a `league_knockout` seat also asks POST /api/auth/action-challenge and signs
// FoxLeague's text for that leave with the wallet. The dry run is the owner's preview of what the wallet signs, and
// here it left the signature out.
//
// Now the dry run of a Champions leave names the code asked, the wallet's signature of FoxLeague's text for this leave
// and the leave sent with both. A plain tournament's leave keeps its line.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const lk = () => tournament(3001, { format: 'league_knockout', max_teams: 36, min_teams: 24, entry_fee_foxsy: 2000, deadline: new Date(Date.now() + 48 * H).toISOString() }, [{ user_id: 100 }]) as TournamentDetail
const plain = () => tournament(300, {}, [{ user_id: 100 }]) as TournamentDetail

async function dryLeave(detail: TournamentDetail) {
  const m = setup({ fox: { tournament: async () => detail, leaveTournament: async () => assert.fail('a dry run asks FoxLeague for nothing') } })
  // dryWallet fails the test on any signature.
  const [r] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: detail.tournament.id }, reason: 'owner (web UI, admin)', byOwner: true }])
  assert.equal(r!.status, 'dry_run', r!.summary)
  return r!.summary
}

test('R135A-3 the dry run of a Champions leave names the code asked, the wallet\'s signature and the leave sent with both', async () => {
  const summary = await dryLeave(lk())
  assert.ok(summary.includes('then POST /api/auth/action-challenge {action: champions-leave, target: 3001}'), summary)
  assert.ok(summary.includes('the wallet\'s signature of FoxLeague\'s text for this leave'), summary)
  assert.ok(summary.includes('POST /api/tournaments/3001/leave {code, signature}'), summary)
  assert.ok(!summary.includes('/cancel'), 'a Champions seat is no 1v1 of ours')
})

test('R135A-3 the dry run of a plain leave keeps its line: no code, no signature', async () => {
  const summary = await dryLeave(plain())
  assert.ok(summary.includes('then POST /api/tournaments/300/leave (and /cancel for your own unaccepted 1v1)'), summary)
  assert.doesNotMatch(summary, /action-challenge|signature/)
})
