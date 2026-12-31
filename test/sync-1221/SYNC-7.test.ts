// SYNC-7: FoxLeague's manual of 21 Dec 2026 (main 21b8219ca). The agents' copy was FoxLeague's of 17 Dec (76204238d);
// 15 pages of FoxLeague's manual changed, one of them new (mechanics/divisions.mdx).
//   SYNC7-1  the agents' manual, its page record and the route record are FoxLeague's main of 21 Dec; every page is
//            decided; the settings record carries FoxLeague's new keys `card_bans.ban_min_hours` and
//            `card_bans.ban_min_hours_live_from`.
//   SYNC7-2  the Divisions page (FoxLeague's daily league: sign-up from Mon 11 Jan 2027, round 1 Mon 25 Jan) is left out
//            on purpose, as the World Cup preview is: not live; the agents do not enter the Divisions yet (owner,
//            2026-12-17: they will once that is built on FoxLeague's final rules). The copy carries no sign-up, payment
//            or seat of a season, so nothing in it leads a plan to an entry the executor refuses; the join and create
//            rules refuse the format (a guard: passes before the sync too).
//   BAN48-1  FoxLeague #923 (owner 2026-12-19; live Fri 25 Dec 2026 14:00 UTC): a yellow card ban lasts at least 48 hours
//            from the kickoff of the match that gave it. A card whose ban a match has served is still Suspended while
//            that time (`suspended_until`) is ahead: FoxLeague's Fusion tab, its pre-check and its prepare refuse it.
//            The agent read only `bans_pending`, so such a card was free for the rules and a fuse of it passed them, in
//            the old fusion and in the one that mints. The rules now refuse it before anything is asked or signed.
//   BAN48-2  once a ban can carry a time (FoxLeague's `ban_min_hours_live_from` has passed), a card whose
//            `suspended_until` FoxLeague left out is unknown, never free; one served as no time is unknown whenever the
//            bans count (AGENTS.md rule 4).
//   BAN48-3  the plan read a card inside its time as free: no mark on its squad line or at auction, none in "Suspended in
//            your 18", the own tournament check counted it at the start and the Cards and injuries line named one match
//            only. Each now gives the time; the line gives FoxLeague's hours and the kickoff they count from.
//   BAN48-4  the public page "How it plays" said a ban costs the next tournament match only and the README did not say a
//            ban lasts a time; both now give the rule in general words with an example (no date) and that the agent
//            never fuses a card still inside the time of its ban.
//   BAN48-5  the maintainers' records name the 48 hours with the moment they count from, FoxLeague's keys and that the
//            agent reads the hours and each card's time live.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { MANUAL_FILE, RECORD_FILE } from '../../src/strategist/manual-watch.ts'
import { LEFT_OUT, undecidedPages } from '../../src/strategist/manual.ts'
import { FUSION_UNASKED, checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { parseAction } from '../../src/executor/actions.ts'
import type { MarketListing, PlayerCard, Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { disciplineOf, playerView, type AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import { TEST_SETTINGS, card, snapshot, tournament } from '../fixtures.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => readFileSync(join(REPO, f), 'utf8').replace(/\s+/g, ' ')
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(), ...more })
const why = (a: unknown, more: Partial<RulesContext> = {}, s = snapshot()): string => {
  const v = checkAction(a as never, s, ctx(more))
  return v.ok ? '' : (v as { refusal: string }).refusal
}

// ---- SYNC7-1 ----

test('SYNC7-1 the agents\' manual keeps FoxLeague\'s ban rule of 21 Dec in its wording of today; every page is decided (the commit it is synced to is pinned by the newest sync test, SYNC-12)', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  // The yellow card ban as FoxLeague words it now: 48 hours from the kickoff from Fri 25 Dec 14:00 UTC, 24 from Tue 29 Dec
  // 18:00 UTC (its own words of 30 Dec, SYNC-12).
  assert.match(manual, /\*\*A minimum time: 48 hours from Friday 25 December 2026, 14:00 UTC\. 24 hours from Tuesday 29 December 2026, 18:00 UTC\.\*\*/)
  assert.match(manual, /The card plays again only once both are behind it: one such match has served the ban \(as above\) plus its hours have passed\./)
  assert.match(manual, /\*\*The ban waits for its match, however long that takes\.\*\*/)
  assert.match(manual, /\*\*Suspended until \.\.\.: cannot be fused before then\*\* for a card whose ban is served while its hours are not over/)
  assert.match(manual, /Fusing clears neither: the Fusion tab refuses an injured or suspended card, a card inside the hours of its ban included/)
  // The chain read budgets of the economy map (FoxLeague's audit of 19 Dec).
  assert.match(manual, /\| \*\*Blockchain checks\*\* \| 30 per wallet per minute; 60 per connection for wallets without a team; one transaction check per wallet at a time \|/)
  assert.deepEqual(undecidedPages(['mechanics/divisions.mdx', 'mechanics/fusion.mdx', 'getting-started/wallet.mdx', 'reference/faq.md']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  for (const key of ['card_bans.ban_min_hours', 'card_bans.ban_min_hours_live_from']) {
    assert.ok(record.config.includes(key), `the settings record knows FoxLeague's new key ${key}, so the hourly check does not name it as new`)
  }
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(Object.keys(shapes.routes).length, 58, 'with the two stadium routes (STAD-23)')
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
  // A create names one of the four formats the agent knows; any other is no action at all.
  const create = { type: 'create_tournament', title: 'Winter Cup', tier: 'silver', entry_fee_foxsy: 1000, format: 'divisions', min_teams: 6, max_teams: 20, starts_in_hours: 72, registration_closes_minutes_before: 60, round_interval_minutes: 60 }
  assert.throws(() => parseAction(create), /format/)
  assert.doesNotThrow(() => parseAction({ ...create, format: 'round_robin' }))
})

// ---- BAN48: the yellow card ban of at least 48 hours ----

const H = 3600_000
const DAY = 24 * H
/** FoxLeague's card_bans as mainnet serves it since 21 Dec 2026 (GET /api/config). */
const LIVE48 = { live: true, live_from: '2026-11-13T14:00:00Z', yellow_cards_per_ban: 3, ban_min_hours: 48, ban_min_hours_live_from: '2026-12-25T14:00:00Z', injury_chance_bp_full_condition: 100, injury_chance_bp_condition_floor: 300, injury_days_out: [3, 9, 27] }
const iso = (ms: number) => new Date(ms).toISOString()
/** A card as FoxLeague serves it (GET /api/players/{address}), with the ban served and nothing else out. */
const raw = (more: Record<string, unknown> = {}): PlayerCard => {
  const stats = Object.fromEntries(['speed', 'accuracy', 'defense', 'power', 'control', 'vision', 'stamina'].flatMap(k => [[k, 20], [`${k}_synced`, 20], [`${k}_xp`, 0]]))
  return { id: 1, nft_nonce: 7, owner_address: 'erd1', name: 'P7', position: 'DEF', rarity: 'Common', shirt_number: 4, level: 1, experience: 0, ...stats, condition: 90, condition_updated_at: '', stats_dirty: false, matches_played: 0, competitive_matches: 5, fusion_match_credit: 0, fusion_ready_at: null, goals: 0, assists: 0, listed_for_sale: false, sale_price: null, transferred_at: null, transfer_cooldown_hours: null, minted_at: null, created_at: new Date().toISOString(), yellow_cards: 3, fouls_suffered: 0, ban_yellow_cards: 0, bans_pending: 0, injured_until: null, ...more } as unknown as PlayerCard
}

test('BAN48-1 a card inside the 48 hours of its ban is no fusion input, in the old fusion and in the one that mints', () => {
  const now = new Date()
  const until = iso(now.getTime() + 20 * H)
  // FoxLeague's card: a match has served the ban (bans_pending 0), its 48 hours are still ahead.
  const served = disciplineOf({ injured_until: null, bans_pending: 0, ban_yellow_cards: 0, suspended_until: until } as never, now, true)
  const spare = (n: number, more = {}) => card(n, 'DEF', 'reserve', { competitiveMatches: 5, ...more })
  const fuse = { type: 'fuse', player_nonces: [101, 102, 103], position_of: 0 }
  const can = { canFuse: { can_fuse: true } as never, fusionPool: 5 }
  assert.match(why(fuse, can, snapshot([spare(101), spare(102, served), spare(103)])), new RegExp(`#102 is suspended until ${until}: a card inside the hours of its ban cannot be fused before then`))
  // The fusion that mints its result: refused before FoxLeague's prepare is asked.
  const mint = snapshot([spare(101), spare(102, served), spare(103)])
  mint.config!.fusion_mint = { live: true, live_from: '2026-11-20T14:00:00Z', paused: false }
  assert.match(why(fuse, { fusionPrepared: FUSION_UNASKED }, mint), /#102 is suspended until .*: a card inside the hours of its ban cannot be fused before then/)
  // Its time over (a past time is no time), the card is an input again; a ban still to serve is refused as before.
  const over = disciplineOf({ injured_until: null, bans_pending: 0, ban_yellow_cards: 0, suspended_until: iso(now.getTime() - H) } as never, now, true)
  assert.equal(why(fuse, can, snapshot([spare(101), spare(102, over), spare(103)])), '')
  const owed = disciplineOf({ injured_until: null, bans_pending: 1, ban_yellow_cards: 0, suspended_until: null } as never, now, true)
  assert.match(why(fuse, can, snapshot([spare(101), spare(102, owed), spare(103)])), /#102 is suspended \(a yellow card ban to serve\): a suspended card cannot be fused/)
})

test('BAN48-2 once a ban can carry a time, a card whose time FoxLeague left out is unknown, never free; one served as no time is unknown whenever the bans count', () => {
  const cfg = { card_bans: LIVE48, transfer_cooldown_hours: 504 }
  const after = new Date('2026-12-26T10:00:00Z')
  const before = new Date('2026-12-24T10:00:00Z')
  const view = (more: Record<string, unknown>, at: Date) => playerView(raw(more), null, at, true, cfg as never)
  assert.equal(view({}, after).disciplineUnread, true, 'left out once a ban can carry a time')
  assert.equal(view({ suspended_until: 'soon' }, after).disciplineUnread, true, 'no time')
  assert.equal(view({ suspended_until: 'soon' }, before).disciplineUnread, true, 'no time, before the moment too')
  assert.ok(!view({ suspended_until: null }, after).disciplineUnread, 'null: no time to wait')
  assert.ok(!view({}, before).disciplineUnread, 'before the moment an answer without it is the rule of one match')
  assert.equal(view({ suspended_until: iso(after.getTime() + DAY) }, after).suspendedUntil, iso(after.getTime() + DAY))
  // A card at auction the same way, as the plan reads it: unknown, never clean.
  const s = snapshot()
  s.takenAt = after.toISOString()
  s.config!.card_bans = LIVE48
  const listing = { nft_nonce: 900, owner_address: 'erd1x', name: 'Owed', position: 'FWD', rarity: 'Rare', level: 3, speed: 60, accuracy: 60, defense: 60, power: 60, control: 60, vision: 60, stamina: 60, condition: 80, is_auction: true, min_price: 4000, highest_bid: null, ends_at: iso(after.getTime() + DAY), transferred_at: null, transfer_cooldown_hours: null, injured_until: null, bans_pending: 0, ban_yellow_cards: 0 } as MarketListing
  s.market.auctions = [listing]
  assert.match(renderDigest(s), /#900 Owed .*\| injury and ban unknown/)
})

/** A tournament row as /tournaments/my serves it. */
function row(id: number, more: Partial<Tournament>): Tournament {
  return (tournament(id, { format: 'round_robin', max_teams: 8, min_teams: 4, round_interval_minutes: 30, home_and_away: false, has_third_place_match: false, started_at: null, ...more }) as { tournament: Tournament }).tournament
}
/** The agent's own Silver round robin of 8, created 10 days ahead, 2 of 8 seated. */
function withOwn(): { s: AgentSnapshot; start: number } {
  const start = Math.ceil((Date.now() + 10 * DAY) / 60_000) * 60_000
  const s = snapshot()
  s.config!.card_bans = LIVE48
  s.auth!.myTournaments!.active = [row(7001, { creator_user_id: 100, entry_fee_foxsy: 1000, starts_at: iso(start), deadline: iso(start - H), participant_count: 2 })]
  s.ownCreations = [7001]
  return { s, start }
}
const ownLine = (s: AgentSnapshot) => renderDigest(s).split('\n').find(l => l.startsWith('Your own T7001')) ?? ''

test('BAN48-3 the plan reads a card inside its time as suspended until then, the own tournament check counts it out at its start and the Cards and injuries line gives the hours', () => {
  const s = snapshot()
  s.config!.card_bans = LIVE48
  const until = iso(Date.now() + 30 * H)
  Object.assign(s.players.find(p => p.nonce === 14)!, { suspendedUntil: until })
  Object.assign(s.players.find(p => p.nonce === 15)!, { suspended: true, suspendedUntil: until })
  Object.assign(s.players.find(p => p.nonce === 16)!, { suspended: true })
  const listing = { nft_nonce: 900, owner_address: 'erd1x', name: 'Waits', position: 'FWD', rarity: 'Rare', level: 3, speed: 60, accuracy: 60, defense: 60, power: 60, control: 60, vision: 60, stamina: 60, condition: 80, is_auction: true, min_price: 4000, highest_bid: null, ends_at: iso(Date.now() + DAY), transferred_at: null, transfer_cooldown_hours: null, injured_until: null, bans_pending: 0, ban_yellow_cards: 0, suspended_until: until } as MarketListing
  s.market.auctions = [listing]
  const d = renderDigest(s)
  const at = until.slice(0, 16)
  assert.match(d, new RegExp(`#14 P14 .*SUSPENDED-until ${at} \\(ban served\\)`))
  assert.match(d, new RegExp(`#15 P15 .*SUSPENDED-until ${at} \\(and a ban to serve\\)`))
  assert.match(d, /#16 P16 .*\[bench,SUSPENDED[,\]]/)
  assert.match(d, new RegExp(`Suspended in your 18: #14 until ${at} \\(ban served\\), #15 until ${at} \\(and a ban to serve\\), #16: a ban to serve keeps a card out of your next tournament match of more than 2 teams; its time keeps it out of every such match that kicks off before then \\(one exactly then is played\\); a 1v1 or a ranked game never serves a ban and still takes the card`))
  assert.match(d, new RegExp(`#900 Waits .*\\| suspended until ${at} \\(ban served\\)`))
  assert.match(d, /Cards and injuries: LIVE: 3 yellow cards in tournaments of more than 2 teams = out of the team's next tournament match; a ban made by a match that kicks off from 2026-12-25T14:00:00Z also lasts at least 48 hours from that kickoff: the card misses every such match that kicks off before then \(one exactly 48 hours later is played\); an injured card plays no match until its injury ends/)
  // A card banned with no time left (or none at all) reads as before: one match.
  const plain = snapshot()
  Object.assign(plain.players.find(p => p.nonce === 14)!, { suspended: true })
  assert.match(renderDigest(plain), /Suspended in your 18: #14: out of your next tournament match of more than 2 teams \(a 1v1 or a ranked game never serves a ban and still takes the card\)/)
  // The agent's own tournament: eight of the 18 still inside their time at its start leave 10, a forfeit at every match.
  const own = withOwn()
  for (const p of own.s.players.slice(0, 8)) p.suspendedUntil = iso(own.start + H)
  const line = ownLine(own.s)
  assert.match(line, /NO LONGER FITS: only 10 of your 18 can play at its start \(#1 suspended until /, line)
  // Their time over before the start: they play it.
  const later = withOwn()
  for (const p of later.s.players.slice(0, 8)) p.suspendedUntil = iso(later.start - H)
  assert.match(ownLine(later.s), /still fits your squad and schedule/)
})

// ---- BAN48-4 ----

test('BAN48-4 the public pages say a ban also lasts a time (an example, no date) and that the agent never fuses a card inside it', () => {
  const page = read('site/src/content/docs/play/how-it-plays.md')
  assert.match(page, /misses your team's next tournament match and every other one that kicks off within a set time of the match that gave the ban \(for example 24 hours\)/)
  assert.match(page, /The agent sees each card's yellow cards, ban with the time it lasts and injury/)
  assert.match(page, /It never fuses an injured or suspended card, one still inside the time of its ban included\./)
  const readme = read('README.md')
  assert.match(readme, /\*\*Yellow cards and injuries:\*\* sees each card's ban with the time it lasts and its injury/)
  for (const [where, text] of [['how-it-plays.md', page], ['README.md', readme]] as const) {
    assert.doesNotMatch(text, /25 Dec|December 2026/, `${where} gives no date of FoxLeague's switch`)
  }
})

// ---- BAN48-5 ----

test('BAN48-5 the maintainers\' records name the 48 hours with the moment, FoxLeague\'s keys and that the agent reads them live', () => {
  for (const f of ['docs/ECONOMY-AND-RULES.md', 'docs/FOXLEAGUE-INTEGRATION.md']) {
    const text = read(f)
    assert.match(text, /at least 48 hours from (?:that|the) kickoff/, `${f} names the 48 hours`)
    assert.match(text, /Fri(?:day)? 25 Dec(?:ember)? 2026,? 14:00 UTC/, `${f} names the moment`)
    assert.match(text, /`?ban_min_hours`?/, `${f} names FoxLeague's key`)
    assert.match(text, /`?suspended_until`?/, `${f} names the card's time`)
    assert.match(text, /reads the hours and each card's time live/, `${f} says the agent reads them live`)
  }
})
