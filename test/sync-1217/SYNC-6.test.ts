// SYNC-6: FoxLeague's manual of 17 Dec 2026 (main 76204238d; mainnet rc.119, promotion #916). The agents' copy was
// FoxLeague's of 7 Dec (983e96d0d); 10 of the 16 pages it takes in changed, three more only their date.
//   SYNC6-1  the agents' manual, its page record and the route record are FoxLeague's main of 17 Dec; every page is
//            decided; the settings record carries FoxLeague's new key `wallet_tx_match_mode`.
//   SYNC6-2  `wallet_tx_match_mode` (FoxLeague #909: what FoxLeague's web app does with a wallet answer that is not the
//            transaction it asked for) is a text, not a block with a switch: no snapshot line about it (passes before the
//            sync too) and, with this sync's page record, nothing told to the owner and no plan note (R127A-1: the
//            settings watch reads the committed record; with the record of 7 Dec, which lacks the key, it fails).
//   R127A1-1 the same watch over a page record whose key list lacks `wallet_tx_match_mode` tells the owner of it and
//            names it in the plan note: SYNC6-2 fails the day the record stops listing the key.
//   XPB-1    FoxLeague #914 (owner 2026-12-16): the XP booster's Shop price drops from 2,000 to 1,000 FOXSY on Monday
//            21 Dec 2026 at 14:00 UTC; nothing else about it changes. The rules prompt named 2,000 and weighed the
//            booster against it ("roughly 7 stat points for 2,000 FOXSY"); from the change the plan would weigh it at
//            twice its price. It now names no price: the snapshot's Shop prices line gives it; the sum is said for
//            one booster.
//   XPB-2    (guard) the executor already pays the price FoxLeague's settings serve (shopPrice of
//            shop_prices_foxsy.xp_booster, checked against the price the Shop status serves the wallet) and the
//            snapshot already shows it: at 1,000 it pays 1,000 (900 at a 10 percent MetaStaking discount) and an old
//            price still served next to the new one is refused before anything is paid. Passes before the change.
//   XPB-3    the public pages and the dashboard's bubbles said 2,000 FOXSY for the booster; they now say 1,000 as a
//            general rule and that the agent pays the price FoxLeague serves.
//   XPB-4    the maintainers' records name both prices with the moment and that the agent reads the price live.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { API_RECORD_FILE } from '../../src/foxleague/api-routes.ts'
import { configPrint, unknownSwitches } from '../../src/foxleague/config-watch.ts'
import { MANUAL_FILE, RECORD_FILE, configTell } from '../../src/strategist/manual-watch.ts'
import { undecidedPages } from '../../src/strategist/manual.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { wholeToAtomic } from '../../src/util/encoding.ts'
import { TEST_SETTINGS, snapshot, withFixture } from '../fixtures.ts'
import { HOUR, MIN, liveConfig, mcp, watch } from '../audit-1116/watch-helpers.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const raw = (f: string): string => readFileSync(join(REPO, f), 'utf8')
const read = (f: string): string => raw(f).replace(/\s+/g, ' ')

// ---- SYNC6-1 ----

test('SYNC6-1 the agents\' manual keeps FoxLeague\'s wording of 17 Dec; every page is decided (the commit it is synced to is pinned by the newest sync test, SYNC-12)', () => {
  const manual = readFileSync(MANUAL_FILE, 'utf8')
  // The XP booster as FoxLeague words it now: both prices with the moment (Shop page and Economy map).
  assert.match(manual, /\| \*\*XP Booster\*\* \| 2,000 FOXSY until Monday 21 December 2026, 14:00 UTC; from then 1,000 FOXSY \|/)
  assert.match(manual, /\*\*Price\*\*: 2,000 FOXSY until \*\*Monday 21 December 2026, 14:00 UTC\*\*, then \*\*1,000 FOXSY\*\*/)
  assert.match(manual, /\| \*\*XP booster\*\* \| 2,000 FOXSY until Monday 21 December 2026, 14:00 UTC; from then 1,000 FOXSY\./)
  // The yellow card ban as FoxLeague worded it on 17 Dec (#903). FoxLeague's #923 (21 Dec) changed the rule: the ban
  // still waits for its match however long that takes; from 25 Dec it lasts at least 48 hours too (SYNC7-1).
  assert.match(manual, /3 yellow cards in tournaments = miss the team's next match in a tournament of more than 2 teams/)
  assert.match(manual, /\*\*The ban waits for its match, however long that takes\.\*\*/)
  assert.deepEqual(undecidedPages(['mechanics/shop.mdx', 'mechanics/economy-map.mdx', 'legal/account-deletion.md', 'mechanics/world-cup.mdx']), [])
  const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as { synced: string; pages: Record<string, string>; config: string[] }
  assert.equal(Object.keys(record.pages).length, 16, 'the same 16 pages are taken in')
  assert.ok(record.config.includes('wallet_tx_match_mode'), 'the settings record knows FoxLeague\'s new key, so the hourly check does not name it as new')
  const shapes = JSON.parse(readFileSync(API_RECORD_FILE, 'utf8')) as { synced: string; routes: Record<string, string | null> }
  assert.equal(Object.keys(shapes.routes).length, 58, 'with the two code routes of FoxLeague #931 (SIGNIN-1 and CHAMP-LEAVE-SIG), with the two stadium routes (STAD-23)')
})

// ---- SYNC6-2 and R127A-1 ----

const AT_17DEC = Date.parse('2026-12-17T18:00:00Z')
const KEY = 'wallet_tx_match_mode'
type PageRecord = { synced: string; manual: string; pages: Record<string, string>; config: string[] }
const committed = (): PageRecord => JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as PageRecord

/**
 * FoxLeague's settings with the keys `keys` names (the paths configPrint gives): liveConfig()'s values where it has
 * them, a block, a list of one block or 0 for the rest; `wallet_tx_match_mode` is served as 'block' whatever `keys` says.
 */
function settingsOf(keys: string[]): Record<string, unknown> {
  const c = liveConfig()
  for (const path of keys) {
    const parts = path.split('.')
    let at = c
    for (const [i, part] of parts.entries()) {
      const name = part.replace(/\[\]$/, '')
      if (part.endsWith('[]')) {
        if (!(name in at)) at[name] = [{}]
        at = (at[name] as Record<string, unknown>[])[0]!
      } else if (i < parts.length - 1) {
        if (!(name in at)) at[name] = {}
        at = at[name] as Record<string, unknown>
      } else if (!(name in at)) {
        at[name] = keys.some(k => k.startsWith(`${path}[].`)) ? [{}] : keys.some(k => k.startsWith(`${path}.`)) ? {} : 0
      }
    }
  }
  return { ...c, [KEY]: 'block' }
}

/**
 * The settings watch as the service runs it (R127A-1): the agents' own manual.md, the page record `record` gives and
 * each snapshot's settings passed to observeConfig. FoxLeague's MCP server is out of reach here, so a manual check the
 * settings start tells nothing of pages: whatever the owner is told is about the settings.
 */
function settingsWatch(record: () => unknown) {
  const server = mcp()
  server.state.down = true
  const w = watch(server)
  w.readManual = () => readFileSync(MANUAL_FILE, 'utf8')
  w.readRecord = record
  return w
}

/** Two snapshots of 17 Dec, 2 h 50 min apart, with the same settings; each check they start is awaited. */
const observe = async (w: ReturnType<typeof settingsWatch>, settings: Record<string, unknown>): Promise<unknown[]> =>
  [await w.observeConfig(settings, AT_17DEC), await w.observeConfig(settings, AT_17DEC + 2 * HOUR + 50 * MIN)]

test('SYNC6-2 wallet_tx_match_mode is no rule switch: no snapshot line and, with this sync\'s page record, nothing told to the owner and no plan note', async () => {
  const withKey = { ...liveConfig(), wallet_tx_match_mode: 'block' }
  assert.deepEqual(unknownSwitches(withKey).switches.map(sw => sw.key), [])
  assert.equal(unknownSwitches(withKey).odd, 0)
  const s = snapshot()
  s.config = { ...s.config, ...withKey } as typeof s.config
  s.takenAt = new Date(AT_17DEC).toISOString()
  const digest = renderDigest(s)
  assert.doesNotMatch(digest, /wallet_tx_match_mode/)
  assert.doesNotMatch(digest, /Rule switches your instructions do not cover/)
  // The settings watch (R127A-1): this sync's page record as committed (read where the service reads it) and settings
  // that serve every key it names with the new key as 'block'.
  const served = settingsOf(committed().config)
  assert.equal(served[KEY], 'block')
  assert.deepEqual(configPrint(served)!.keys.filter(k => k !== KEY), committed().config.filter(k => k !== KEY), 'the settings serve every other key the record names and no more')
  assert.deepEqual(unknownSwitches(served).switches.map(sw => sw.key), [])
  const w = settingsWatch(() => JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as unknown)
  const started = await observe(w, served)
  assert.deepEqual(w.told, [], 'nothing is told to the owner')
  assert.equal(w.planNote(), null, 'the plan request carries no note')
  assert.deepEqual(started, [null, null], 'no key moved: the settings start no manual check')
  assert.deepEqual(w.view(AT_17DEC).keys, [], 'the dashboard names no key')
  assert.doesNotMatch(w.line(AT_17DEC) ?? '', /wallet_tx_match_mode/, 'nor does the morning summary')
})

test('R127A1-1 the same watch over a page record without wallet_tx_match_mode tells the owner of it and names it in the plan note', async () => {
  const record = committed()
  const without = { ...record, config: record.config.filter(k => k !== KEY) }
  assert.equal(without.config.length, record.config.length - 1, 'the committed record lists the key once')
  const w = settingsWatch(() => without)
  const started = await observe(w, settingsOf(record.config))
  assert.notEqual(started[0], null, 'the new key runs the manual check at once')
  assert.equal(started[1], null, 'once')
  assert.deepEqual(w.told, [configTell([`${KEY} (new)`])], 'the owner is told of the key once')
  assert.deepEqual(w.planNote(), { pages: [], keys: [`${KEY} (new)`] })
  assert.match(w.line(AT_17DEC) ?? '', /keys: wallet_tx_match_mode \(new\)/)
})

// ---- XPB-1 ----

const shopRule = (): string => SYSTEM_PROMPT.split('\n').find(l => l.startsWith('Shop: XP booster')) ?? ''

test('XPB-1 the rules prompt names no XP booster price: it points to the snapshot\'s Shop prices line and weighs one booster', () => {
  const line = shopRule()
  assert.ok(line, 'the Shop line of the rules prompt is there')
  assert.doesNotMatch(line, /XP booster [\d,]+ FOXSY/, 'the booster has no price of its own in the prompt')
  assert.doesNotMatch(line, /stat points for [\d,]+ FOXSY/, 'the stat points are weighed against one booster, not a fixed price')
  assert.match(line, /^Shop: XP booster at its price on the snapshot's Shop prices line = 2x training and eligible match XP for 24 h;/)
  assert.match(line, /roughly 7 stat points for one booster, while paid slots cost about 2,000 FOXSY per stat point/)
  // Nowhere else in the prompt either.
  // A number tied to the booster (the slots' 2,000 FOXSY per stat point after "booster, while" is no booster price).
  assert.doesNotMatch(SYSTEM_PROMPT, /booster[^.;,]{0,40}\b\d{1,2},\d{3} FOXSY/)
  assert.doesNotMatch(SYSTEM_PROMPT, /\b[12],000 FOXSY[^.;]{0,20}booster/)
})

// ---- XPB-2 (guard) ----

const BUY = { type: 'buy', product: 'xp_booster' } as const
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(), boostersThisWeek: 0, lastBoosterAt: null, ...more })
const shopLine = (text: string) => text.split('\n').find(l => /^Shop prices/.test(l)) ?? ''
const discounted = (full: number, bp: number) => full - Math.floor((full * bp) / 10_000)
const LEVELS = {
  live: true, live_from: '2026-11-09T14:00:00Z', ranked_ticket_price_foxsy: 25,
  xp_factor_pct: { ranked: 25, bronze: 50, silver: 75, gold: 100 }, elo_k: { ranked: 5, bronze: 9, silver: 13, gold: 17 },
  private_bronze_earns: true, competitive_daily_cap: 3,
}

/** The fixture with FoxLeague's settings serving the booster at `price`; with `bp`, a wallet at that MetaStaking rate. */
function served(price: number, bp?: number, shopServes = price) {
  const s = withFixture(snapshot())
  s.config!.shop_prices_foxsy = { ...s.config!.shop_prices_foxsy, xp_booster: price }
  if (bp !== undefined) {
    s.config!.competition_levels = LEVELS
    ;(s.config as Record<string, unknown>).metastaking_discount = { live: true, live_from: '2026-12-01T14:00:00Z', foxsy_per_step: 10_000, bp_per_step: 10, max_bp: 1000, quote_valid_seconds: 900 }
    Object.assign(s.auth!.shop!, {
      prices: { condition_recovery: 100, xp_booster: shopServes, training_slot: 20 },
      metastaking_discount_bp: bp,
      discounted_prices: { condition_recovery: discounted(100, bp), xp_booster: discounted(shopServes, bp), training_slot: discounted(20, bp) },
      common_pack_price_foxsy: 2500,
      common_pack_discounted_price_foxsy: discounted(2500, bp),
    })
  }
  return s
}

test('XPB-2 (guard) the snapshot shows the booster price FoxLeague serves and the buy rule pays it', () => {
  for (const price of [1000, 2000]) {
    const s = served(price)
    assert.match(shopLine(renderDigest(s)), new RegExp(`^Shop prices \\(FOXSY\\): XP booster ${price}, `))
    const v = checkAction(BUY, s, ctx())
    assert.equal(v.ok, true, v.ok ? '' : (v as { refusal: string }).refusal)
    assert.equal(v.foxsy, wholeToAtomic(price), `the booster is paid at the ${price} FoxLeague serves`)
  }
  // A wallet at 10 percent: 900 of 1,000, as FoxLeague's Shop page gives it.
  const staked = served(1000, 1000)
  assert.match(shopLine(renderDigest(staked)), /XP booster 900 \(list 1000\)/)
  const v = checkAction(BUY, staked, ctx())
  assert.equal(v.ok, true, v.ok ? '' : (v as { refusal: string }).refusal)
  assert.equal(v.foxsy, wholeToAtomic(900))
  // The settings at the new price and the Shop status still at the old one (1,800 of 2,000): nothing is paid blind.
  const stale = checkAction(BUY, served(1000, 1000, 2000), ctx())
  assert.equal(stale.ok, false)
  assert.match((stale as { refusal: string }).refusal, /XP booster price FoxLeague serves this wallet \(1800\) is not the list price less its MetaStaking discount \(900\)/)
})

// ---- XPB-3 ----

const DOCS = 'site/src/content/docs'
const LIVE_PRICE = /the agent pays the price FoxLeague serves/

test('XPB-3 the public pages and the dashboard\'s bubbles give the booster at 1,000 FOXSY and say the agent pays FoxLeague\'s price', () => {
  const html = read('src/web/dashboard.html')
  const bubble = (key: string) => new RegExp(`${key}: \\['[^']*', \`([^\`]*)\``).exec(html)?.[1] ?? ''
  const pages: [string, string][] = [
    [`${DOCS}/use/settings.md: Max shop payment`, /\| Max shop payment \|[^\n]*/.exec(raw(`${DOCS}/use/settings.md`))?.[0] ?? ''],
    [`${DOCS}/use/settings.md: Boosters a week`, /\| Boosters a week \|[^\n]*/.exec(raw(`${DOCS}/use/settings.md`))?.[0] ?? ''],
    [`${DOCS}/play/strategy-levels.md`, /\| XP boosters a week[^\n]*/.exec(raw(`${DOCS}/play/strategy-levels.md`))?.[0] ?? ''],
    ['dashboard.html: shop bubble', bubble('shop')],
    ['dashboard.html: boosters bubble', bubble('boosters')],
  ]
  for (const [where, text] of pages) {
    assert.ok(text, `${where}: the row or bubble is there`)
    assert.doesNotMatch(text, /2,000 FOXSY, double XP|XP booster \(2,000\)|XP booster 2,000|\(2,000 FOXSY\)/, `${where} no longer says 2,000 for the booster`)
    assert.match(text, /1,000/, `${where} gives the booster at 1,000`)
  }
  const whole: [string, string][] = [
    [`${DOCS}/use/settings.md`, read(`${DOCS}/use/settings.md`)],
    [`${DOCS}/play/strategy-levels.md`, read(`${DOCS}/play/strategy-levels.md`)],
    [`${DOCS}/play/how-it-plays.md`, read(`${DOCS}/play/how-it-plays.md`)],
    ['dashboard.html', html],
  ]
  for (const [where, text] of whole) assert.match(text, LIVE_PRICE, `${where} says the agent pays the price FoxLeague serves`)
  // A day in the life: the stat points are one booster's worth, at the full rate (DOCS-9a).
  assert.match(read(`${DOCS}/play/how-it-plays.md`), /three sure competitive matches at the full rate it is roughly 7 stat points for one booster \(1,000 FOXSY; the agent pays the price FoxLeague serves\)/)
  assert.doesNotMatch(raw('src/store/settings.ts'), /booster \(2,000\)/)
})

// ---- XPB-4 ----

test('XPB-4 the maintainers\' records name both booster prices with the moment and that the agent reads the price live', () => {
  for (const f of ['docs/ECONOMY-AND-RULES.md', 'docs/FOXLEAGUE-INTEGRATION.md']) {
    const text = read(f)
    assert.match(text, /2,000 FOXSY until Mon(?:day)? 21 Dec(?:ember)? 2026 14:00 UTC, then 1,000/, `${f} names both prices with the moment`)
    assert.match(text, /reads the price live/, `${f} says the agent reads the price live`)
  }
})
