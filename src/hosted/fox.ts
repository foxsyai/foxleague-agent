// The FoxLeague client of a team FoxLeague hosts (plan of 2026-12-12, sections 5.1 and 5.2): the same client every
// snapshot uses (src/foxleague/api.ts), with the team's agent token instead of a wallet's login and every call checked
// against the hosted route list (api.ts checkRoute) before it is sent; a redirect is never followed. The team's wallet
// is its address and shard only: asked to sign anything, it throws. Nothing here holds a key.

import { Address, AddressComputer } from '@multiversx/sdk-core'
import type { AgentWallet } from '../wallet/wallet.ts'
import { FoxLeague } from '../foxleague/api.ts'
import { checkRoute } from './api.ts'

/**
 * A FoxLeague client for hosted teams: the token comes from FoxLeague's backend, per team or for the call. `shared`:
 * the public reads of one host tick, made once for every team of it.
 */
export function hostedFoxLeague(o: { baseUrl: string; token: () => string | Promise<string>; rps?: number; shared?: Map<string, Promise<unknown>> }): FoxLeague {
  return new FoxLeague(o.baseUrl, o.rps ?? 5, { token: o.token, guard: checkRoute, ...(o.shared ? { shared: o.shared } : {}) })
}

const addresses = new AddressComputer()

/** The shard of a MultiversX address (its public key alone says it). */
export function shardOfAddress(bech32: string): number {
  return addresses.getShardOfAddress(Address.newFromBech32(bech32))
}

/** A hosted team's wallet as the snapshot and the rules read it: an address that cannot sign. */
export function teamWallet(address: string, shard: number = shardOfAddress(address)): AgentWallet {
  const refuse = (): never => {
    throw new Error('a team FoxLeague hosts signs nothing: its owner signs in the browser')
  }
  return { index: 0, address, pubkeyHex: '', shard, signTransaction: refuse, signMessage: refuse }
}
