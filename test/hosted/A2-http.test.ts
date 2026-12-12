// A-2 of the Tier 5 plan (2026-12-12, section 5.8, the golden rule): the hosted agent reads FoxLeague only through
// its documented routes, the ones the app reads and the reveal pin checks, and makes only the free moves its agent
// token allows. Its HTTP client refuses every path off its list and every /api/admin path before anything is sent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { API_ROUTES } from '../../src/foxleague/api-routes.ts'
import { HOSTED_ROUTES, HostedApi, HostedRouteRefused } from '../../src/hosted/api.ts'

const ADDRESS = 'erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th'

/** A client whose requests are kept and answered with FoxLeague's envelope. */
function client(answer: (url: string) => Response = () => Response.json({ success: true, data: { ok: 1 } })): { api: HostedApi; sent: { url: string; init: RequestInit }[] } {
  const sent: { url: string; init: RequestInit }[] = []
  const api = new HostedApi({
    baseUrl: 'https://foxleague.test',
    token: () => 'agent-token',
    fetch: async (url, init) => {
      sent.push({ url: String(url), init: init ?? {} })
      return answer(String(url))
    },
  })
  return { api, sent }
}

test('A2-3a the list holds documented routes only: no admin route, no payment, no login with a wallet', () => {
  for (const r of HOSTED_ROUTES) assert.ok((API_ROUTES as readonly string[]).includes(r), `${r} is one of FoxLeague's documented routes the agent calls`)
  for (const r of HOSTED_ROUTES) assert.doesNotMatch(r, /\/admin/i)
  const money = ['POST /api/auth/verify', 'POST /api/shop/confirm', 'POST /api/shop/ranked-ticket', 'POST /api/shop/medicine', 'POST /api/sync/confirm', 'GET /api/sync/prepare', 'POST /api/onboarding/relay', 'POST /api/fusion/prepare', 'POST /api/fusion/confirm', 'POST /api/register', 'POST /api/tournaments/create', 'POST /api/tournaments/organizer-fee/quote', 'POST /api/teams/badge', 'POST /api/onboarding/generate-badge']
  for (const r of money) assert.ok(!(HOSTED_ROUTES as readonly string[]).includes(r), `${r} is not the hosted agent's`)
})

test('A2-3b every /api/admin path and every path off the list is refused before anything is sent', async () => {
  const { api, sent } = client()
  const refused: [string, string][] = [
    ['GET', '/api/admin/users'],
    ['GET', '/api/admin'],
    ['POST', '/api/Admin/events'],
    ['GET', '/api/tournaments/1/../../admin/users'],
    ['GET', '/api/%61dmin/users'],
    ['GET', '/api//admin/users'],
    ['GET', '/api/tournaments/1/%2e%2e/%2e%2e/admin'],
    ['GET', 'https://evil.test/api/config'],
    ['GET', '//evil.test/api/config'],
    ['GET', '/api/config#/api/admin'],
    ['GET', '/api/config\\..\\admin'],
    ['POST', '/api/shop/confirm'],
    ['POST', '/api/onboarding/relay'],
    ['POST', '/api/auth/verify'],
    ['GET', '/api/teams/lineup'],
    ['DELETE', '/api/tournaments/5'],
    ['GET', '/api/tournaments/abc'],
    ['GET', '/api/tournaments/5/'],
    ['GET', `/api/users/${ADDRESS}x`],
    ['GET', '/api/users/not-an-address'],
    ['GET', '/api/tournaments?status=open&next=/api/admin'],
    ['GET', '/api/tournaments?a=%2Fapi%2Fadmin'],
    ['GET', '/api/config/'],
    ['GET', 'api/config'],
  ]
  for (const [method, path] of refused) {
    await assert.rejects(api.request(method, path), (e: unknown) => e instanceof HostedRouteRefused, `${method} ${path}`)
  }
  // An admin path is refused as one by name, whatever the list holds.
  for (const path of ['/api/admin/users', '/api/Admin/events', '/api/tournaments/1/../../admin/users', '/api/tournaments?next=admin']) {
    await assert.rejects(api.request('GET', path), /an admin path is never the hosted agent's/, path)
  }
  assert.equal(sent.length, 0, 'nothing was sent')
})

test('A2-3c a listed route goes to FoxLeague with the agent token, and a redirect is never followed', async () => {
  const { api, sent } = client()
  assert.deepEqual(await api.request('GET', '/api/shop/status'), { ok: 1 })
  await api.request('GET', `/api/teams/${ADDRESS}`)
  await api.request('GET', '/api/tournaments?status=open&limit=50')
  await api.request('POST', '/api/teams/lineup', { lineup: [1, 2, 3], substitutes: [] })
  await api.request('POST', '/api/tournaments/4122/leave')
  assert.deepEqual(sent.map(s => s.url), ['https://foxleague.test/api/shop/status', `https://foxleague.test/api/teams/${ADDRESS}`, 'https://foxleague.test/api/tournaments?status=open&limit=50', 'https://foxleague.test/api/teams/lineup', 'https://foxleague.test/api/tournaments/4122/leave'])
  for (const s of sent) {
    assert.equal((s.init.headers as Record<string, string>).authorization, 'Bearer agent-token')
    assert.equal(s.init.redirect, 'error', 'a redirect could lead off the list')
  }
  assert.equal(sent[3]!.init.method, 'POST')
  assert.equal(sent[3]!.init.body, JSON.stringify({ lineup: [1, 2, 3], substitutes: [] }))
})

test('A2-3d a refusal in FoxLeague\'s envelope and an answer that is not its envelope are errors, never data', async () => {
  const refusing = client(() => Response.json({ success: false, error: 'Servers are busy', code: 'busy' }))
  await assert.rejects(refusing.api.request('POST', '/api/matches/play', { match_type: 'casual' }), /Servers are busy/)
  const odd = client(() => new Response('<html>gateway</html>', { status: 502 }))
  await assert.rejects(odd.api.request('GET', '/api/config'), /unexpected answer/)
  const unauthorised = client(() => new Response('Unauthorized', { status: 401 }))
  await assert.rejects(unauthorised.api.request('GET', '/api/tournaments/my'), /agent token refused/)
})

test('A2-3e the base must be FoxLeague over https, or http on a name of the internal network', () => {
  assert.throws(() => new HostedApi({ baseUrl: 'ftp://foxleague.test', token: () => 't' }), /base/)
  assert.throws(() => new HostedApi({ baseUrl: 'https://foxleague.test/api', token: () => 't' }), /base/)
  assert.throws(() => new HostedApi({ baseUrl: 'https://user:pw@foxleague.test', token: () => 't' }), /base/)
  assert.ok(new HostedApi({ baseUrl: 'http://backend:8080', token: () => 't' }))
  assert.ok(new HostedApi({ baseUrl: 'https://foxleague.ai', token: () => 't' }))
})

test('A2-3f GET /api/config, the one route FoxLeague answers without its envelope, gives its body; a failed status is no answer', async () => {
  const settings = { registration_fee_wei: '5000000000000000000000', sync_cost_foxsy: 10 }
  const ok = client(() => Response.json(settings))
  assert.deepEqual(await ok.api.request('GET', '/api/config'), settings)
  const failed = client(() => Response.json({ error: 'down' }, { status: 503 }))
  await assert.rejects(failed.api.request('GET', '/api/config'), /unexpected answer/)
  // Every other route keeps the envelope.
  const bare = client(() => Response.json(settings))
  await assert.rejects(bare.api.request('GET', '/api/shop/status'), /unexpected answer/)
})
