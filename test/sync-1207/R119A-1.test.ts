// R119A-1 (the agent review of PR #119, low): FoxLeague's settings of 7 Dec (983e96d0d) carry a new block with a
// switch, `android_play` (`live`, `live_from`). It is no game rule: FoxLeague #823 (owner 2026-11-24,
// `config_registry.rs` APPS_ANDROID_PLAY_LIVE_FROM) sets the moment FoxLeague's website starts showing the Google Play
// badge of its Android app, never inside the game. Undecided, every plan read the generic "a FoxLeague rule your
// instructions do not cover yet" line about it; the owner would be told "a rule switch the agents do not know yet"
// once its moment came within 7 days. It is now decided on purpose: no snapshot line, nothing told to the owner. A
// switch the agent does not know stays as before (control).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unknownSwitches } from '../../src/foxleague/config-watch.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { snapshot } from '../fixtures.ts'
import { HOUR, MIN, liveConfig, mcp, watch } from '../audit-1116/watch-helpers.ts'

const AT_7DEC = Date.parse('2026-12-07T18:00:00Z')
/** The settings with FoxLeague's new block, its moment 3 days ahead (inside the owner's 7-day notice). */
function configOf7Dec(more: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...liveConfig(), android_play: { live: false, live_from: '2026-12-10T14:00:00Z' }, ...more }
}

type Observing = { observeConfig: (config: unknown, now?: number) => Promise<unknown> | null }

test('R119A-1 android_play is no rule switch the agent lacks a rule for', () => {
  assert.deepEqual(unknownSwitches(configOf7Dec()).switches.map(sw => sw.key), [])
  assert.deepEqual(unknownSwitches(configOf7Dec({ android_play: { live: true, live_from: '2026-12-01T14:00:00Z' } })).switches.map(sw => sw.key), [])
})

test('R119A-1 the plan reads no line about android_play', () => {
  const s = snapshot()
  s.config = { ...s.config, ...configOf7Dec() } as typeof s.config
  s.takenAt = new Date(AT_7DEC).toISOString()
  const digest = renderDigest(s)
  assert.doesNotMatch(digest, /android_play/)
  assert.doesNotMatch(digest, /Rule switches your instructions do not cover/)
})

test('R119A-1 the owner is not told that the agents have no rule for android_play', async () => {
  const w = watch(mcp())
  await (w as unknown as Observing).observeConfig(liveConfig(), AT_7DEC)
  await (w as unknown as Observing).observeConfig(configOf7Dec(), AT_7DEC + 2 * HOUR + 50 * MIN)
  assert.deepEqual(w.told.filter(t => /rule switch the agents do not know/.test(t)), [], w.told.join('\n'))
})

test('R119A-1 (control) a switch the agent does not know still reads the generic line and is told to the owner', async () => {
  const unknown = { new_rule: { live: false, live_from: '2026-12-10T14:00:00Z' } }
  assert.deepEqual(unknownSwitches(configOf7Dec(unknown)).switches.map(sw => sw.key), ['new_rule'])
  const s = snapshot()
  s.config = { ...s.config, ...configOf7Dec(unknown) } as typeof s.config
  s.takenAt = new Date(AT_7DEC).toISOString()
  assert.match(renderDigest(s), /Rule switch new_rule/)
  const w = watch(mcp())
  await (w as unknown as Observing).observeConfig(liveConfig(), AT_7DEC)
  await (w as unknown as Observing).observeConfig(configOf7Dec(unknown), AT_7DEC + 2 * HOUR + 50 * MIN)
  assert.equal(w.told.filter(t => /rule switch the agents do not know yet: new_rule/.test(t)).length, 1, w.told.join('\n'))
})
