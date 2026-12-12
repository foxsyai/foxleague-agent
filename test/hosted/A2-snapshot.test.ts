// A-2 of the Tier 5 plan (2026-12-12, sections 5.1 and 5.2): a hosted team's snapshot is read with its agent token,
// never a wallet's login. The FoxLeague client every snapshot uses (src/foxleague/api.ts) takes the token and the
// hosted route list (checkRoute) as options: each call it makes is checked before it is sent, a redirect is never
// followed, and the team's wallet is an address that cannot sign.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkRoute, HostedRouteRefused } from '../../src/hosted/api.ts'
import { hostedFoxLeague, teamWallet } from '../../src/hosted/fox.ts'
import { takeSnapshot } from '../../src/snapshot/snapshot.ts'
import { ADDR, snapshot } from '../fixtures.ts'

/** FoxLeague's answers by route, in its envelope (GET /api/config without it). */
function answer(url: URL): unknown {
  const s = snapshot()
  const path = url.pathname
  if (path === '/api/config') return s.config
  const ok = (data: unknown) => ({ success: true, data })
  if (path.startsWith('/api/users/')) return ok(s.profile)
  if (path.startsWith('/api/teams/') && path !== '/api/teams/best-xi-ovr') return ok(s.team)
  if (path.startsWith('/api/players/')) return ok([])
  if (path === '/api/tournaments' || path === '/api/marketplace/listings' || path === '/api/marketplace/floor-prices' || path === '/api/marketplace/recent-sales' || path === '/api/matches/history') return ok([])
  if (path === '/api/leaderboard') return ok({ users: [s.profile], total: 1, limit: 200, offset: 0 })
  if (path === '/api/tournaments/my') return ok({ active: [], completed: [] })
  if (path === '/api/tournaments/upcoming-matches') return ok({ lead_minutes: 30, my_team_name: 'Agent', matches: [] })
  if (path === '/api/notifications/challenges-for-me' || path === '/api/tournaments/invitations') return ok([])
  if (path === '/api/matches/active') return ok(null)
  if (path === '/api/matches/daily-allowance') return ok({ today_count: 0, daily_limit: 5, reset_hour_utc: 14 })
  if (path === '/api/shop/status') return ok((s.auth as { shop: unknown }).shop)
  if (path === '/api/teams/best-xi-ovr') return ok({ best_xi_ovr: 40 })
  return ok(null)
}

/** Runs `fn` with fetch answering as FoxLeague, every request kept. */
async function withFoxLeague<T>(fn: () => Promise<T>): Promise<{ result: T; sent: { method: string; url: URL; headers: Record<string, string>; redirect?: string }[] }> {
  const sent: { method: string; url: URL; headers: Record<string, string>; redirect?: string }[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    sent.push({ method: init?.method ?? 'GET', url, headers: (init?.headers ?? {}) as Record<string, string>, redirect: init?.redirect })
    return Response.json(answer(url))
  }) as typeof fetch
  try {
    return { result: await fn(), sent }
  } finally {
    globalThis.fetch = real
  }
}

const chain = { account: async () => ({ nonce: 1, balance: 10n ** 19n }), esdts: async () => [], egldUsd: async () => 4.5, query: async () => { throw new Error('no pool in this test') } } as never

test('A2-8a a hosted snapshot is read with the agent token: every call on the list, none a wallet login, no redirect followed', async () => {
  const fox = hostedFoxLeague({ baseUrl: 'https://foxleague.test', token: () => 'agent-token' })
  const { result: s, sent } = await withFoxLeague(() => takeSnapshot({ chain, fox }, { wallet: teamWallet(ADDR, 1) }, new Date()))
  assert.ok(sent.length >= 10, `${sent.length} calls`)
  for (const r of sent) {
    assert.doesNotThrow(() => checkRoute(r.method, `${r.url.pathname}${r.url.search}`), `${r.method} ${r.url.pathname}${r.url.search}`)
    assert.equal(r.redirect, 'error', `${r.url.pathname}: a redirect could lead off the list`)
  }
  assert.ok(!sent.some(r => r.url.pathname === '/api/auth/verify'), 'no wallet login')
  const authed = sent.filter(r => r.headers.authorization)
  assert.ok(authed.length > 0, 'the team\'s own reads carry a token')
  for (const r of authed) assert.equal(r.headers.authorization, 'Bearer agent-token')
  assert.ok(s.config, 'the game settings were read')
  assert.equal(s.profile?.id, 100)
})

test('A2-8b the team\'s wallet in hosted mode is an address that cannot sign', () => {
  const w = teamWallet(ADDR, 1)
  assert.equal(w.address, ADDR)
  assert.throws(() => w.signMessage('foxleague:chain=1:auth-1'), /a team FoxLeague hosts signs nothing/)
  assert.throws(() => w.signTransaction({} as never), /a team FoxLeague hosts signs nothing/)
})

test('A2-8c a call off the list through the hosted client is refused before it is sent', async () => {
  const fox = hostedFoxLeague({ baseUrl: 'https://foxleague.test', token: () => 'agent-token' })
  const w = teamWallet(ADDR, 1)
  const { sent } = await withFoxLeague(async () => {
    await assert.rejects(fox.shopConfirm(w, { tx_hash: 'a'.repeat(64), product: 'condition_recovery' }), (e: unknown) => e instanceof HostedRouteRefused)
    await assert.rejects(fox.relay(w, {}), (e: unknown) => e instanceof HostedRouteRefused)
    await assert.rejects(fox.syncPrepare(w), (e: unknown) => e instanceof HostedRouteRefused)
  })
  assert.equal(sent.length, 0)
})

test('A2-8d the hosted route check takes the queries the client sends: an encoded time, a list of nonces', () => {
  assert.doesNotThrow(() => checkRoute('GET', '/api/tournaments/availability?format=round_robin&teams=3&from=2026-12-12T10%3A00%3A00.000Z'))
  assert.doesNotThrow(() => checkRoute('GET', '/api/fusion/can-fuse?nonces=11,12,13'))
  assert.throws(() => checkRoute('GET', '/api/tournaments?a=%2Fapi%2Fadmin'), /admin/)
  assert.throws(() => checkRoute('GET', '/api/tournaments?a=%2F%2E%2E'), HostedRouteRefused)
  assert.throws(() => checkRoute('GET', '/api/tournaments?a=%zz'), HostedRouteRefused)
})
