// WEAR-3 (an open item of the WEAR section, 11 Dec 2026): a create refused for its start names the next free one, for
// the next plan to take: the first free start after a taken slot (rules.ts, firstFreeStart in slots.ts) or after a
// start FoxLeague's calendar holds (startCalendarVerdict in calendar.ts). That start was checked against the time slots
// only, never against the create's own schedule rule (scheduleRefusal): an agent in Champions FoxLeague was named a
// start inside its weeks of matches, which the next plan took and the schedule rule refused. Now the named start also
// passes the schedule rule for that very create (its format, size, minimum, home and away, third place match and round
// interval); when no start in range passes both the refusal says so plainly; while the rule cannot judge (the
// tournaments, the team or the roster unread) no start is named. Whether a create is refused or allowed is unchanged:
// only the start a refusal names or its words. R74A-1 (the search starts after the next plan's lead) and R74A-4 (the
// start comes first, before the windows and the words of wear) hold.
// WEAR3-1 to WEAR3-4 failed on 8e8f056; WEAR3-5 and WEAR3-6 are guards (they passed there too).

import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { CREATE_START_MAX_MS, ORGANIZER_START_MIN_MS, PUBLIC_DEADLINE_MIN_MS, parseAction } from '../../src/executor/actions.ts'
import { scheduleRefusal } from '../../src/executor/rules.ts'
import { firstFreeStart, nextPlanLeadMs } from '../../src/executor/slots.ts'
import type { AgentSnapshot } from '../../src/snapshot/snapshot.ts'
import type { Tournament, TournamentDetail } from '../../src/foxleague/types.ts'
import { TEST_SETTINGS, dryWallet, setup, snapshot, tournament } from '../fixtures.ts'

const H = 3600_000
const MIN = 60_000
const DAY = 86_400_000
const ceilMin = (ms: number) => Math.ceil(ms / MIN) * MIN
const iso = (ms: number) => new Date(ms).toISOString()
const minute = (ms: number) => `${new Date(ceilMin(ms)).toISOString().slice(0, 16)}Z`

/**
 * Champions FoxLeague before its start, as WEAR-1 has it: 36 seats, one match every 90 minutes from 2 days ahead, so
 * a team owes up to 17 matches until about 14 days ahead and the schedule rule refuses every create that overlaps them.
 */
const champions = (): Tournament =>
  (tournament(4122, { title: 'Champions FoxLeague', format: 'league_knockout', tier: 'gold', max_teams: 36, min_teams: 24, entry_fee_foxsy: 5000, round_interval_minutes: 90, has_third_place_match: false, status: 'open', started_at: null, creator_user_id: 1, deadline: iso(Date.now() + 1.5 * DAY), starts_at: iso(Date.now() + 2 * DAY) }) as TournamentDetail).tournament

/** The agent's snapshot: its squad worn by Champions FoxLeague (`worn`) or owing nothing; `slots` its calendar sees taken. */
function world(worn: boolean, slots: AgentSnapshot['market']['slots'] = []): AgentSnapshot {
  const s = snapshot()
  s.auth!.myTournaments = { active: worn ? [champions()] : [], completed: [] }
  s.market.slots = slots
  return s
}

/** Five days ahead, the start every create below asks for; T950 takes it. */
const AT = () => ceilMin(Date.now() + 5 * DAY)
const t950 = () => ({ id: 950, title: 'Taken', start: AT() - 2 * H, end: AT() + 2 * H })

type Create = { format: string; max_teams: number; min_teams: number; round_interval_minutes: number }
const CREATES: { name: string; a: Create }[] = [
  { name: 'round robin of 3, a match every 30 min', a: { format: 'round_robin', max_teams: 3, min_teams: 3, round_interval_minutes: 30 } },
  { name: 'round robin of 8 from 4 teams, 30 min', a: { format: 'round_robin', max_teams: 8, min_teams: 4, round_interval_minutes: 30 } },
  { name: 'knockout of 8 with its third place match, 30 min', a: { format: 'knockout', max_teams: 8, min_teams: 8, round_interval_minutes: 30 } },
  { name: 'groups and knockout of 8 from 6 teams, 45 min', a: { format: 'groups_knockout', max_teams: 8, min_teams: 6, round_interval_minutes: 45 } },
]
// Its top is the fixture's best XI OVR of 20, read at the create (CREATE-TOP, 22 Dec 2026).
const action = (a: Create, at: number) => parseAction({ type: 'create_tournament', title: 'Evening Cup', tier: 'silver', entry_fee_foxsy: 1000, registration_closes_minutes_before: 60, ...a, starts_at: minute(at), ovr_max: 20 })
/** The create as the schedule rule judges it (rules.ts, the create case). */
const judged = (a: Create, at: number) => ({ format: a.format, max_teams: a.max_teams, min_teams: a.min_teams, home_and_away: false, has_third_place_match: a.format === 'knockout', round_interval_minutes: a.round_interval_minutes, starts_at: iso(at) })

/** FoxLeague's calendar answer for a start: held by a tournament being created, free from `free` on. */
const held = (start: number, free: { first: number; last: number }[]) => ({
  from: iso(start), to: iso(start + 14 * DAY), busy: [{ tournament_id: -1, title: 'A tournament being created', start: iso(start - H), end: iso(start + H) }],
  free: free.map(f => ({ first: iso(f.first), last: iso(f.last) })), from_refusal: 'taken', conflict: { tournament_id: -1, title: 'A tournament being created', start: iso(start - H), end: iso(start + H) }, next_free: free[0] ? iso(free[0].first) : null,
})

/** A dry-run create on `s`; FoxLeague's calendar for its start answers `calendar` (unread when not given). */
async function run(s: AgentSnapshot, a: Create, at: number, calendar?: () => Promise<unknown>) {
  const m = setup({ fox: { bestXiOvr: async () => ({ best_xi_ovr: 20 }), ...(calendar ? { tournamentAvailability: calendar } : {}) } as never })
  const [r] = await m.exec.run(m.agent(), dryWallet, s, [{ action: action(a, at), reason: '' }])
  return r!
}

const NAMED = /the first free start (?:after it )?for this format and size is starts_at (\d{4}-\d\d-\d\dT\d\d:\d\dZ)/
const named = (summary: string) => {
  const m = NAMED.exec(summary)
  return m ? Date.parse(m[1]!) : null
}

test('WEAR3-1 a create in a taken slot names a start the schedule rule accepts for that very create, which the next plan can take', async () => {
  for (const c of CREATES) {
    const s = world(true, [t950()])
    const r = await run(s, c.a, AT())
    assert.equal(r.status, 'refused', `${c.name}: ${r.summary}`)
    assert.match(r.summary, /: time slot taken by T950; /, c.name)
    const at = named(r.summary)
    assert.ok(at !== null, `${c.name}: no start named: ${r.summary}`)
    assert.equal(scheduleRefusal(s, judged(c.a, at), new Date()), null, `${c.name}: the start named is refused by the schedule rule: ${r.summary}`)
    // R74A-1: late enough for the next plan; R74A-4: the start before the window and the words of wear.
    assert.ok(at >= Date.now() + ORGANIZER_START_MIN_MS + nextPlanLeadMs(TEST_SETTINGS) - MIN, `${c.name}: too soon for the next plan: ${r.summary}`)
    assert.ok(r.summary.indexOf('starts_at') < r.summary.indexOf('taken window'), r.summary)
    assert.ok(r.summary.indexOf('starts_at') < r.summary.indexOf('schedule rule'), r.summary)
    const next = await run(s, c.a, at)
    assert.equal(next.status, 'dry_run', `${c.name}: the next plan's create at the start named: ${next.summary}`)
  }
})

test('WEAR3-2 a create at a start FoxLeague holds names a start the schedule rule accepts for that very create', async () => {
  for (const c of CREATES) {
    const s = world(true)
    const r = await run(s, c.a, AT(), async () => held(AT(), [{ first: AT() + 3 * H, last: AT() + 14 * DAY }]))
    assert.equal(r.status, 'refused', `${c.name}: ${r.summary}`)
    assert.match(r.summary, /: time slot held by a tournament being created \(FoxLeague's calendar\); /, c.name)
    const at = named(r.summary)
    assert.ok(at !== null, `${c.name}: no start named: ${r.summary}`)
    assert.equal(scheduleRefusal(s, judged(c.a, at), new Date()), null, `${c.name}: the start named is refused by the schedule rule: ${r.summary}`)
    assert.ok(r.summary.indexOf('starts_at') < r.summary.indexOf('held window'), r.summary)
    const next = await run(s, c.a, at)
    assert.equal(next.status, 'dry_run', `${c.name}: the next plan's create at the start named: ${next.summary}`)
  }
})

test('WEAR3-3 when no free start in range passes the schedule rule, the refusal says so plainly and names none', async () => {
  const c = CREATES[0]!
  // Taken from 12 to 31 days ahead: every free start lies inside the weeks Champions FoxLeague wears the squad down.
  const clash = await run(world(true, [t950(), { id: 951, title: 'Later', start: Date.now() + 12 * DAY, end: Date.now() + 31 * DAY }]), c.a, AT())
  assert.equal(clash.status, 'refused', clash.summary)
  assert.equal(named(clash.summary), null, clash.summary)
  assert.match(clash.summary, /: time slot taken by T950; no free start the next plan can still create in the next 30 days passes the schedule rule \(wear\) for this create \(the taken window is /, clash.summary)
  // FoxLeague lists free starts only up to 12 days ahead.
  const hold = await run(world(true), c.a, AT(), async () => held(AT(), [{ first: AT() + 3 * H, last: Date.now() + 12 * DAY }]))
  assert.equal(hold.status, 'refused', hold.summary)
  assert.equal(named(hold.summary), null, hold.summary)
  assert.match(hold.summary, /: time slot held by a tournament being created \(FoxLeague's calendar\); FoxLeague's calendar lists no free start in the 14 days after it that the next plan can still create and the schedule rule \(wear\) accepts for this create; the held window is /, hold.summary)
  for (const r of [clash, hold]) assert.doesNotMatch(r.summary, /\u2014|\bbots?\b|, (?:and|or) /i, r.summary)
})

test('WEAR3-4 while the schedule rule cannot judge (tournaments, team or roster unread) no start is named: unknown is never free', async () => {
  const unread: { name: string; s: () => AgentSnapshot; why: RegExp }[] = [
    { name: 'tournaments', s: () => { const s = world(false, [t950()]); s.auth!.myTournaments = null; return s }, why: /no free start is named: your current tournaments could not be read: not taking on another schedule blind/ },
    { name: 'team', s: () => { const s = world(false, [t950()]); s.team = null; s.warnings.push('team: HTTP 502'); return s }, why: /no free start is named: your team could not be read: no start is judged blind/ },
    { name: 'roster', s: () => { const s = world(false, [t950()]); s.players = []; s.warnings.push('players: HTTP 502'); return s }, why: /no free start is named: your roster could not be read: no start is judged blind/ },
  ]
  const holds = async () => held(AT(), [{ first: AT() + 3 * H, last: AT() + 14 * DAY }])
  for (const u of unread) {
    const heldWorld = () => {
      const s = u.s()
      s.market.slots = []
      return s
    }
    const taken = await run(u.s(), CREATES[0]!.a, AT())
    const atHeld = await run(heldWorld(), CREATES[0]!.a, AT(), holds)
    for (const [where, r] of [['taken slot', taken], ['held start', atHeld]] as const) {
      assert.equal(r.status, 'refused', `${u.name} unread, ${where}: ${r.summary}`)
      assert.equal(named(r.summary), null, `${u.name} unread, ${where}: a start is named while the rule cannot judge: ${r.summary}`)
      assert.match(r.summary, u.why, `${u.name} unread, ${where}: ${r.summary}`)
    }
  }
})

test('WEAR3-5 guard: every create the cases touch is refused or allowed as on 8e8f056', async () => {
  const free = async () => ({ from: iso(AT()), to: iso(AT() + 14 * DAY), busy: [], free: [{ first: iso(AT()), last: iso(AT() + 14 * DAY) }], from_refusal: null, conflict: null, next_free: iso(AT()) })
  const fails = async () => { throw new Error('HTTP 502') }
  const holds = async () => held(AT(), [{ first: AT() + 3 * H, last: AT() + 14 * DAY }])
  const holdsShort = async () => held(AT(), [{ first: AT() + 3 * H, last: Date.now() + 12 * DAY }])
  const unreadT = (s: AgentSnapshot) => { s.auth!.myTournaments = null; return s }
  const unreadTeam = (s: AgentSnapshot) => { s.team = null; s.warnings.push('team: HTTP 502'); return s }
  const cases: { name: string; s: () => AgentSnapshot; cal?: () => Promise<unknown>; status: 'refused' | 'dry_run'; words?: RegExp }[] = [
    { name: 'taken slot, worn', s: () => world(true, [t950()]), status: 'refused', words: /: time slot taken by T950; / },
    { name: 'taken slot, nothing owed', s: () => world(false, [t950()]), status: 'refused', words: /: time slot taken by T950; / },
    { name: 'taken slot, tournaments unread', s: () => unreadT(world(false, [t950()])), status: 'refused', words: /: time slot taken by T950; / },
    { name: 'taken slot, team unread', s: () => unreadTeam(world(false, [t950()])), status: 'refused', words: /: time slot taken by T950; / },
    { name: 'held start, worn', s: () => world(true), cal: holds, status: 'refused', words: /: time slot held by a tournament being created/ },
    { name: 'held start, nothing owed', s: () => world(false), cal: holds, status: 'refused', words: /: time slot held by a tournament being created/ },
    { name: 'held start, worn, short calendar', s: () => world(true), cal: holdsShort, status: 'refused', words: /: time slot held by a tournament being created/ },
    { name: 'held start, tournaments unread', s: () => unreadT(world(false)), cal: holds, status: 'refused', words: /: time slot held by a tournament being created/ },
    { name: 'calendar unread, nothing owed (a note)', s: () => world(false), cal: fails, status: 'dry_run' },
    { name: 'calendar unread, worn (the schedule rule)', s: () => world(true), cal: fails, status: 'refused', words: /: the schedule would wear the squad down/ },
    { name: 'free start, nothing owed', s: () => world(false), cal: free, status: 'dry_run' },
    { name: 'free start, worn', s: () => world(true), cal: free, status: 'refused', words: /: the schedule would wear the squad down/ },
  ]
  for (const c of cases) {
    for (const k of CREATES) {
      const r = await run(c.s(), k.a, AT(), c.cal)
      assert.equal(r.status, c.status, `${c.name}, ${k.name}: ${r.summary}`)
      if (c.words) assert.match(r.summary, c.words, `${c.name}, ${k.name}: ${r.summary}`)
    }
  }
})

test('WEAR3-6 guard: a squad that owes nothing is named the very start it was named on 8e8f056 (R74A-1)', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() })
  try {
    const now = Date.now()
    const slots = [t950(), { id: 951, title: 'Later', start: now + 9 * DAY, end: now + 10 * DAY }]
    for (const k of CREATES) {
      for (const at of [AT(), now + 9.5 * DAY]) {
        const r = await run(world(false, slots), k.a, at)
        // From the floor of a public create since CREATE-96 (22 Dec 2026): registration open 96 hours, closing 60 minutes
        // before the start; it was 3 days (ORG-3).
        const before = firstFreeStart(slots, k.a.format, k.a.max_teams, false, now, PUBLIC_DEADLINE_MIN_MS + 60 * MIN + nextPlanLeadMs(TEST_SETTINGS), CREATE_START_MAX_MS)
        assert.equal(named(r.summary), before, `${k.name} at ${minute(at)}: ${r.summary}`)
        assert.doesNotMatch(r.summary, /schedule rule/, r.summary)
      }
    }
  } finally {
    mock.timers.reset()
  }
})
