// SEC-23 (audit 2026-12-20): the fingerprint of FoxLeague's game settings counted the keys and never their length. The
// path of a key is written again in the path of every key and value under it, so a settings answer of a few KB to 8 MB
// with one very long key wrote out gigabytes and could stop the service with every agent in it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_KEY, MAX_KEYS, configPrint } from '../../src/foxleague/config-watch.ts'
import { configOf13Nov, liveConfig } from '../audit-1116/watch-helpers.ts'

/** `n` settings under one parent whose key has `length` characters. */
const under = (length: number, n: number) => ({ registration_fee_wei: '1', ['k'.repeat(length)]: Object.fromEntries(Array.from({ length: n }, (_, i) => [`a${i}`, i])) })

test('SEC-23: settings whose key paths would write out far more than any real ones are not judged', () => {
  // 40 KB as served, 76 million characters of paths.
  assert.equal(configPrint(under(20_000, 1_900)), null, 'one long key over many')
  // No key is counted for the items of a list: 10,000 items write their parent's path 10,000 times.
  assert.equal(configPrint({ ['k'.repeat(2_000)]: Array.from({ length: 10_000 }, () => 0) }), null, 'a long list under a long key')
  // Lists in lists write their parent's path again at every level.
  let nested: unknown = 0
  for (let i = 0; i < 3_000; i++) nested = [nested]
  assert.equal(configPrint({ a: nested, b: nested }), null, 'lists nested thousands deep')
  assert.equal(configPrint({ note: 'x'.repeat(2_000_000) }), null, 'one text of megabytes')
})

test('SEC-23 (control): real settings, and as many keys as the watch takes with the longest names it shows, are still judged', () => {
  for (const real of [liveConfig(), configOf13Nov()]) assert.ok(configPrint(real), 'the settings FoxLeague serves')
  const widest = configPrint(Object.fromEntries(Array.from({ length: MAX_KEYS / 2 }, (_, i) => [`${'k'.repeat(58)}${String(i).padStart(4, '0')}`, { ['v'.repeat(MAX_KEY - 63 - 1)]: i }])))
  assert.ok(widest, `${MAX_KEYS} keys`)
  assert.equal(widest.keys.length, MAX_KEYS)
  assert.ok(widest.keys.some(k => k.length >= MAX_KEY - 2))
})
