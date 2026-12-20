// SEC-38 (audit 2026-12-20): the title of a tournament the agent creates is public under the owner's team, and the
// check that it does not imitate FoxLeague or its staff (ATTACK-7) compared plain letters only: the same words written
// with look-alike letters (a Cyrillic o, a fullwidth F, a dotless i) passed it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'

const create = (title: string) => parseAction({ type: 'create_tournament', title, format: 'knockout', tier: 'silver', max_teams: 8, min_teams: 4, entry_fee_foxsy: 1000, starts_in_hours: 4, registration_closes_minutes_before: 30, round_interval_minutes: 60 })
const accepted = (titles: string[]) => titles.filter(title => {
  try {
    create(title)
    return true
  } catch {
    return false
  }
})

test('SEC-38: a title that imitates FoxLeague or its staff in look-alike letters is refused', () => {
  const lures = [
    'F\u041eXSY Cup', // Cyrillic O
    'F\u043ex\u0405y Cup', // Cyrillic o and dze
    '\u0492\u041e\u0425\u0405\u04ae Cup', // Cyrillic only
    'Fo\u03c7 League', // Greek chi
    'FoxLe\u0430gue', // Cyrillic a
    '\u039fffici\u03b1l Cup', // Greek Omicron and alpha
    '\uff26\uff2f\uff38\uff33\uff39', // fullwidth
    '\ua730\u1d0fx\ua731\u028f', // Latin small capitals
    '\ua4dd\ua4f3\ua4eb\ua4e2\ua4ec', // Lisu
    'off\u0131cial cup', // dotless i
    '\u00c1dm\u00edn', 'F\u00f6xsy', 'F\u00f8xsy', 'Officia\u0142 cup', 'Sta\ufb00 picks', // accents, strokes, a ligature
    'M\u043eds only',
  ]
  assert.deepEqual(accepted(lures), [], 'these titles would be published under the owner\'s team')
  assert.throws(() => create('F\u00f6xsy'), /title must not imitate FoxLeague, FOXSY or its staff/)
  assert.throws(() => create('F\u041eXSY Cup'), /title: .*Latin/, 'the refusal says which letters to use')
})

test('SEC-38: punctuation that only the folding of a letter or a number makes does not split a word', () => {
  // l with middle dot folds to "l" and a dot in the middle, the number 1 with a stop to "1.", in brackets to "(1)".
  const lures = ['Fox\u013feague', 'Fox\u0140eague Cup', 'Officia\u0140 Cup', 'Fox\u2488eague', 'Off\u2474cial Cup']
  assert.deepEqual(accepted(lures), [], 'these titles would be published under the owner\'s team')
})

test('SEC-38: digits and letters that look alike in plain text spell the same words', () => {
  const lures = ['F0XSY Cup', 'FOX5Y', 'Fox L3ague', 'Fox1eague', 'FoxIeague', 'Fox Le4gue', '0ff1c1a1 Cup', 'Offlclal', 'Adm1n picks', 'Supp0rt desk', 'M0derat0r', 'M0d5 only', '5taff', 'Team F0x']
  assert.deepEqual(accepted(lures), [], 'these titles would be published under the owner\'s team')
  assert.throws(() => parseAction({ type: 'register', team_name: 'F0XSY' }), /team_name must not imitate/, 'a team name is judged by the same words')
  const ordinary = ['Silver 1v1 1000', 'Top 10 of 2026', 'Season 3, Round 5', '5 a side, 11 v 11', "L'\u00c9quipe d'Or - 03", 'Fox 10', 'Modul 1', '\u00bd Price Cup', '100 Club (best of 5)', "Fox's 1st Cup"]
  for (const title of ordinary) assert.equal((create(title) as { title: string }).title, title)
})

test('SEC-38: ordinary titles with diacritics are taken and published as written', () => {
  const titles = [
    'Cupa \u021a\u0103rii \u0218oimilor', 'Cupa \u00cenceputului (edi\u021bia 2)', '\u0141\u00f3d\u017a Open', '\u00d8rsted Cup', 'Stra\u00dfe & Caf\u00e9', 'M\u00e1laga 1v1', '\u010ca\u010dak Trophy',
    '\u0130stanbul Kupas\u0131', 'G\u0259nc\u0259 Cup', '\u00dej\u00f3\u00f0 Cup', 'Coupe du C\u0153ur', 'Gi\u1ea3i \u0110\u1ea5u H\u00e0 N\u1ed9i', 'Fox Cup', 'Friday Night Silver Cup', 'Modern Classics (best of 8)',
  ]
  for (const title of titles) assert.equal((create(title) as { title: string }).title, title)
})
