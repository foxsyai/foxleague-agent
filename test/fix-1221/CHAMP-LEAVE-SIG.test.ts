// CHAMP-LEAVE-SIG (medium; FoxLeague #931, fa0a908c0, live on mainnet 21 Dec 2026; the owner, 21 Dec: "the agent signs
// its own Champions leave"): POST /api/tournaments/{id}/leave of an invitation tournament (Champions FoxLeague) needs a
// body {code, signature}, the code from POST /api/auth/action-challenge {action: "champions-leave", target: "<id>"}
// (a session; 10 a minute per wallet) and its text exactly "Give up my seat in Champions FoxLeague tournament {id} at
// {site}. Only sign this on {site} or in the FoxLeague app. Chain: {chain}. Code: {code}. Issued: {time}."
// (auth_codes.rs action_text). Without it FoxLeague answers ACTION_SIGNATURE_NEEDED, so the leave the owner orders
// through the agent (dashboard Leave, Telegram /do) was refused. A plain tournament's leave takes no body.
//
// Who may leave is unchanged (LK-ALL since 2 Dec: the agent never leaves a Champions seat by itself, the owner may).
// For a Champions seat the agent asks the code of exactly that action and tournament, signs the text only when it
// names exactly that tournament, its site, its chain and the code. It posts both with the leave. It never asks for
// a decline and never signs a decline, an account delete, an administrator text or a sign-in text in this path.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FoxLeague } from '../../src/foxleague/api.ts'
import type { TournamentDetail } from '../../src/foxleague/types.ts'
import { championsLeaveCode, dryWallet, liveWallet, setup, signCode, signInCode, snapshot, tournament, withLive } from '../fixtures.ts'

const H = 3600_000
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ok = (data: unknown) => json({ success: true, data })

/**
 * A fake FoxLeague at https://foxleague.test with a sign-in that works: `code(body)` answers POST
 * /api/auth/action-challenge. Leaves tournament `id`, a Champions seat when `champions`.
 */
async function leave(id: number, champions: boolean, code: (body: unknown) => unknown = () => ok(championsLeaveCode(id))) {
  const asked: { route: string; body: unknown }[] = []
  const signed: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
    asked.push({ route: `${init?.method ?? 'GET'} ${u.pathname}`, body })
    if (u.pathname === '/api/auth/challenge') return ok(signInCode())
    if (u.pathname === '/api/auth/verify') return ok({ token: 't1' })
    if (u.pathname === '/api/auth/action-challenge') return code(body) as Response
    if (u.pathname === `/api/tournaments/${id}/leave`) return ok({ message: 'You have left the tournament.' })
    return json({ success: false, error: 'not in this test' })
  }) as typeof fetch
  try {
    const fox = new FoxLeague('https://foxleague.test', 50)
    const wallet = { ...liveWallet, signMessage: (m: string) => (signed.push(m), `sig${signed.length}`) }
    const call = fox.leaveTournament as (w: typeof wallet, id: number, o?: { champions?: boolean }) => Promise<unknown>
    const error = await call.call(fox, wallet, id, champions ? { champions: true } : undefined).then(() => null, (err: unknown) => err as Error)
    return { asked, signed: signed.slice(1), error, routes: asked.map(a => a.route), leaves: asked.filter(a => a.route === `POST /api/tournaments/${id}/leave`) }
  } finally {
    globalThis.fetch = real
  }
}

test('CHAMP-LEAVE-SIG the leave of a Champions FoxLeague seat asks the code of exactly that leave, signs its text and posts both', async () => {
  const issued = championsLeaveCode(4122)
  const r = await leave(4122, true, () => ok(issued))
  assert.equal(r.error, null, String(r.error))
  assert.deepEqual(r.asked.filter(a => a.route === 'POST /api/auth/action-challenge').map(a => a.body), [{ action: 'champions-leave', target: '4122' }])
  assert.deepEqual(r.signed, [issued.message], 'after the sign-in, the leave\'s text and nothing else')
  assert.deepEqual(r.leaves.map(l => l.body), [{ code: issued.code, signature: 'sig2' }])
})

test('CHAMP-LEAVE-SIG the leave of a plain tournament asks no code, signs nothing and posts no body', async () => {
  const r = await leave(300, false)
  assert.equal(r.error, null, String(r.error))
  assert.ok(!r.routes.includes('POST /api/auth/action-challenge'))
  assert.deepEqual(r.signed, [])
  assert.deepEqual(r.leaves.map(l => l.body), [undefined])
})

test('CHAMP-LEAVE-SIG a text that is not the leave of exactly that tournament on this site, chain and code is never signed and nothing is left', async () => {
  const good = championsLeaveCode(4122)
  const other = championsLeaveCode(4122)
  const variants: [string, unknown][] = [
    ['the leave of another tournament', championsLeaveCode(412)],
    ['the leave of a tournament whose id starts like ours', championsLeaveCode(41220)],
    ['the decline of the same tournament', signCode('Decline my invitation to Champions FoxLeague tournament 4122 at foxleague.test.')],
    ['an account delete', signCode('Delete my FoxLeague account at foxleague.test.')],
    ['an administrator grant', signCode('Make erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th a FoxLeague administrator at foxleague.test.')],
    ['a sign-in text', signInCode()],
    ['another site', championsLeaveCode(4122, 'foxleague.ai')],
    ['another chain', championsLeaveCode(4122, 'foxleague.test', 'D')],
    ['the code of another text', { ...good, message: other.message }],
    ['a second line', { ...good, message: `${good.message}\nDelete my FoxLeague account at foxleague.test.` }],
    ['a character that is not plain ASCII', { ...good, message: good.message.replace('Champions', 'Champi\u043ens') }],
  ]
  for (const [what, answer] of variants) {
    const r = await leave(4122, true, () => ok(answer))
    assert.deepEqual(r.signed, [], `${what}: nothing signed`)
    assert.deepEqual(r.leaves, [], `${what}: no leave sent`)
    assert.ok(r.error, what)
  }
  const refused = await leave(4122, true, () => json({ success: false, error: 'Too many confirmation codes asked for this wallet. Try again in a minute.' }, 429))
  assert.deepEqual([refused.signed, refused.leaves], [[], []], 'no code: nothing signed, no leave sent')
  assert.ok(refused.error)
})

// ---- the executor ----

const lk = (more: Record<string, unknown> = {}) => tournament(3001, { format: 'league_knockout', max_teams: 36, min_teams: 24, entry_fee_foxsy: 2000, deadline: new Date(Date.now() + 48 * H).toISOString(), ...more }, [{ user_id: 100 }]) as TournamentDetail
const plain = () => tournament(300, {}, [{ user_id: 100 }]) as TournamentDetail
type LeaveOptions = { champions?: boolean; beforeSign?: () => void }

test('CHAMP-LEAVE-SIG the owner\'s leave of a Champions FoxLeague seat goes out signed; a plain seat\'s leave asks for nothing', async () => {
  for (const [detail, champions] of [[lk(), true], [plain(), false]] as const) {
    const calls: { id: number; champions: boolean }[] = []
    const m = setup({ fox: { tournament: async () => detail, leaveTournament: async (_w: unknown, id: number, o?: LeaveOptions) => (calls.push({ id, champions: o?.champions === true }), { message: 'You have left the tournament.' }) } })
    await withLive(m.store, async () => {
      const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: detail.tournament.id }, reason: 'owner (web UI, admin)', byOwner: true }])
      assert.equal(r!.status, 'confirmed', r!.summary)
    })
    assert.deepEqual(calls, [{ id: detail.tournament.id, champions }], detail.tournament.format)
  }
})

test('CHAMP-LEAVE-SIG the agent\'s own leave of a Champions seat is still refused before anything is asked (LK-ALL); a dry run asks for nothing', async () => {
  let asked = 0
  const m = setup({ fox: { tournament: async () => lk(), leaveTournament: async () => (asked++, { message: 'You have left the tournament.' }) } })
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: 3001 }, reason: 'the plan' }])
    assert.equal(r!.status, 'refused', r!.summary)
    assert.match(r!.summary, /only the owner leaves one/)
  })
  // dryWallet fails the test on any signature.
  const [d] = await m.exec.run(m.agent(), dryWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: 3001 }, reason: 'owner (web UI, admin)', byOwner: true }])
  assert.equal(d!.status, 'dry_run', d!.summary)
  assert.equal(asked, 0)
})

test('CHAMP-LEAVE-SIG the kill switch turned on while the code is asked stops the signature; a pause alone does not stop the owner', async () => {
  let signedAfterStop = false
  const m = setup({
    fox: {
      tournament: async () => lk(),
      leaveTournament: async (_w: unknown, _id: number, o?: LeaveOptions) => {
        m.store.setKillSwitch(true)
        o?.beforeSign?.()
        signedAfterStop = true
        return { message: 'You have left the tournament.' }
      },
    },
  })
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: 3001 }, reason: 'owner (web UI, admin)', byOwner: true }])
    assert.notEqual(r!.status, 'confirmed', r!.summary)
    assert.match(r!.summary, /kill switch/)
  })
  assert.equal(signedAfterStop, false)

  let signed = 0
  const p = setup({ fox: { tournament: async () => lk(), leaveTournament: async (_w: unknown, _id: number, o?: LeaveOptions) => (o?.beforeSign?.(), signed++, { message: 'You have left the tournament.' }) } })
  p.store.setPaused(0, true)
  await withLive(p.store, async () => {
    const [r] = await p.exec.run(p.agent(), liveWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: 3001 }, reason: 'owner (web UI, admin)', byOwner: true }])
    assert.equal(r!.status, 'confirmed', r!.summary)
  })
  assert.equal(signed, 1)
})

test('CHAMP-LEAVE-SIG a refused code or signature changes nothing: the entry keeps counting and nothing is credited', async () => {
  const m = setup({ fox: { tournament: async () => lk(), leaveTournament: async () => { throw new Error('the text FoxLeague asks to sign is not the leave of T3001: nothing signed') } } })
  // The seat's entry as the join booked it.
  m.store.recordSpend({ agentIndex: 0, at: new Date(), gameDay: '2026-12-21', category: 'play', action: 'join:3001', foxsyAtomic: 2000n * 10n ** 18n, egldAtomic: 0n, usd: 4.5, txHash: 'joinhash', dryRun: false })
  const before = m.store.openSpend(0, 'join:3001', false).length
  await withLive(m.store, async () => {
    const [r] = await m.exec.run(m.agent(), liveWallet, snapshot(), [{ action: { type: 'leave_tournament', tournament_id: 3001 }, reason: 'owner (web UI, admin)', byOwner: true }])
    assert.equal(r!.status, 'error', r!.summary)
    assert.match(r!.summary, /nothing signed/)
  })
  assert.equal(m.store.openSpend(0, 'join:3001', false).length, before, 'the entry still counts')
  assert.equal(before, 1)
})
