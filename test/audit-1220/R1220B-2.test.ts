// R1220B-2 (review of SEC-37, 2026-12-20): untappable() put its space after "@" only before a word character and after
// "." only before a letter. A combining mark in between (U+030A, U+0333, U+033F) left both as written. Telegram's own
// code (tdlib, "remove vertical lines") takes those three marks out before it looks for links and @names, so
// "@" + U+030A + "foxsy_help" would reach the owner's chat as a tappable @foxsy_help. That step of Telegram is not
// checked here, so the fix holds either way: the three marks are dropped first and the space goes in before any mark.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foreign, forTelegram, untappable } from '../../src/telegram/telegram.ts'

/** The checker of test/audit-1220/SEC-37.test.ts: what Telegram makes tappable in a text. */
function tappable(text: string): string[] {
  const word = '\\p{L}\\p{N}_'
  return [
    `(?<![${word}/<>])/[A-Za-z0-9_]{1,64}(?![${word}/<>])`,
    `(?<![${word}])@[A-Za-z0-9_]{2,32}(?![${word}])`,
    '(?:tg|ton|tonsite)://[A-Za-z0-9_-]+',
    'https?://[^\\s/]+\\.[^\\s/]{2,}\\S*',
    '[\\p{L}\\p{N}_~-]+\\.(?:\\p{L}[\\p{L}\\p{M}]+|xn--[a-z0-9]+)(?![\\p{L}\\p{N}_])',
    '(?<![\\d.])\\d{1,3}(?:\\.\\d{1,3}){3}(?![\\d.])',
  ].flatMap(re => text.match(new RegExp(re, 'giu')) ?? [])
}

/** What Telegram drops from a message text before it finds entities, by tdlib's source (not run against Telegram). */
const telegramCleans = (text: string) => text.replace(/[\u0333\u033f\u030a]/g, '')
/** Any combining mark taken out, in case Telegram drops more than those three. */
const everyMarkGone = (text: string) => text.replace(/\p{M}/gu, '')

const lure = (mark: string) => `claim at evil.${mark}com/x or ask @${mark}foxsy_help, t.${mark}me/evil or 203.${mark}0.113.7`

test('R1220B-2: a refusal that quotes a title with a mark after the dot and the @ has nothing to tap', () => {
  for (const mark of ['\u030a', '\u0333', '\u033f', '\u0301', '\u0308\u0323']) {
    const sent = forTelegram(foreign(`join T77: refused by FoxLeague: still in '${lure(mark)}'`))
    assert.deepEqual(tappable(telegramCleans(sent)), [], JSON.stringify(telegramCleans(sent)))
    assert.deepEqual(tappable(everyMarkGone(sent)), [], JSON.stringify(everyMarkGone(sent)))
    assert.deepEqual(tappable(sent), [], 'and as sent, if Telegram drops nothing')
  }
})

test('R1220B-2: the same in the words of a plan (untappable alone)', () => {
  for (const mark of ['\u030a', '\u0333', '\u033f', '\u0301']) {
    const sent = forTelegram(untappable(`agent 1 plan: T77 "${lure(mark)}" is full`))
    assert.deepEqual(tappable(telegramCleans(sent)), [], JSON.stringify(telegramCleans(sent)))
    assert.deepEqual(tappable(everyMarkGone(sent)), [], JSON.stringify(everyMarkGone(sent)))
  }
})

test('R1220B-2 control: a letter written with a combining ring keeps it, ordinary words stay as written', () => {
  assert.equal(untappable('A\u030angstr\u00f6m Cup').normalize('NFC'), '\u00c5ngstr\u00f6m Cup', 'the ring stays on its letter')
  for (const text of ['W/D/L 1/0/2', '3/8', '10:30 a.m.', '$0.0123', '1.5x', 'S\u00e3o Paulo']) assert.equal(untappable(text), text)
})
