// SEC-41 (audit 2026-12-20): the sign-in lock and the password queue counted an IPv6 client as its /64 and nothing above
// it. One line or one rented server often owns a /56 or a /48 (65,536 networks of /64): 16 of them filled the 32 places
// of the queue, so the owner was answered "Busy", and each one brought 5 more guesses.

import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'
import { BoundedQueue, LoginThrottle } from '../../src/web/auth.ts'
import { webService } from '../audit-1116/web-helpers.ts'
import { behindNginx, noProxy, viaNginx } from './proxy-proof.ts'

/** An address in the n-th /64 of the attacker's /48. */
const attacker = (n: number) => `2001:db8:aa:${n.toString(16)}::1`
const OWNER = '2001:db8:1:2::1'

test('SEC-41: the owner signs in while one /48 floods the sign-in page from a new /64 each time', async () => {
  behindNginx() // a server install: nginx passes the visitor's address in X-Real-IP
  const { port, password, close } = await webService()
  // fetch holds back many connections to one host; every request here has its own.
  const signIn = (ip: string, pw: string) => new Promise<number>((resolve, reject) => {
    const body = `username=admin&password=${pw}`
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/login', agent: false, headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(body.length), ...viaNginx, 'x-real-ip': ip } }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode!))
    })
    req.on('error', reject)
    req.end(body)
  })
  try {
    let n = 0
    const flood: Promise<number>[] = []
    const burst = () => void flood.push(...Array.from({ length: 60 }, () => signIn(attacker(n++), 'a-wrong-guess')))
    burst()
    await Promise.race(flood) // the flood is being answered: the queue is as full as it gets
    const owner: number[] = []
    for (let i = 0; i < 3; i++) {
      burst()
      owner.push(await signIn(OWNER, password))
    }
    assert.deepEqual(owner, [303, 303, 303], `the owner, with the right password and from another network, was answered ${owner.join(', ')} during the flood`)
    const answers = await Promise.all(flood)
    const checked = answers.filter(s => s === 401).length
    assert.ok(checked <= 20, `${checked} of ${answers.length} guesses from one /48 were checked; at most 20 may be before its first pause`)
  } finally {
    noProxy()
    close()
  }
})

test('SEC-41: one /48 has 20 failures before its first pause, and the pause doubles, whatever /64 it comes from', () => {
  const t = new LoginThrottle()
  const now = 1_000_000
  for (let i = 0; i < 19; i++) t.recordFailure(attacker(i), now)
  assert.equal(t.check(attacker(500), now).ok, true, 'a few failures spread over a provider\'s network stop nobody else in it')
  t.recordFailure(attacker(19), now)
  assert.deepEqual(t.check(attacker(500), now), { ok: false, waitS: 30 }, 'a /64 that never failed is held back with its /48')
  assert.equal(t.check(attacker(500), now + 31).ok, true)
  t.recordFailure(attacker(500), now + 31)
  assert.equal(t.check(attacker(501), now + 31).waitS, 60)
  // Every other network signs in as before.
  for (const ip of [OWNER, '2001:db8:ab:1::1', '203.0.113.7']) assert.equal(t.check(ip, now + 31).ok, true, ip)
})

test('SEC-41: an owner in the same /48 as the flood is not shut out: after one sign-in their /64 answers for itself only', () => {
  const t = new LoginThrottle()
  const now = 1_000_000
  const home = attacker(0xbeef)
  t.recordSuccess(home)
  for (let i = 0; i < 40; i++) t.recordFailure(attacker(i), now)
  assert.equal(t.check(attacker(500), now).ok, false)
  assert.equal(t.check(home, now).ok, true, 'the network the owner signed in from')
  // The password asked again behind a session never waits for strangers: the kill switch is released with it.
  assert.equal(t.check(attacker(500), now, { global: false }).ok, true)
  // Its own wrong passwords still lock it.
  for (let i = 0; i < 5; i++) t.recordFailure(home, now)
  assert.equal(t.check(home, now).ok, false)
})

test('SEC-41: a right password clears the count of its /48, so an owner\'s mistypes over months never add up to a pause', () => {
  const t = new LoginThrottle()
  const now = 1_000_000
  for (let day = 0; day < 60; day++) {
    t.recordFailure(attacker(day), now + day * 86_400)
    assert.equal(t.check(attacker(day), now + day * 86_400).ok, true, `day ${day}`)
    t.recordSuccess(attacker(day))
  }
})

test('SEC-41: one /48 holds 4 of the 32 places of the password queue, an IPv4 address 2 as before', async () => {
  const q = new BoundedQueue()
  let free = () => {}
  const held = new Promise<void>(resolve => (free = resolve))
  const job = async () => (await held, 'done')
  const taken = [...Array.from({ length: 40 }, (_, i) => `2001:db8:aa:${i.toString(16)}::/64`), '203.0.113.7', '203.0.113.7', '203.0.113.7', '203.0.113.8', '2001:db8:1:2::/64'].map(key => q.run(job, key))
  free()
  const got = await Promise.all(taken)
  assert.equal(got.slice(0, 40).filter(r => r === 'done').length, 4)
  assert.deepEqual(got.slice(40), ['done', 'done', null, 'done', 'done'])
  assert.equal(await q.run(job, '2001:db8:aa:1::/64'), 'done', 'room again after the queue drains')
})
