// R1220B-4 (review of SEC-38, 2026-12-20): titles with Latin letters that have no accent form (Ewe, Akan, Hausa: Ɛ, ɔ,
// ɗ) were refused with "Latin letters and plain digits only", although they are Latin letters. Every letter of the Latin
// script passes the alphabet check now. One with no plain form is read as any letter by the staff-word check, so small
// capitals and the like still cannot spell FoxLeague, FOXSY or its staff. Hungarian "mód" is still refused as a staff
// word (judged without its accent): a known false refusal, listed open; nothing is paid and the next plan reads it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAction } from '../../src/executor/actions.ts'

const create = (title: string) => parseAction({ type: 'create_tournament', title, format: 'knockout', tier: 'silver', max_teams: 8, min_teams: 4, entry_fee_foxsy: 1000, starts_in_hours: 4, registration_closes_minutes_before: 30, round_interval_minutes: 60 })
const refusal = (title: string) => {
  try {
    create(title)
    return ''
  } catch (err) {
    return (err as Error).message
  }
}

test('R1220B-4: titles in Latin letters with no accent form are taken as written', () => {
  for (const title of ['Nairobi \u0190we Cup', 'K\u0254fi Cup', 'Ha\u0257ejia Cup', '\u0186kyeame \u0186pare', '\u0191o\u028bi Cup', 'Ga\u0272e Open']) {
    assert.equal(refusal(title), '', title)
  }
})

test('R1220B-4 control: such letters still cannot spell the staff words, nor can another alphabet', () => {
  for (const title of ['\ua730\u1d0fx\ua731\u028f', 'Fox L\u025bague', '\ua731\u1d1b\u1d00\ua730\ua730 picks', '\u1d0d\u1d0f\u1d05 only', '\u1d00\u1d05\u1d0d\u026a\u0274 Cup', 'T\u025bam Fox']) {
    assert.notEqual(refusal(title), '', title)
  }
  assert.match(refusal('F\u041eXSY Cup'), /Latin letters/)
  assert.match(refusal('\u0391\u03b8\u03ae\u03bd\u03b1 Cup'), /Latin letters/, 'Greek stays refused, as the open list says')
})

test('R1220B-4: Hungarian "mód" stays refused as a staff word (a known false refusal, listed open)', () => {
  assert.match(refusal('Profi m\u00f3d Kupa'), /must not imitate/)
})
