// A-2 of the Tier 5 plan (2026-12-12, section 5.9 "Fair play at scale"; "Not built tonight" item 4 of the night's
// choices): when FoxLeague runs the agent, one host knows every agent team, and it must never use that. Each team plays
// as if it were alone: the self-hosted install's pooled casual results and formation record across one owner's agents
// become per team. A hosted team's plan sees its own casual test bench and its own casual games today, never another
// hosted team's; the league table (built from public matches only) leaves out the team itself, never "the owner's
// teams", so it neither hides nor marks the other agent teams.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostTick, loadMemory, type HostWorld } from '../../src/hosted/process.ts'
import { HostBackendClient } from '../../src/hosted/backend.ts'
import { HOSTED } from '../../src/hosted/constants.ts'
import { Store } from '../../src/store/db.ts'
import type { LeagueMatch } from '../../src/snapshot/formations.ts'
import type { Plan, PlanOutcome } from '../../src/strategist/strategist.ts'
import { ADDR, OTHER } from '../fixtures.ts'
import { BASE, SERVICE_TOKEN, fakeBackend, fakeChain, withFake, type FakeTeam } from './fake-backend.ts'

const NOW = new Date('2026-12-12T10:00:00Z')
const DAY = 86_400_000

/** One plan tick for `team` on `store`: the request the model was asked with. */
async function requestOf(team: FakeTeam, store: Store): Promise<string> {
  const fake = fakeBackend([team])
  const asked: string[] = []
  const w: HostWorld = {
    backend: new HostBackendClient({ baseUrl: BASE, serviceToken: SERVICE_TOKEN }),
    foxleagueUrl: BASE,
    chain: fakeChain,
    planner: {
      planFromRequest: async (request: string): Promise<{ plan: Plan; outcome: PlanOutcome }> => {
        asked.push(request)
        return { plan: { summary: 'ok', actions: [], rejected: [], usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0.001, servedBy: HOSTED.model }, stopReason: 'tool_use' }, outcome: 'plan' }
      },
    },
    store,
    memory: loadMemory(store),
    now: () => NOW,
    log: () => {},
  }
  w.memory.askedAt.delete(team.user_id)
  await withFake(fake, () => hostTick(w))
  assert.equal(asked.length, 1, `team ${team.user_id} was planned`)
  return asked[0]!
}

const casual = (i: number, mine: string) => ({ key: `casual-${i}`, at: new Date(Date.now() - DAY - i * 60_000).toISOString(), mine, theirs: 'AI', gf: 3, ga: 1, edge: 0, rivalUserId: null })

test('A2-14a a hosted team\'s casual test bench is its own: another hosted team\'s casual games never reach its plan', async () => {
  const store = new Store('', ':memory:')
  store.putCasualResults(1, [casual(1, '3-5-2'), casual(2, '3-5-2'), casual(3, '3-5-2')])
  const one = await requestOf({ user_id: 1, wallet: ADDR }, store)
  assert.match(one, /Casual test bench \(your casual games/)
  assert.match(one, /3-5-2/)
  const two = await requestOf({ user_id: 2, wallet: OTHER }, store)
  assert.match(two, /Casual test bench: no casual test played yet/)
  assert.doesNotMatch(two, /3-5-2 vs AI/)
  for (const r of [one, two]) assert.doesNotMatch(r, /every team your owner runs|your owner's teams/, 'a hosted team has no owner\'s fleet')
})

test('A2-14b the casual games today are the team\'s own starts', async () => {
  const store = new Store('', ':memory:')
  store.log({ agentIndex: 1, kind: 'play_match', status: 'confirmed', summary: 'play casual match: match #9 started (casual)' })
  store.log({ agentIndex: 1, kind: 'play_match', status: 'confirmed', summary: 'play casual match: match #10 started (casual)' })
  assert.match(await requestOf({ user_id: 1, wallet: ADDR }, store), /Casual games today: 2 /)
  assert.match(await requestOf({ user_id: 2, wallet: OTHER }, store), /Casual games today: 0 /)
})

/** Public matches of two teams, enough for the league table to show their pairing. */
function league(store: Store, home: number, away: number): void {
  for (let i = 0; i < 9; i++) {
    const m: LeagueMatch = { key: `m-${home}-${away}-${i}`, at: new Date(Date.now() - DAY - i * 3_600_000).toISOString(), kind: 'ranked', homeUserId: home, awayUserId: away, home: '4-4-2', away: '4-3-3', homeScore: 2, awayScore: 1, homeStrength: 100, awayStrength: 100, homeElo: 1200, awayElo: 1200 }
    store.putLeagueMatch(m)
  }
}

test('A2-14c the league table leaves out the team itself only: another agent team\'s public matches stay in it', async () => {
  const store = new Store('', ':memory:')
  league(store, 1, 3)
  // Team 1's own public matches are its own record, not the league's.
  assert.doesNotMatch(await requestOf({ user_id: 1, wallet: ADDR }, store), /League formation table/)
  // For team 2, team 1 is a team of the league like any other (no team is marked as an agent team).
  const two = await requestOf({ user_id: 2, wallet: OTHER }, store)
  assert.match(two, /League formation table \(.*your team left out.*: 9 matches between 2 teams/)
  // The store gives the table for any one team; the self-hosted call keeps leaving out the install's own teams.
  assert.equal(store.leagueFormations(new Set([2])).matches, 9)
  assert.equal(store.leagueFormations(new Set([1])).matches, 0)
})
