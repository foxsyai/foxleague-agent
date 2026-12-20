// R1220B-3 (review of SEC-34, 2026-12-20): txt() swaps a hand-made list of double quotes, and marks of the same kind were
// missing: U+2760 (named a quotation mark by Unicode, next to U+275D and U+275E that were listed), U+05F2, U+02F6 and
// doubled marks that read as a double quote just as two apostrophes do (two grave accents, two modifier acute accents,
// two Hebrew geresh, two turned commas, two saltillos). The list stays made by hand: the frame is the real guard.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderDigest, txt } from '../../src/snapshot/digest.ts'
import { snapshot, tournament } from '../fixtures.ts'

const MARKS: [string, string][] = [
  ['U+2760 heavy low double comma quotation mark ornament', '\u2760'], ['Hebrew double yod U+05F2', '\u05f2'], ['middle double acute U+02F6', '\u02f6'],
  ['two grave accents U+0060', '``'], ['two acute accents U+00B4', '\u00b4\u00b4'], ['two modifier acute U+02CA', '\u02ca\u02ca'], ['two modifier grave U+02CB', '\u02cb\u02cb'],
  ['two Hebrew geresh U+05F3', '\u05f3\u05f3'], ['two turned commas U+02BB', '\u02bb\u02bb'], ['two reversed commas U+02BD', '\u02bd\u02bd'],
  ['two saltillo U+A78C', '\ua78c\ua78c'], ['two capital saltillo U+A78B', '\ua78b\ua78b'], ['two heavy single comma ornaments U+275B U+275C', '\u275b\u275c'],
  ['a grave accent and an apostrophe', "`'"],
]

test('R1220B-3: these marks no longer pass txt() as written', () => {
  assert.equal(txt("Cup'' gold 7/8 fee 1"), "Cup' gold 7/8 fee 1", 'the control of SEC-34')
  const kept = MARKS.filter(([, q]) => txt(`Cup${q} gold 7/8 fee 1`) !== "Cup' gold 7/8 fee 1").map(([name]) => name)
  assert.deepEqual(kept, [], 'still read as a closing double quote')
})

test('R1220B-3: the digest line of a title with one of them', () => {
  const s = snapshot()
  s.market.openStandard = [(tournament(7301, { title: 'Cup\u02ca\u02ca gold knockout 7/8 (min 4) fee 1' }) as { tournament: never }).tournament]
  const line = renderDigest(s).split('\n').find(l => l.startsWith('  T7301 '))
  assert.match(line ?? '', /^ {2}T7301 "Cup' gold knockout 7\/8 \(min 4\) fee 1" silver knockout /, line)
})

test('R1220B-3 control: one of each mark stays as written', () => {
  for (const name of ['Ha\u02bbalele\u02bba', '\u05e6\u05d4\u05f3\u05dc', 'Caf\u00e9 `Rovers`', 'Na\ua78cnu Cup']) assert.equal(txt(name, 60), name)
})
