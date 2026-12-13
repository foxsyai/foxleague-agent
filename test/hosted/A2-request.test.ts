// A-2 of the Tier 5 plan (2026-12-12, sections 5.2 and 5.11): what a hosted team's plan request sends to Anthropic.
// No wallet address (the team is "your team"), no swap and no gas reserve (the player signs, FoxLeague's relayer pays
// the fee), and a size that keeps the whole prompt on Haiku 5.5's cheaper card: the changed manual pages' text fills
// only what the request's share leaves, and a request that would cross the card change is never sent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderPlanRequest } from '../../src/strategist/strategist.ts'
import { BYTES_PER_TOKEN, REQUEST_TOKENS_MAX } from '../../src/strategist/edition.ts'
import { HARD_TOTAL_TOKENS, HostedRequestTooLarge, renderHostedRequest, systemTokens } from '../../src/hosted/request.ts'
import { busyPlanInput } from './busy-team.ts'
import { OTHER, card } from '../fixtures.ts'

const ADDRESS = /erd1[02-9ac-hj-np-z]{58}/
const SHARE = Math.floor(REQUEST_TOKENS_MAX * BYTES_PER_TOKEN)
const bytes = (s: string) => Buffer.byteLength(s, 'utf8')

test('A2-6a no wallet address in a hosted request: the team is "your team"', () => {
  const p = busyPlanInput()
  const own = p.snapshot.agent.address
  assert.ok(renderPlanRequest(p).includes(own), 'a self-hosted request names its wallet, as before')
  // A rival writes the team's address into a tournament title: it goes too.
  p.snapshot.market.openStandard[0]!.title = `Beat ${own.slice(0, 20)}`
  p.snapshot.market.openChallenges[0]!.title = own
  const r = renderHostedRequest(p)
  assert.doesNotMatch(r.text, ADDRESS)
  assert.ok(!r.text.includes(own.slice(0, 12)), 'not even a part of it')
  assert.match(r.text, /^# your team at /m)
})

test('A2-6b a hosted request has no swap, no gas reserve and no setup budget: what it holds is what it can spend', () => {
  const r = renderHostedRequest(busyPlanInput())
  assert.doesNotMatch(r.text, /Gas reserve:|Setup budget|Buying power|swap allowance|swapped so far|one swap at most/)
  assert.match(r.text, /FOXSY held: [\d,]+ FOXSY in the owner's wallet\. There are no swaps/)
  const plain = renderPlanRequest(busyPlanInput())
  assert.match(plain, /Gas reserve:/, 'a self-hosted request keeps them')
  assert.match(plain, /Buying power:/)
})

test('A2-6c the changed pages fill only what the request\'s share leaves', () => {
  const p = busyPlanInput()
  p.watch = { pages: ['mechanics/shop', 'mechanics/fusion'], keys: [], routes: [], held: [] }
  p.watchPages = Array.from({ length: 8 }, (_, i) => ({ slug: `mechanics/page-${i}`, text: `Line ${i} of a changed page.\n`.repeat(200), full: 5_600 }))
  assert.ok(bytes(renderPlanRequest(p)) > SHARE, 'the full text of the pages would take the request over its share')
  const r = renderHostedRequest(p)
  assert.ok(r.bytes <= SHARE, `${r.bytes} bytes, more than ${SHARE}`)
  assert.equal(r.bytes, bytes(r.text))
  assert.ok(r.pagesKept >= 1, 'room was left for some of the pages')
  assert.ok(r.pagesKept < 8)
  assert.match(r.text, /Line 0 of a changed page\./)
  // A quiet team gets more of them.
  const quiet = busyPlanInput()
  quiet.snapshot.market.auctions = []
  quiet.snapshot.market.openStandard = []
  quiet.watch = p.watch
  quiet.watchPages = p.watchPages
  assert.ok(renderHostedRequest(quiet).pagesKept > r.pagesKept)
})

test('A2-6d a request that would take the prompt over the card change is never sent', () => {
  const p = busyPlanInput()
  // 400 more cards that are never left out (in the 18; reserves are, A2-6g): still over without any reserve.
  p.snapshot.players.push(...Array.from({ length: 400 }, (_, i) => card(1000 + i, 'MID', 'bench', { name: `Collected card number ${i}` })))
  const total = () => systemTokens() + Math.ceil(bytes(renderPlanRequest(p)) / BYTES_PER_TOKEN)
  assert.ok(total() > HARD_TOTAL_TOKENS, `the full request is about ${total()} tokens with the system block`)
  assert.throws(() => renderHostedRequest(p), (e: unknown) => e instanceof HostedRequestTooLarge && /with every reserve card left out, more than 95000/.test(e.message))
  assert.equal(HARD_TOTAL_TOKENS, 95_000, '5,000 under the 100,000 where Haiku 5.5 changes card')
  // Over the share but under the hard limit: sent, and said so.
  const big = busyPlanInput()
  big.snapshot.players.push(...Array.from({ length: 60 }, (_, i) => card(2000 + i, 'MID', 'reserve')))
  const r = renderHostedRequest(big)
  assert.ok(r.bytes > SHARE && r.overShare, `${r.bytes} bytes`)
})

test('A2-6g a collector\'s squad is shortened, weakest reserves first, and still sent with a line for the cards left out (tier5-agent-11)', () => {
  const p = busyPlanInput()
  // 300 more reserve cards: ten strong ones, the rest weaker, in no order of strength.
  p.snapshot.players.push(...Array.from({ length: 300 }, (_, i) => card(3000 + i, (['GK', 'DEF', 'MID', 'FWD'] as const)[i % 4]!, 'reserve', { name: `Collected card number ${i}`, syncedTotal: i % 30 === 7 ? 600 : 100 + (i % 50), rarity: i % 3 ? 'Common' : 'Uncommon' })))
  const r = renderHostedRequest(p)
  assert.ok(r.totalTokens <= HARD_TOTAL_TOKENS, `${r.totalTokens} tokens`)
  const listed = (n: number) => new RegExp(`^  #${n} `, 'm').test(r.text)
  for (const n of [...p.snapshot.team!.lineup, ...p.snapshot.team!.substitutes]) assert.ok(listed(n), `#${n} of the eleven or the bench is listed`)
  for (let i = 7; i < 300; i += 30) assert.ok(listed(3000 + i), `the strong reserve #${3000 + i} is listed`)
  assert.ok(r.cardsLeftOut > 0 && r.cardsLeftOut < 300, `${r.cardsLeftOut} cards left out`)
  const reserves = p.snapshot.players.filter(x => x.role === 'reserve')
  const shown = reserves.filter(x => listed(x.nonce))
  assert.equal(shown.length + r.cardsLeftOut, reserves.length)
  // Every reserve left out is no stronger than every reserve listed.
  const weakestShown = Math.min(...shown.map(x => x.syncedTotal))
  assert.ok(reserves.filter(x => !listed(x.nonce)).every(x => x.syncedTotal <= weakestShown))
  assert.match(r.text, new RegExp(`${r.cardsLeftOut} more reserve cards are in your wallet and not listed here`))
  assert.match(r.text, new RegExp(`^Squad \\(${p.snapshot.players.length - r.cardsLeftOut} listed of ${p.snapshot.players.length};`, 'm'))
  // The wallet's and the team's card counts stay the real ones.
  assert.match(r.text, new RegExp(`${p.snapshot.profile!.player_count} cards`))
})

test('A2-6h a hosted request names neither the team nor its account, and an address in any case is scrubbed (privacy-9)', () => {
  const p = busyPlanInput()
  const own = p.snapshot.agent.address
  const id = p.snapshot.profile!.id
  const name = p.snapshot.profile!.team_name!
  // The owner wrote addresses in capitals into the strategy (valid bech32 too).
  p.settings = { ...p.settings, strategy: `Never challenge ${own.toUpperCase()} or ${OTHER.toUpperCase()}.` }
  // The team's own open challenge in the list, and a rival's challenge aimed at the team.
  p.snapshot.market.openChallenges[0]!.creator_user_id = id
  p.snapshot.market.openChallenges[1]!.target_user_id = id
  const r = renderHostedRequest(p)
  assert.doesNotMatch(r.text, /erd1[02-9ac-hj-np-z]{6,}/i, 'no address, in any case')
  assert.doesNotMatch(r.text, new RegExp(`\\buser ${id}\\b`), 'not the team\'s own user id')
  assert.ok(!r.text.includes(name), 'not the team\'s name')
  assert.doesNotMatch(r.text, /\bnonce \d/, 'not the account nonce')
  assert.doesNotMatch(r.text, /\bshard\b/i, 'not the shard')
  assert.doesNotMatch(r.text, /\d EGLD,|WEGLD/, 'not the EGLD and WEGLD balances (no gas, no swap)')
  // What the plan needs stays: the ELO, the FOXSY it can spend, its cards, which challenge is its own.
  assert.match(r.text, /^Your team: ELO \d+/m)
  assert.match(r.text, /FOXSY held: [\d,]+ FOXSY/)
  assert.match(r.text, /creator your team/)
  assert.match(r.text, /targets your team/)
  // A self-hosted request is as before.
  const plain = renderPlanRequest(busyPlanInput())
  assert.ok(plain.includes(`(user ${id})`) && plain.includes(name))
})
