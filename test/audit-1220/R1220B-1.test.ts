// R1220B-1 (review of SEC-38, 2026-12-20): the title check read a look-alike digit only at some letters of each word,
// and no look-alike sign of the title's own character set. FoxLeagu3, Fox Lea9ue, S7AFF, Adm!n, F()XSY and Adrnin spell
// FoxLeague, FOXSY or its staff to the eye and were taken. Every letter of those words is now read with its look-alikes
// (3 e, 4 a, 5 s, 6 and 9 g, 7 t, 0 and () o, 1 and ! i or l, rn m). Ordinary titles with numbers still pass.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'

const create = (title: string) => parseAction({ type: 'create_tournament', title, format: 'knockout', tier: 'silver', max_teams: 8, min_teams: 4, entry_fee_foxsy: 1000, starts_in_hours: 4, registration_closes_minutes_before: 30, round_interval_minutes: 60 })
const accepted = (titles: string[]) => titles.filter(t => {
  try {
    create(t)
    return true
  } catch {
    return false
  }
})

test('R1220B-1: a look-alike digit in any letter of the words is read as that letter (3 e, 7 t, 9 and 6 g, 0 o)', () => {
  assert.deepEqual(accepted(['FoxLeagu3', 'Fox Leagu3 Cup', 'Fox Lea9ue', 'Fox Lea6ue', 'S7AFF picks', 'SUPPOR7 desk', 'M0DERA70R', 'Moder4tor', 'Team F0x']), [])
})

test('R1220B-1: signs of the title character set that read as a letter (! for i or l, () for o) and rn for m', () => {
  assert.deepEqual(accepted(['Adm!n picks', 'Off!c!al Cup', 'Fox!eague', 'F()XSY Cup', 'Adrnin picks', 'Rnoderator', 'Rnods only']), [])
  assert.throws(() => parseAction({ type: 'register', team_name: 'Adrnin' }), /team_name must not imitate/, 'a team name is judged by the same words')
})

test('R1220B-1 control: ordinary titles with numbers and signs are taken as written', () => {
  for (const title of ['Cup 2026', 'U21 League', 'Silver 1v1 1000', 'Top 10 of 2026', 'Season 3, Round 5', 'Fox 10', 'Modul 1', "Fox's 1st Cup", 'Modern Classics (best of 8)', 'Go 4 it!', 'Barnsley Cup', 'Sunday 7 a side', 'Corner Kings (9)', 'Learning League']) {
    assert.equal((create(title) as { title: string }).title, title)
  }
})
