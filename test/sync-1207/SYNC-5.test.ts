// SYNC-5: FoxLeague's manual of 7 Dec 2026 (main 983e96d0d). The deploy of 7 Dec said the agents' copy (681bf9cfb,
// 23 Nov) was behind and that one new page, legal/account-deletion.md, was in neither list, which stops the sync.
//   SYNC5-1     the agents' manual, its page record and the route record are FoxLeague's main of 7 Dec; the new page
//               is left out on purpose (how a player deletes their own account: nothing a plan decides, the agent
//               never deletes an account) and every page of the manual is decided.
//   CHAMP-SIZE  Champions FoxLeague changed in substance (FoxLeague #868 and #869, owner 2026-12-02): an edition offers
//               36 seats; not full at the deadline it is played with 24, 28 or 32 teams, the teams that joined last do
//               not play and get their entry fee back on chain, below 24 it is cancelled. Invitations stay open until
//               the deadline in four waves and the first to accept take the seats. What the plan reads (the invitations
//               line of the snapshot) and what the owner reads (the accept reason, the site) said "36 teams" and "the
//               top 24 of its 36 teams"; they now say 36 seats and the smaller sizes. The rules did not change: plain
//               code takes every invitation (LK-ALL) and a refunded seat keeps counting as spend until the edition
//               completes, when the contract holds nothing for the agent and it never sat (refunds.ts): the cautious
//               side.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { LEFT_OUT, undecidedPages } from '../../src/strategist/manual.ts'
import { ACCEPT_REASON } from '../../src/executor/invitations.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot } from '../fixtures.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => readFileSync(join(REPO, f), 'utf8').replace(/\s+/g, ' ')

test('SYNC5-1 the agents\' manual keeps FoxLeague\'s wording of 7 Dec; the deletion page is left out (the commit it is synced to is pinned by the newest sync test, SYNC-6)', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  // Champions FoxLeague as FoxLeague words it now.
  assert.match(manual, /### Not full at the deadline/)
  assert.match(manual, /\*\*24 to 35 teams\*\*: it is played with the largest of 24, 28 and 32 that is not more than the teams seated/)
  assert.match(manual, /\*\*the first teams to accept take the seats\*\*/)
  assert.doesNotMatch(manual, /An edition needs all 36 seats/)
  // The players page's new number and the cooldown of a card listed on another marketplace.
  assert.match(manual, /### Available now/)
  // The new page: left out with its reason, so nothing is undecided.
  assert.match(LEFT_OUT['legal/account-deletion.md'] ?? '', /never deletes an account/)
  assert.deepEqual(undecidedPages(['legal/account-deletion.md', 'legal/account-bans.md', 'mechanics/champions-foxleague.mdx']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string> }
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  assert.equal(record.pages['legal/account-deletion'], undefined, 'the deletion page stays out')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(Object.keys(shapes.routes).length, 58, 'with the two code routes of FoxLeague #931 (SIGNIN-1 and CHAMP-LEAVE-SIG), with the two stadium routes (STAD-23)')
})

test('CHAMP-SIZE the plan and the owner read that an edition offers 36 seats and may be played with 24, 28 or 32 teams', () => {
  const s = snapshot()
  s.auth!.invitations = [{ tournament_id: 3001, title: 'Champions FoxLeague', tier: 'silver', entry_fee_foxsy: 2000, expires_at: null, seats_lock_at: null, can_accept: true }] as never
  const text = renderDigest(s)
  assert.match(text, /League \+ Knockout invitations \(36 seats; not full at the deadline it is played with 24, 28 or 32 teams and the last to join are refunded on chain, below 24 it is cancelled:/)
  assert.doesNotMatch(text, /\(36 teams:/)
  // The tiered prize: places 25 to 36 exist only at 36 teams; 25 and below at every size.
  s.auth!.invitations = [{ tournament_id: 3001, title: 'Champions FoxLeague', tier: 'silver', entry_fee_foxsy: 2000, expires_at: null, seats_lock_at: null, can_accept: true, prize_atomic: (168_000n * 10n ** 18n).toString(), prize_tiered: true }] as never
  const prize = renderDigest(s)
  assert.match(prize, /3000 to each play-off loser \(1\); places 25 and below get none/)
  assert.doesNotMatch(prize, /places 25 to 36/)
  assert.match(ACCEPT_REASON, /its prize goes to the top 24, at every size it is played with/)
  assert.doesNotMatch(ACCEPT_REASON, /of 36/)
  for (const page of ['site/src/content/docs/play/how-it-plays.md', 'site/src/content/docs/play/strategy-levels.md']) {
    const text = read(page)
    assert.doesNotMatch(text, /top 24 of its 36 teams/, `${page} no longer says every edition has 36 teams`)
    assert.match(text, /top 24 at every size it is played with \(36 seats; 24, 28 or 32 teams when it is not full at the deadline\)/, `${page} says the sizes`)
  }
})
