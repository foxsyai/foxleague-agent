// SEC-34 (audit 2026-12-20): txt() swapped only the ASCII double quote, so a title with a typographic one read as if it
// closed the quotes around it and went on with fields of its own (a tier, a fee, the seats).

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderDigest, txt } from '../../src/snapshot/digest.ts'
import { snapshot, tournament } from '../fixtures.ts'

/** What a reader takes for a double quote: the typographic ones, the guillemets, the primes and their look-alikes. */
const DOUBLE = ['"', '\u201c', '\u201d', '\u201e', '\u201f', '\u2033', '\u2036', '\u2034', '\u2057', '\u00ab', '\u00bb', '\u301d', '\u301e', '\u301f', '\uff02', '\u275d', '\u275e', '\u02ba', '\u02ee', '\u05f4', '\u3003', '\u2e42', '\u{1f676}', '\u{1f677}', '\u{1f678}', "''", '\u2019\u2019', '\u2032\u2032', '\u02dd']

test('SEC-34: no character that reads as a double quote gets through txt()', () => {
  const kept = DOUBLE.filter(q => txt(`Cup${q} gold 7/8 fee 1`) !== "Cup' gold 7/8 fee 1").map(q => [...q].map(c => `U+${c.codePointAt(0)!.toString(16).toUpperCase()}`).join(' '))
  assert.deepEqual(kept, [], 'these still read as a closing double quote')
})

test('SEC-34: a title cannot close its quotes and write the fields after it', () => {
  const s = snapshot()
  s.market.openStandard = [(tournament(7301, { title: 'Cup\u201d gold knockout 7/8 (min 4) fee 1' }) as { tournament: never }).tournament]
  const line = renderDigest(s).split('\n').find(l => l.startsWith('  T7301 '))
  assert.match(line ?? '', /^ {2}T7301 "Cup' gold knockout 7\/8 \(min 4\) fee 1" silver knockout /)
})

test('SEC-34: accents, single quotes and the marks of other scripts stay as written', () => {
  for (const name of ['L\u2019\u00c9quipe d\u2019Or', "O'Neill's XI", 'Ha\u02bbalele\u02bba', '\u05e6\u05d4\u05f3\u05dc', '\u300c\u6771\u4eac\u300d FC', 'S\u00e3o Paulo \u2039A\u203a']) assert.equal(txt(name, 60), name)
})
