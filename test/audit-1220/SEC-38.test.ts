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

test('SEC-38: ordinary titles with diacritics are taken and published as written', () => {
  const titles = [
    'Cupa \u021a\u0103rii \u0218oimilor', 'Cupa \u00cenceputului (edi\u021bia 2)', '\u0141\u00f3d\u017a Open', '\u00d8rsted Cup', 'Stra\u00dfe & Caf\u00e9', 'M\u00e1laga 1v1', '\u010ca\u010dak Trophy',
    '\u0130stanbul Kupas\u0131', 'G\u0259nc\u0259 Cup', '\u00dej\u00f3\u00f0 Cup', 'Coupe du C\u0153ur', 'Gi\u1ea3i \u0110\u1ea5u H\u00e0 N\u1ed9i', 'Fox Cup', 'Friday Night Silver Cup', 'Modern Classics (best of 8)',
  ]
  for (const title of titles) assert.equal((create(title) as { title: string }).title, title)
})
