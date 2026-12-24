// PROMPT-TOP (the maintainer's session, 22 Dec 2026): the prompt still steered the model into refusals the rules of
// that day make. It told the plan to set "about 10 percent either way" on its own open tournament (CREATE-TOP refuses a
// top above its best XI OVR rounded up) and that "null removes it for good" on a widen (WIDEN-1 and WIDEN-REMOVE refuse
// a top removed outside the last 24 hours, below the minimum and with a deposit at stake of at least the entry fee).
// The two lines now say what the rules take: a top only, the best XI OVR rounded up; a top that rises only as the
// snapshot's line for that tournament allows; ovr_max null only when that line says removal is open. No dates or live
// values: the snapshot's line carries the steps. The start floors stay with the snapshot and the refusals, as since ORG-3.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'

const lines = SYSTEM_PROMPT.split('\n')
const widenLine = () => lines.find(l => l.startsWith('- {"type":"widen_range"')) ?? ''
const rangeLine = () => lines.find(l => l.includes('An open tournament or an open challenge takes an OVR range')) ?? ''

test('PROMPT-TOP the prompt no longer offers a range about 10 percent either way, nor a top removed at will', () => {
  assert.doesNotMatch(SYSTEM_PROMPT, /about 10 percent either way/)
  assert.doesNotMatch(SYSTEM_PROMPT, /null removes it for good/)
})

test('PROMPT-TOP the own open tournament takes only a top, the best XI OVR rounded up with no minimum', () => {
  const line = rangeLine()
  assert.ok(line, 'the OVR range line is in the prompt')
  assert.match(line, /On your own open tournament set only a top, exactly your best XI OVR rounded up \(the snapshot suggests it\), so only teams of your strength or weaker can enter; never an ovr_min there \(refused: it only keeps weaker teams out\); the top rises only as the snapshot's line for that tournament allows\./)
  // The rest of the line as it was.
  assert.match(line, /^ {2}An open tournament or an open challenge takes an OVR range \(whole numbers 1 to 100\): only teams whose best XI OVR is inside may join; it must hold your own best XI OVR \(shown in the snapshot\)\. Never on a targeted challenge or a private tournament \(it could only lock out the teams you chose\)\. An open challenge must have one, topped at your best XI OVR\. /)
  assert.match(line, / The top of a 1v1's range is never raised\.$/)
})

test('PROMPT-TOP a widen raises the top only as the snapshot\'s line says now; ovr_max null needs that line\'s removal open', () => {
  const line = widenLine()
  assert.ok(line, 'the widen_range line is in the prompt')
  assert.match(line, /^- \{"type":"widen_range","tournament_id":N,"ovr_min":N\|null,"ovr_max":N\|null\} one you created yourself with an OVR range \(the snapshot lists them\), before its deadline: a lower minimum or a higher maximum\. /)
  assert.match(line, /Send only the side you change: a side left out keeps its bound\. The minimum may go lower at any time \(null removes it\); the top rises only as far as the snapshot's line for that tournament says now; ovr_max null only when that line says removal is open; never narrower and never a new bound\./)
  assert.match(line, / Nothing is paid; teams already seated stay\. Use it when too few teams joined to fill it before the deadline$/)
})

test('PROMPT-TOP the new words keep the house style and carry no date or live value', () => {
  const added = [
    /On your own open tournament set only a top[^.]*\./.exec(rangeLine())?.[0] ?? '',
    /Send only the side you change[^.]*\. The minimum may go lower[^.]*\./.exec(widenLine())?.[0] ?? '',
  ]
  for (const words of added) {
    assert.ok(words, 'the new words are in the prompt')
    assert.doesNotMatch(words, /\u2014|, (?:and|or) |\bbots?\b/i, words)
    assert.doesNotMatch(words, /\d/, `no number, date or live value: ${words}`)
  }
})
