// A-1: the agent edition leaves out pages, sections and repeats, never a rule's number. Each line below is a number the
// game's rules quote (the economy map's table, the rules of the system prompt, the rule sections of the manual), as
// the edition writes it (no bold, no links). A section cut that takes one of them out fails here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { systemText } from '../../src/strategist/strategist.ts'

export const RULE_NUMBERS: [string, string][] = [
  // The daily and weekly clocks.
  ['the game day', 'Daily allowances reset at 14:00 UTC'],
  ['the pack week', 'At most 2 packs per wallet per week, from Monday 14:00 UTC to the next Monday 14:00 UTC'],
  // Matches.
  ['starts a day', 'Casual plus ranked matches per day | 5'],
  ['match cooldowns', '30 seconds from the start of your previous match; 15 minutes from the start of your last ranked game'],
  ['ranked search', 'within 150/300/500 ELO'],
  ['ranked ticket', '25 FOXSY per ranked game you start'],
  ['pre-match lockout', 'for 1 hour before a tournament or 1v1 match you cannot start casual or ranked play'],
  ['ELO pair cap', 'the same two teams move ELO in at most 3 games per day'],
  ['strategy lock', 'a fixed number of minutes before kickoff (30 by default)'],
  ['match strength', 'stat x (50 + condition/2) / 100'],
  // XP and levels.
  ['XP matches a day', 'XP-eligible matches per player per day | 3'],
  ['XP per match', "Up to 900 XP spread over the 7 stats (910 in the keeper's shirt)"],
  ['XP by level', 'Gold 100 percent, Silver 75, paid Bronze 50, ranked 25'],
  ['ranked level', 'A quarter (25%) | 5'],
  ['Bronze level', 'Half (50%) | 9'],
  ['Silver level', 'Three quarters (75%) | 13'],
  ['Gold level', 'Full (100%) | 17'],
  ['XP per stat point', 'XP per stat bump | 2,000 XP'],
  ['stat caps', 'Common 30, Uncommon 55, Rare 75, Epic 90, Legendary 100 per stat'],
  ['player level', 'level = floor(sqrt(total XP / 200)), max 100'],
  // Training and condition.
  ['free training', 'Training, free sessions | 5 per day per wallet'],
  ['paid training', '20 FOXSY per slot, at most 10 used per day, up to 25 bought per transaction'],
  ['training XP', 'round(20 x condition/100)'],
  ['training condition', 'Condition cost, training | 5 per session'],
  ['match condition', '10 per tournament or 1v1 appearance; 5 per ranked or casual appearance'],
  ['regeneration', '48 points per day (2 per hour) until age 30, falling to 24 per day (1 per hour) at age 39'],
  ['recovery price', '100 FOXSY for a full 0 to 100 restore, pro-rated per missing point'],
  ['condition floor', 'Minimum field condition | 30'],
  ['aging', 'Minted at 18; one in-game week per real day; ramp from age 30 to the peak at 39'],
  ['aging at 39', 'a tournament or 1v1 appearance costs 30 (base 10), a ranked or casual appearance 15 (base 5), a training session 15 (base 5)'],
  // Shop.
  ['Common pack', '2,500 FOXSY for 5 Common players'],
  ['pack budget', 'at most 100 packs (500 cards) for all managers together in any 24 hours'],
  ['XP booster', '2,000 FOXSY, 2x XP, 24 hours'],
  ['featured boosts', '2x for 48 h to the winner, 1.5x for 24 h to the runner-up'],
  ['medicine', 'Common 100, Uncommon 200, Rare 300, Epic 400, Legendary 500 FOXSY'],
  ['medicine third', '1 day of 3, 3 days of 9, 9 days of 27'],
  ['sync fee', 'Sync fee | 10 FOXSY per player'],
  // Fusion.
  ['match gates', 'Common 5 competitive matches, Uncommon 15, Rare 45, Epic 135'],
  ['match waivers', 'Uncommon 20 FOXSY (at most 10, so 5 really played), Rare 100 (at most 30, 15 played), Epic 100 (at most 90, 45 played)'],
  ['fusion fees', 'Common to Uncommon 100, Uncommon to Rare 200, Rare to Epic 400, Epic to Legendary 800 FOXSY'],
  ['fusion cooldown', 'Fusion card cooldown | 14 days per fused card'],
  ['cooldown waiver', '75 FOXSY per day down to a 3-day floor, at most 11 days and 825 FOXSY per card'],
  ['fusion spacing', '20 hours between two fusions of one wallet'],
  ['fusion floors', 'Uncommon 22, Rare 30, Epic 36, Legendary 40'],
  // Marketplace.
  ['reserve bounds', 'Reserve between 500 and 1,000,000 FOXSY'],
  ['bid raise', 'must beat the top bid by 5 percent'],
  ['snipe window', 'A bid in the last 300 seconds extends the auction by 300 seconds'],
  ['listing gates', 'Common 5 competitive matches (5 really played), Uncommon 15 (5), Rare 45 (15), Epic 135 (45), Legendary 405 (135)'],
  ['marketplace fee', 'Marketplace fee | 10 percent of the winning bid'],
  ['relist cooldown', 'Relist cooldown | 48 hours after a sale'],
  ['rarity reserves', 'Common 500, Uncommon 1,500, Rare 4,000, Epic 10,000, Legendary 25,000'],
  ['transfer cooldown', '21 days (504 hours) after a wallet-to-wallet transfer'],
  ['transfer under the gate', '21 days plus 6 hours for every missing match'],
  ['reduce cooldown', 'Common 25, Uncommon 75, Rare 200, Epic 500, Legendary 1,250 FOXSY'],
  // Tournaments and 1v1s.
  ['seat fees', 'then 100 to 999 FOXSY; Silver 1,000 to 4,999 FOXSY; Gold 5,000 FOXSY and up'],
  ['prize split', 'Winner 45, runner-up 30, third 15, platform fee 10 percent of the pool'],
  ['1v1 stakes', 'Silver 1,000 to 4,999 or Gold 5,000 and up per side; winner 90 percent, platform 10 percent'],
  ['1v1 deadlines', '"deadline_minutes":30|60|120|240'],
  ['1v1 break-even', 'a win chance of about 56 percent'],
  ['calendar deposit', '25 FOXSY per scheduled game'],
  ['private fee', '20% of the pool instead of 10%'],
  ['private prizes', 'the prizes are 40%, 25% and 15%'],
  ['creation cap', '1 active as a player plus 1 active as organizer-only'],
  ['knockout sizes', 'Team counts: 4, 8, 16 or 32'],
  ['groups sizes', 'Team counts: 8, 16, 32 or 64 seats'],
  ['round robin sizes', 'any size from 3 to 20'],
  ['swiss sizes', 'any size from 3 to 32'],
  ['start window', 'Must be at least 1 hour after creation'],
  ['start horizon', 'at most 90 days ahead'],
  ['round intervals', '30 min / 1 h / 2 h / 4 h / 6 h / 8 h / 12 h / 1 day'],
  ['extra time', 'two halves of 100 seconds'],
  ['shootout', 'five kicks each, then sudden death for up to 20 more rounds'],
  ['forfeit', 'forfeits the match 3-0'],
  ['forfeit ELO', 'loses the most ELO one match of its level can move: 9 in Bronze, 13 in Silver, 17 in Gold'],
  // Champions FoxLeague.
  ['Champions seats', '36 seats, by invitation from the leaderboard'],
  ['Champions league phase', '8 matchdays, 8 matches per team'],
  ['Champions activity', 'it played at least one match in the 14 days before the snapshot'],
  ['Champions points', '3 for a win, 1 for a draw, 0 for a loss'],
  // ELO.
  ['leagues', 'Bronze below 1,300; Silver 1,300; Gold 1,600; Platinum 2,000; Diamond 2,700'],
  ['starting ELO', 'New teams start at 1,200'],
  ['decay', 'After 10 idle days you lose 5 points at most once every 20 hours'],
  // Cards and injuries.
  ['yellow cards', "3 yellow cards in tournaments = miss the team's next tournament match"],
  ['injury chance', 'The chance is 1% at condition 100 and grows evenly to 3% at condition 30'],
  ['injury days', '1 injury in a match = 3 days, 2 = 9 days, 3 or more = 27 days'],
]

/** The manual as a reader of the edition sees it: no bold and no link targets. */
const plain = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/(?<!!)\[([^\]]+)\]\([^)]*\)/g, '$1')

test('A1-5 every number the rules quote is still in the hosted system block', () => {
  const hosted = systemText({ hosted: true })
  const missing = RULE_NUMBERS.filter(([, text]) => !hosted.includes(text)).map(([what, text]) => `${what}: "${text}"`)
  assert.deepEqual(missing, [], 'the agent edition lost these rule numbers')
})

test('A1-6 each pinned number is the manual\'s or the prompt\'s own wording (a typo here would pin nothing)', () => {
  const full = plain(systemText({ hosted: false }))
  const missing = RULE_NUMBERS.filter(([, text]) => !full.includes(text)).map(([what]) => what)
  assert.deepEqual(missing, [])
  assert.equal(new Set(RULE_NUMBERS.map(([what]) => what)).size, RULE_NUMBERS.length, 'one line per rule')
  // The source the list was made from, so a reader can check it.
  assert.ok(readFileSync(new URL('../../src/strategist/manual.md', import.meta.url), 'utf8').includes('# Economy map'))
})
