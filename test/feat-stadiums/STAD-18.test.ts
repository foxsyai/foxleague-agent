// The level's limit for home stadiums, what the plan is told and when a booking must run by.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { actionDeadline } from '../../src/executor/deadlines.ts'
import { heldActions, holdRefusal } from '../../src/executor/hold.ts'
import { budgetView } from '../../src/executor/budget.ts'
import type { Action } from '../../src/executor/actions.ts'
import { DEFAULT_SETTINGS, LEVEL_SETTINGS, validateSettingsPatch } from '../../src/store/settings.ts'
import { Store } from '../../src/store/db.ts'
import { raisesLimit } from '../../src/web/server.ts'
import { renderPlanRequest } from '../../src/strategist/strategist.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import { API_ROUTES } from '../../src/foxleague/api-routes.ts'
import { ADDR, TEST_SETTINGS, setup, snapshot } from '../fixtures.ts'
import { BUY, HOME, inSeason } from './helpers.ts'

const LEVELS = ['steady', 'climber', 'hunter', 'predator', 'beast', 'zeus']
const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

test('STAD-18 every level has its FOXSY a week for home stadiums; raising it asks for the password', () => {
  assert.deepEqual(LEVELS.map(l => LEVEL_SETTINGS[l]!.stadiumFoxsyPerWeek), [0, 2000, 3000, 4000, 5000, 6000])
  assert.equal(DEFAULT_SETTINGS.stadiumFoxsyPerWeek, 0)
  assert.throws(() => validateSettingsPatch({ stadiumFoxsyPerWeek: 100_001 }), /stadiumFoxsyPerWeek/)
  assert.throws(() => validateSettingsPatch({ stadiumFoxsyPerWeek: 10.5 }), /stadiumFoxsyPerWeek/)
  assert.equal(validateSettingsPatch({ stadiumFoxsyPerWeek: 6000 }).stadiumFoxsyPerWeek, 6000)
  assert.equal(raisesLimit({ ...DEFAULT_SETTINGS, stadiumFoxsyPerWeek: 500 }, { stadiumFoxsyPerWeek: 501 }), true)
  assert.equal(raisesLimit({ ...DEFAULT_SETTINGS, stadiumFoxsyPerWeek: 500 }, { stadiumFoxsyPerWeek: 0 }), false)
  // An agent saved before the limit existed booked none and reads 0 until its owner sets it.
  const store = new Store('', ':memory:')
  store.addAgent(0, ADDR)
  const { stadiumFoxsyPerWeek: _gone, ...before } = { ...DEFAULT_SETTINGS, ...LEVEL_SETTINGS.zeus! }
  ;(store as unknown as { db: { prepare: (q: string) => { run: (...a: unknown[]) => unknown } } }).db.prepare('UPDATE agents SET settings = ? WHERE idx = 0').run(JSON.stringify(before))
  assert.equal(store.agent(0)!.settings.stadiumFoxsyPerWeek, 0)
})

test('STAD-19 the dashboard shows the limit with its bubble, saves it and compares it with the level', () => {
  const html = read('src/web/dashboard.html')
  assert.match(html, /<label for="sStadium">Home stadiums a week \(FOXSY\)<i class="info" data-tip="stadium">i<\/i><\/label><input id="sStadium"/)
  assert.match(html, /^ {2}stadium: \['Home stadiums a week \(FOXSY\)', `/m)
  assert.match(html, /\$\('sStadium'\)\.value = st\.stadiumFoxsyPerWeek/)
  assert.match(html, /\$\('sStadium'\)\.value = l\.stadiumFoxsyPerWeek/)
  assert.match(html, /stadiumFoxsyPerWeek: n\('sStadium'\)/)
  assert.match(html, /\['Home stadiums a week', 'stadiumFoxsyPerWeek', fox, below\]/)
  assert.match(html, /const LIMITS = \[[^\]]*'medicineDaysPerWeek', 'stadiumFoxsyPerWeek'\]/)
})

test('STAD-20 the plan is told its limit, what is spent of it and how to book', () => {
  const settings = { ...TEST_SETTINGS, stadiumFoxsyPerWeek: 2000 }
  const text = (s: typeof settings, spent?: number) => renderPlanRequest({ settings: s, snapshot: { ...snapshot(), ...(spent === undefined ? {} : { stadiumFoxsyWeek: spent }) }, budget: budgetView(setup().store, 0, s, true, new Date()), recent: [], dryRun: true })
  assert.match(text(settings, 340), /bigger home stadiums at most 2000 FOXSY a week \(340 spent in the last 7 days\)/)
  assert.match(text(settings), /bigger home stadiums at most 2000 FOXSY a week,|bigger home stadiums at most 2000 FOXSY a week \(/)
  assert.match(text({ ...settings, stadiumFoxsyPerWeek: 0 }), /bigger home stadiums none/)
  const prompt = SYSTEM_PROMPT.replace(/\s+/g, ' ')
  assert.match(prompt, /\{"type":"buy","product":"stadium","tournament_id":N,"tournament_match_id":"\.\.\.","seats":N\}/)
  assert.match(prompt, /20,000 to 100,000 seats, in steps of 10,000/)
  assert.doesNotMatch(prompt, /no action books a bigger stadium/)
})

test('STAD-26 the plan is told what FoxLeague measured for the largest stadium and that booking them all does not pay', () => {
  const prompt = SYSTEM_PROMPT.replace(/\s+/g, ' ')
  assert.match(prompt, /up to 10 percent at 100,000 seats\. In FoxLeague's simulations of even matches the home team won 40 of 100 in the free stadium and 52 in the largest/)
  assert.doesNotMatch(prompt, /18 points of win chance/)
  assert.match(prompt, /The largest stadium at every home match of a tournament costs more than it wins back on average/)
})

test('STAD-27 the week\'s limit covers a full week of home matches at the seats meant for the level', () => {
  // A week: 3 competitive matches a day, about half of them at home, so 11 home matches, in tournaments with a Gold entry
  // of 5,000 (50 FOXSY a step). Steps above the free stadium: from 1 at climber (20,000 seats) to 9 at zeus (100,000).
  // With 1,000 FOXSY to spare for a dearer entry.
  const week = (steps: number) => steps * 11 * 50 + 1000
  const steps = { climber: 1, hunter: 3, predator: 5, beast: 7, zeus: 9 }
  for (const [level, n] of Object.entries(steps)) assert.ok(LEVEL_SETTINGS[level]!.stadiumFoxsyPerWeek >= week(n), `${level}: ${week(n)}`)
  assert.equal(LEVEL_SETTINGS.steady!.stadiumFoxsyPerWeek, 0, 'steady plays in the free stadium')
})

test('STAD-21 a booking runs before the match locks, with time for its payment to settle', () => {
  const s = inSeason()
  const lock = Date.parse(s.auth!.upcoming!.matches[0]!.strategy_locks_at)
  assert.equal(actionDeadline(BUY as Action, s), lock - 120_000)
  assert.equal(actionDeadline({ ...BUY, tournament_match_id: 'Zz1234567890' } as Action, s), 'unread')
  assert.equal(actionDeadline(BUY as Action, inSeason({ home: { strategy_locks_at: 'soon' } })), 'unread')
  assert.equal(actionDeadline({ type: 'buy', product: 'xp_booster' }, s), null)
  assert.equal(s.auth!.upcoming!.matches[0]!.tournament_match_id, HOME)
})

test('STAD-22 the owner\'s pause holds a booking by the Tournaments page, where its rules are', () => {
  assert.match(holdRefusal(BUY as Action, ['mechanics/tournaments']) ?? '', /mechanics\/tournaments/)
  assert.equal(holdRefusal(BUY as Action, ['mechanics/marketplace']), null)
  assert.equal(holdRefusal({ type: 'buy', product: 'xp_booster' }, ['mechanics/tournaments']), null)
  assert.ok(heldActions(['mechanics/tournaments']).includes('buy (a bigger home stadium)'))
})

test('STAD-23 the daily check knows the two routes and the pages carry the limit of every level', () => {
  for (const r of ['POST /api/stadiums/quote', 'POST /api/stadiums/book']) assert.ok((API_ROUTES as readonly string[]).includes(r), r)
  const page = read('site/src/content/docs/play/strategy-levels.md')
  const row = page.split('\n').find(l => l.startsWith('| Home stadiums a week (FOXSY) |'))?.split('|').slice(2, 8).map(c => c.trim())
  assert.deepEqual(row, LEVELS.map(l => LEVEL_SETTINGS[l]!.stadiumFoxsyPerWeek.toLocaleString('en-US')))
  assert.match(read('site/src/content/docs/use/settings.md'), /^\| Home stadiums a week \(FOXSY\) \| 0 \|/m)
})
