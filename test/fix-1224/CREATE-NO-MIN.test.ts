// CREATE-NO-MIN (the owner's rule, 24 Dec 2026): a public tournament the agent creates takes only a top, never a
// minimum. CREATE-TOP (22 Dec) left the minimum optional, so the first create after it (T7516, 3 to 4 teams, top 43)
// also set a minimum of 39. The top already keeps stronger teams out; a minimum only keeps weaker teams out, so fewer
// teams can fill it; one that stays below its minimum number of teams loses the organizer deposit. The rule refuses
// the create and names what to send; the prompt and the snapshot say the same; the plan is told that a minimum still
// on its own open tournament can go at any time. Unchanged: a private tournament (no range at all), an open challenge
// (both ends, OPEN-1V1), the owner's own create (`byOwner`) and what widen_range takes.
// On a9d909d the refusal, the executor, the prompt and the snapshot tests failed; the last one is a guard.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseAction } from '../../src/executor/actions.ts'
import { checkAction, type RulesContext } from '../../src/executor/rules.ts'
import { renderDigest } from '../../src/snapshot/digest.ts'
import { SYSTEM_PROMPT } from '../../src/strategist/prompt.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3_600_000
const DAY = 24 * H
const NOW = Date.parse('2026-12-24T12:00:00Z')
const iso = (t: number) => new Date(t).toISOString()
const minute = (t: number) => `${iso(t).slice(0, 16)}Z`
const cup = (more: Record<string, unknown> = {}) =>
  parseAction({ type: 'create_tournament', title: 'Winter Silver Open', format: 'round_robin', tier: 'silver', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, starts_at: minute(NOW + 5 * DAY), registration_closes_minutes_before: 60, round_interval_minutes: 30, ...more })
const ctx = (more: Partial<RulesContext> = {}): RulesContext => ({ settings: { ...TEST_SETTINGS }, now: new Date(NOW), bestXiOvr: 42.6, ...more })

test('CREATE-NO-MIN the shape of T7516, a minimum of 39 beside its top of 43, is refused; the top alone passes', () => {
  const s = snapshot()
  const both = checkAction(cup({ ovr_min: 39, ovr_max: 43 }), s, ctx())
  assert.equal(both.ok, false, 'a minimum keeps weaker teams out')
  assert.match(both.refusal!, /a public tournament you create takes no ovr_min: .*leave ovr_min out, send only ovr_max 43 \(your best XI OVR 42\.6, rounded up\)/)
  const top = checkAction(cup({ ovr_max: 43 }), s, ctx())
  assert.equal(top.ok, true, top.refusal)
  // A minimum of 1 keeps nobody out and is refused the same: the rule is one, with no value to argue about.
  assert.match(checkAction(cup({ ovr_min: 1, ovr_max: 43 }), s, ctx()).refusal!, /takes no ovr_min/)
  // A null minimum is none (parseAction leaves it out).
  assert.equal(checkAction(cup({ ovr_min: null, ovr_max: 43 }), s, ctx()).ok, true)
})

test('CREATE-NO-MIN one refusal says it all: a minimum with no top or with one too high names the right top too', () => {
  const s = snapshot()
  for (const range of [{ ovr_min: 39 }, { ovr_min: 39, ovr_max: 55 }]) {
    const r = checkAction(cup(range), s, ctx())
    assert.equal(r.ok, false, JSON.stringify(range))
    assert.match(r.refusal!, /takes no ovr_min: .*send only ovr_max 43 /, JSON.stringify(range))
  }
  // Without either end the older refusal stays; it no longer calls a minimum merely unneeded.
  const bare = checkAction(cup(), s, ctx()).refusal!
  assert.match(bare, /a public tournament you create needs ovr_max 43 \(your best XI OVR 42\.6, rounded up\): only teams of your strength or weaker can join; leave ovr_min out/)
})

// R158A-1 (the agent review of PR #158, low): a minimum above the team's own best XI OVR met the older refusal first
// ("outside the OVR range you set"), which reads as "take a lower minimum": the next plan was then refused a second time.
test('R158A-1 a minimum above its own best XI OVR or with that OVR unread is told the same at once: no ovr_min', () => {
  const s = snapshot()
  const above = checkAction(cup({ ovr_min: 43, ovr_max: 43 }), s, ctx())
  assert.equal(above.ok, false)
  assert.match(above.refusal!, /takes no ovr_min: .*send only ovr_max 43 \(your best XI OVR 42\.6, rounded up\)/)
  assert.doesNotMatch(above.refusal!, /outside the OVR range/)
  s.auth!.bestXiOvr = null
  const unread = checkAction(cup({ ovr_min: 39, ovr_max: 43 }), s, ctx({ bestXiOvr: null }))
  assert.equal(unread.ok, false, 'unread is refused too')
  assert.match(unread.refusal!, /takes no ovr_min: .*send only ovr_max, your best XI OVR rounded up \(the snapshot gives it\)/)
  // The top alone with the OVR unread keeps its own refusal; so does the owner's range that misses the team.
  assert.match(checkAction(cup({ ovr_max: 43 }), s, ctx({ bestXiOvr: null })).refusal!, /your best XI OVR could not be read/)
  assert.match(checkAction(cup({ ovr_min: 43, ovr_max: 50 }), s, ctx({ byOwner: true })).refusal!, /outside the OVR range you set \(43 to 50\)/)
})

test('CREATE-NO-MIN the executor refuses it before anything is paid', async () => {
  let created = 0
  const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 42.6 }), createTournament: async () => { created++; return { id: 1 } } } })
  const [r] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: cup({ starts_at: minute(Date.now() + 5 * DAY), ovr_min: 39, ovr_max: 43 }), reason: '' }])
  assert.equal(r!.status, 'refused', r!.summary)
  assert.match(r!.summary, /takes no ovr_min/)
  assert.equal(created, 0)
})

test('CREATE-NO-MIN the prompt offers no ovr_min on a tournament and says a minimum is refused', () => {
  const lines = SYSTEM_PROMPT.split('\n')
  const form = lines.find(l => l.startsWith('- {"type":"create_tournament"')) ?? ''
  assert.match(form, /"round_interval_minutes":N,"ovr_max":N\} /)
  assert.doesNotMatch(form, /ovr_min/)
  const range = lines.find(l => l.includes('An open tournament or an open challenge takes an OVR range')) ?? ''
  assert.match(range, /so only teams of your strength or weaker can enter; never an ovr_min there \(refused: it only keeps weaker teams out\); the top rises only as/)
  assert.doesNotMatch(SYSTEM_PROMPT, /no minimum is needed/)
  // An open challenge still takes both ends.
  assert.match(SYSTEM_PROMPT, /"target_user_id":null,"deadline_minutes":30\|60\|120\|240,"ovr_min":N,"ovr_max":N\} an open challenge/)
})

test('CREATE-NO-MIN the snapshot suggests a top and no minimum', () => {
  const s = snapshot()
  s.auth!.bestXiOvr = 42.6
  const line = renderDigest(s).split('\n').find(l => l.startsWith('Your best XI OVR')) ?? ''
  assert.match(line, /a public tournament you create takes ovr_max 43 \(your best XI OVR rounded up: only teams of your strength or weaker can join\), never an ovr_min/)
  assert.doesNotMatch(line, /no ovr_min needed/)
})

test('CREATE-NO-MIN the plan reads that a minimum still on its own open tournament can go now, by ovr_min null alone', () => {
  const s = snapshot()
  s.takenAt = iso(NOW)
  s.auth!.bestXiOvr = 42.6
  const own = (more: Record<string, unknown> = {}) => (tournament(7516, { format: 'round_robin', max_teams: 4, min_teams: 3, entry_fee_foxsy: 1000, creator_user_id: s.profile!.id, ovr_min: 39, ovr_max: 43, deadline: iso(NOW + 109 * H), starts_at: iso(NOW + 110 * H), ...more }) as TournamentDetail).tournament
  const line = (more: Record<string, unknown> = {}) => {
    s.auth!.myTournaments = { active: [{ ...own(more), participant_count: 1 }], completed: [] } as never
    s.ownCreations = [7516]
    return renderDigest(s).split('\n').find(l => l.startsWith('Your open T7516')) ?? ''
  }
  const words = /; its minimum of 39 only keeps weaker teams out: remove it now \("ovr_min":null with ovr_max left out\)/
  assert.match(line(), words)
  // What the line proposes is what the rule takes, at any time and with the top unread.
  const t = { tournament: own(), participants: [{ user_id: s.profile!.id }], matches: [] } as unknown as TournamentDetail
  const v = checkAction(parseAction({ type: 'widen_range', tournament_id: 7516, ovr_min: null }), s, ctx({ tournament: t, ownCreation: true, bestXiOvr: null }))
  assert.equal(v.ok, true, v.refusal)
  // None to remove, none said; a 1v1 keeps both ends (OPEN-1V1).
  const none = line({ ovr_min: null })
  assert.ok(none, 'the line itself stays')
  assert.doesNotMatch(none, /its minimum of/)
  const duel = line({ max_teams: 2, min_teams: 2 })
  assert.ok(duel, 'the 1v1 keeps its line')
  assert.doesNotMatch(duel, /its minimum of/)
})

test('CREATE-NO-MIN the public manual says the same and no longer calls a minimum optional', () => {
  const page = (name: string) => readFileSync(new URL(`../../site/src/content/docs/play/${name}.md`, import.meta.url), 'utf8').replace(/\s+/g, ' ')
  const plays = page('how-it-plays')
  assert.match(plays, /A public tournament it creates always has a top, its best XI OVR rounded up, so only teams of its strength or weaker can join; it never sets a minimum there, so weaker teams can fill it\./)
  assert.doesNotMatch(plays, /a minimum is optional/)
  assert.match(page('safety'), /creates a public tournament only with an OVR top at your team's own best XI OVR and never with a minimum, so no stronger team can join one it pays into/)
})

test('CREATE-NO-MIN unchanged: a private tournament, an open challenge and the owner\'s own create', () => {
  const s = snapshot()
  assert.match(checkAction(cup({ invite_user_ids: [201, 202], ovr_min: 39 }), s, ctx()).refusal!, /no OVR range on a private tournament/)
  const priv = checkAction(cup({ invite_user_ids: [201, 202] }), s, ctx())
  assert.equal(priv.ok, true, priv.refusal)
  const open = (more: Record<string, unknown>) => parseAction({ type: 'create_challenge', tier: 'silver', stake_foxsy: 1000, target_user_id: null, deadline_minutes: 60, ...more })
  const c = { settings: TEST_SETTINGS, now: new Date(), bestXiOvr: 19.6 } as RulesContext
  const duel = checkAction(open({ ovr_min: 17, ovr_max: 20 }), s, c)
  assert.equal(duel.ok, true, duel.refusal)
  assert.match(checkAction(open({ ovr_max: 20 }), s, c).refusal!, /with both ends/)
  const owner = checkAction(cup({ ovr_min: 39, ovr_max: 55 }), s, ctx({ byOwner: true }))
  assert.equal(owner.ok, true, owner.refusal)
})
