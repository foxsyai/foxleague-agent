// R1220E-2 (review of the 2026-12-20 fixes): four changes an owner meets were in no site page and not in the README
// (the owner's rule: every agent change updates the site pages and the README in the same pull request). Each now
// stands where the site describes that part: the swap refused at 15 percent over the price of two days (SEC-2), a title
// with letters of another alphabet refused (SEC-38), the guards while a targeted 1v1 of the agent's own waits (SEC-14)
// and the market price that counts a pair of wallets once (SEC-24).

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => readFileSync(join(REPO, f), 'utf8').replace(/\s+/g, ' ')
const page = (p: string): string => read(join('site/src/content/docs', p))

test('R1220E-2: the swap refused at 15 percent over the price of the last two days is on the pages that give the swap limits and in the README (SEC-2)', () => {
  const swap = /swap that would pay more than 15 percent over the FOXSY price [^.]*last two days/
  for (const p of ['use/settings.md', 'play/safety.md', 'help/costs.md']) assert.match(page(p), swap, p)
  assert.match(read('README.md'), /swap that would pay more than 15 percent over the FOXSY price of the last two days is refused/)
  // The settings page says what counts when no price was seen in two days and that a fresh install still swaps.
  assert.match(page('use/settings.md'), /the last price it saw, however old/)
  assert.match(page('use/settings.md'), /has seen no price yet makes its first swap/)
})

test('R1220E-2: a title with letters of another alphabet is refused, said where the agent creates tournaments and for /do (SEC-38)', () => {
  assert.match(page('play/how-it-plays.md'), /title is in Latin letters \(accents are fine\): one with letters of another alphabet is refused/)
  const row = page('use/talk-to-your-manager.md').split('| `/do N request` |')[1]?.split('|')[0] ?? ''
  assert.match(row, /letters of another alphabet is refused/)
})

test('R1220E-2: the guards while a targeted 1v1 of its own waits are on the page that gives them for the open challenge (SEC-14)', () => {
  assert.match(page('play/how-it-plays.md'), /While a targeted 1v1 of its own waits \(until it is played or expires\), a ranked start, training a starter or a weaker eleven must keep its win chance against that rival at 55 percent or more/)
})

test('R1220E-2: the market price counts two wallets that trade with each other once for a rarity (SEC-24)', () => {
  assert.match(page('play/strategy-levels.md'), /two wallets that trade with each other count once for a rarity/)
})
