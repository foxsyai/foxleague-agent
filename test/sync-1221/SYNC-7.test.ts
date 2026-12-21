// SYNC-7: FoxLeague's manual of 21 Dec 2026 (main 21b8219ca). The agents' copy was FoxLeague's of 17 Dec (76204238d);
// 15 pages of FoxLeague's manual changed, one of them new (mechanics/divisions.mdx).
//   SYNC7-1  the agents' manual, its page record and the route record are FoxLeague's main of 21 Dec; every page is
//            decided; the settings record carries FoxLeague's new keys `card_bans.ban_min_hours` and
//            `card_bans.ban_min_hours_live_from`.
//   SYNC7-2  the Divisions page (FoxLeague's daily league: sign-up from Mon 11 Jan 2027, round 1 Mon 25 Jan) is left out
//            on purpose, as the World Cup preview is: not live, and the agents do not enter the Divisions yet (owner,
//            2026-12-17: they will once that is built on FoxLeague's final rules). The copy carries no sign-up, payment
//            or seat of a season, so nothing in it leads a plan to an entry the executor refuses; the join and create
//            rules refuse the format (a guard: passes before the sync too).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { LEFT_OUT, undecidedPages } from '../../src/strategist/manual.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { parseAction } from '../../src/executor/actions.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { TEST_SETTINGS, snapshot, tournament } from '../fixtures.ts'

const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(), ...more })
const why = (a: unknown, more: Partial<RulesContext> = {}, s = snapshot()): string => {
  const v = checkAction(a as never, s, ctx(more))
  return v.ok ? '' : (v as { refusal: string }).refusal
}

// ---- SYNC7-1 ----

test('SYNC7-1 the agents\' manual and the route record are FoxLeague\'s main of 21 Dec (21b8219ca); every page is decided', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.match(manual.split('\n', 3).join('\n'), / main at 21b8219ca 2026-12-21\./)
  // The yellow card ban as FoxLeague words it now: at least 48 hours from the kickoff, from Fri 25 Dec 14:00 UTC.
  assert.match(manual, /\*\*At least 48 hours, from Friday 25 December 2026, 14:00 UTC\.\*\*/)
  assert.match(manual, /The card plays again only once both are behind it: one such match has served the ban \(as above\) plus those 48 hours have passed\./)
  assert.match(manual, /\*\*The ban waits for its match, however long that takes\.\*\*/)
  assert.match(manual, /\*\*Suspended until \.\.\.: cannot be fused before then\*\* for a card whose ban is served while its 48 hours are not over/)
  assert.match(manual, /Fusing clears neither: the Fusion tab refuses an injured or suspended card, a card inside the 48 hours of its ban included/)
  // The chain read budgets of the economy map (FoxLeague's audit of 19 Dec).
  assert.match(manual, /\| \*\*Blockchain checks\*\* \| 30 per wallet and 60 per connection per minute; one transaction check per wallet at a time \|/)
  assert.deepEqual(undecidedPages(['mechanics/divisions.mdx', 'mechanics/fusion.mdx', 'getting-started/wallet.mdx', 'reference/faq.md']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(record.synced, '21b8219ca 2026-12-21')
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  for (const key of ['card_bans.ban_min_hours', 'card_bans.ban_min_hours_live_from']) {
    assert.ok(record.config.includes(key), `the settings record knows FoxLeague's new key ${key}, so the hourly check does not name it as new`)
  }
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(shapes.synced, '21b8219ca 2026-12-21')
})

// ---- SYNC7-2 ----

test('SYNC7-2 the Divisions page is left out on purpose and the copy names no way into a season; the rules refuse the format', () => {
  assert.match(LEFT_OUT['mechanics/divisions.mdx'] ?? '', /not live/)
  assert.match(LEFT_OUT['mechanics/divisions.mdx'] ?? '', /do not enter the Divisions yet/)
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { pages: Record<string, string> }
  assert.equal(record.pages['mechanics/divisions'], undefined, 'the Divisions page stays out of the page record')
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  assert.doesNotMatch(manual, /\(docs\.foxleague\.ai\/mechanics\/divisions\/\)/, 'no Divisions page in the copy')
  // What a plan could read as a way in: the sign-up, the entry paid up front, the four steps before a season, the offers.
  assert.doesNotMatch(manual, /Sign-up opens|Sign-up from|registers and pays its entry up front|## Before every season|### Linked teams|Offers, day 3/)
  // A Divisions group is no format the agent joins or creates (unsupportedFormat): refused before anything is paid.
  const group = tournament(7001, { format: 'divisions', tier: 'gold', entry_fee_foxsy: 4864, max_teams: 20, min_teams: 6 }) as TournamentDetail
  assert.match(why({ type: 'join_tournament', tournament_id: 7001 }, { tournament: group }), /format divisions is not supported yet: not joining blind/)
  // A create names one of the four formats the agent knows, or the action is no action at all.
  const create = { type: 'create_tournament', title: 'Winter Cup', tier: 'silver', entry_fee_foxsy: 1000, format: 'divisions', min_teams: 6, max_teams: 20, starts_in_hours: 72, registration_closes_minutes_before: 60, round_interval_minutes: 60 }
  assert.throws(() => parseAction(create), /format/)
  assert.doesNotThrow(() => parseAction({ ...create, format: 'round_robin' }))
})
