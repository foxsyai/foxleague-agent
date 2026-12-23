// Transaction builders: receiver, data field, value, gas and version exactly as the FoxLeague web
// app signs them (docs/FOXLEAGUE-INTEGRATION.md 1.4, 1.7, 4.4, 5, 7.2, 10.4, 10.7, 12.1).

import { Address, Transaction } from '@multiversx/sdk-core'
import { GAS, MAINNET } from '../config.ts'
import type { PlainTx } from '../chain/gateway.ts'
import { RARITY_CAP, STATS, type FusionPrepared, type Rarity } from '../foxleague/types.ts'
import { hexOfString, numberToHex, u64Hex, wholeToAtomic } from '../util/encoding.ts'
import { composeTasksEgldToFoxsyData, swapWegldToFoxsyData } from '../chain/xexchange.ts'

export interface TxSpec {
  /** Short label for logs. */
  label: string
  receiver: string
  value: bigint
  data: string
  gasLimit: bigint
  version: 1 | 2
  /** Relayed v3: the relayer address (registration only). */
  relayer?: string
}

export function buildTransaction(spec: TxSpec, sender: string, nonce: number): Transaction {
  return new Transaction({
    sender: Address.newFromBech32(sender),
    receiver: Address.newFromBech32(spec.receiver),
    value: spec.value,
    data: Buffer.from(spec.data, 'utf8'),
    gasLimit: spec.gasLimit,
    gasPrice: MAINNET.gasPrice,
    chainID: MAINNET.chainId,
    nonce: BigInt(nonce),
    version: spec.version,
    ...(spec.relayer ? { relayer: Address.newFromBech32(spec.relayer) } : {}),
  })
}

/** Gateway JSON for send/simulate. An unsigned transaction carries a zero signature (simulation only). */
export function toPlain(tx: Transaction): PlainTx {
  const plain: PlainTx = {
    nonce: Number(tx.nonce),
    value: tx.value.toString(),
    receiver: tx.receiver.toBech32(),
    sender: tx.sender.toBech32(),
    gasPrice: Number(tx.gasPrice),
    gasLimit: Number(tx.gasLimit),
    chainID: tx.chainID,
    version: tx.version,
    signature: tx.signature.length ? Buffer.from(tx.signature).toString('hex') : '0'.repeat(128),
  }
  if (tx.data.length) plain.data = Buffer.from(tx.data).toString('base64')
  if (tx.options) plain.options = tx.options
  if (!tx.relayer.isEmpty()) {
    plain.relayer = tx.relayer.toBech32()
    plain.relayerSignature = tx.relayerSignature.length ? Buffer.from(tx.relayerSignature).toString('hex') : '0'.repeat(128)
  }
  return plain
}

/**
 * Upper bound of the fee in EGLD atomic units: the move-balance part at the full gas price and the
 * rest of the limit at the protocol's 1/100 price modifier (mainnet network config).
 */
export function maxFeeAtomic(spec: TxSpec): bigint {
  if (spec.relayer) return 0n // relayed: the relayer pays
  const moveBalance = 50_000n + 1_500n * BigInt(Buffer.byteLength(spec.data, 'utf8'))
  const processing = spec.gasLimit > moveBalance ? spec.gasLimit - moveBalance : 0n
  return moveBalance * MAINNET.gasPrice + (processing * MAINNET.gasPrice) / 100n
}

// ---- builders ----

const FOXSY_HEX = hexOfString(MAINNET.foxsyToken)
const FXLP_HEX = hexOfString(MAINNET.playerCollection)

export function shopPayTx(amountAtomic: bigint): TxSpec {
  return {
    label: 'shopPay',
    receiver: MAINNET.playersContract,
    value: 0n,
    data: `ESDTTransfer@${FOXSY_HEX}@${numberToHex(amountAtomic)}@${hexOfString('shopPay')}`,
    gasLimit: GAS.shopPay,
    version: 1,
  }
}

export function joinTournamentTx(scTournamentId: number, feeAtomic: bigint): TxSpec {
  return {
    label: 'joinTournament',
    receiver: MAINNET.tournamentsContract,
    value: 0n,
    data: `ESDTTransfer@${FOXSY_HEX}@${numberToHex(feeAtomic)}@${hexOfString('joinTournament')}@${u64Hex(scTournamentId)}`,
    gasLimit: GAS.joinTournament,
    version: 2,
  }
}

export function claimRefundTx(scTournamentId: number): TxSpec {
  return {
    label: 'claimRefund',
    receiver: MAINNET.tournamentsContract,
    value: 0n,
    data: `${hexOfString('claimRefund')}@${u64Hex(scTournamentId)}`,
    gasLimit: GAS.claimRefund,
    version: 2,
  }
}

/** Relayed v3 registration; the relayer is the served relayer on the agent's shard. */
export function registerAndPayTx(feeAtomic: bigint, relayer: string | undefined, relayCeiling: number | undefined): TxSpec {
  const ceiling = relayCeiling && Number.isSafeInteger(relayCeiling) && relayCeiling > 0 ? BigInt(relayCeiling) : undefined
  const gasLimit = ceiling === undefined ? GAS.registerAndPayLegacy : ceiling < GAS.registerAndPayMax ? ceiling : GAS.registerAndPayMax
  return {
    label: 'registerAndPay',
    receiver: MAINNET.playersContract,
    value: 0n,
    data: `ESDTTransfer@${FOXSY_HEX}@${numberToHex(feeAtomic)}@${hexOfString('registerAndPay')}`,
    gasLimit,
    version: 2,
    ...(relayer ? { relayer } : {}),
  }
}

/** EGLD path swap: value = maxIn EGLD, at least `foxsyOut` FOXSY comes back (surplus included). */
export function swapEgldTx(foxsyOut: bigint, maxInAtomic: bigint): TxSpec {
  return {
    label: 'composeTasks swap',
    receiver: MAINNET.composableTasks,
    value: maxInAtomic,
    data: composeTasksEgldToFoxsyData(foxsyOut),
    gasLimit: GAS.swapEgldPath,
    version: 2,
  }
}

/** WEGLD path swap: at most `maxIn` WEGLD goes to the pair, exactly `foxsyOut` FOXSY comes back with the unused WEGLD. */
export function swapWegldTx(foxsyOut: bigint, maxInAtomic: bigint): TxSpec {
  return {
    label: 'pair swap (WEGLD)',
    receiver: MAINNET.foxsyWegldPair,
    value: 0n,
    data: swapWegldToFoxsyData(foxsyOut, maxInAtomic),
    gasLimit: GAS.swapWegldPath,
    version: 2,
  }
}

const PLAYERS_HEX = Address.newFromBech32(MAINNET.playersContract).toHex()

export interface SyncPrep {
  sc_call_data: string
  receiver: string
  gas_limit: number
  foxsy_cost?: string
  nonces: number[]
}

/**
 * The most hex characters of one card's encoded attributes (500 bytes), in a sync as in a fusionMint. FoxLeague does not
 * document their length: its own test card takes 41 bytes with a name of 7 characters, so this is an assumed margin.
 */
const MAX_ATTRS_HEX = 1_000

/**
 * Sync: the data field comes whole from /api/sync/prepare. Its `receiver` names the players contract
 * the MultiESDTNFTTransfer inside targets (sync.rs:83-84); the transaction itself goes from the agent to
 * the agent (Squad.tsx:246-256). The payload is decoded and signed only if it is exactly a sync: one
 * FOXSY transfer of the per-card fee times the cards, the listed cards once each, syncMyStats, and a
 * gas limit within the backend's formula with 2M to spare. The backend serves min(18M + 3M per card + 2M per card
 * below 10%, 600M) (sync.rs `sync_gas_limit`; an 18M base since the fusionMint upgrade of 2026-11-13, 15M before). The
 * 2M pays the move of a card to FoxLeague's 10% royalty, which the upgraded players contract makes during a sync once
 * its owner switch is on and without which it refuses the sync. A failed switch read counts as on and a card with no
 * royalty read as below 10%, so any number of the cards may be counted: the cap counts them all, min(18M + 5M per card,
 * 600M) + 2M (ROY-1). Every byte is paid at the full gas price, so no part is longer than its
 * place takes and nothing follows the last one (SEC-20): after syncMyStats a timestamp, a 64-byte signature and for each
 * card its nonce and attributes (docs 7.1). A field cut short is left to the contract, which refuses it. Returns the
 * FOXSY it pays.
 */
export function syncTx(agentAddress: string, prep: SyncPrep, perCardFoxsy: number): { spec: TxSpec; foxsy: bigint } {
  if (prep.receiver !== MAINNET.playersContract) throw new Error(`sync payload targets ${prep.receiver}, not the players contract`)
  const parts = prep.sc_call_data.split('@')
  if (parts[0] !== 'MultiESDTNFTTransfer' || parts[1] !== PLAYERS_HEX) throw new Error('sync payload data does not target the players contract')
  /** A number of the transfer list: hex, at most 16 bytes; parseInt and BigInt below would read past any padding. */
  const num = (x: string | undefined) => /^[0-9a-f]{0,32}$/i.test(x ?? '')
  const n = prep.nonces.length
  if (!n || n > 200 || new Set(prep.nonces).size !== n) throw new Error('sync payload card list is empty, too long or repeated')
  if (!num(parts[2]) || parseInt(parts[2] ?? '', 16) !== n + 1) throw new Error('sync payload transfers something besides the FOXSY fee and the cards')
  if (parts[3] !== FOXSY_HEX || !/^0{0,32}$/.test(parts[4] ?? 'x')) throw new Error('sync payload does not pay in FOXSY first')
  if (!num(parts[5])) throw new Error('sync payload amount is not readable')
  const foxsy = BigInt(`0x${parts[5] || '0'}`)
  const expected = wholeToAtomic(perCardFoxsy) * BigInt(n)
  if (foxsy !== expected) throw new Error(`sync payload pays ${foxsy} atomic FOXSY, expected ${expected} (${perCardFoxsy} per card)`)
  if (prep.foxsy_cost !== undefined && BigInt(prep.foxsy_cost) !== foxsy) throw new Error('sync payload amount differs from the quoted cost')
  const listed = new Set(prep.nonces)
  for (let i = 0; i < n; i++) {
    const [token, nonceHex, amount] = parts.slice(6 + i * 3, 9 + i * 3)
    if (token !== FXLP_HEX || !num(nonceHex) || !num(amount) || parseInt(amount ?? '', 16) !== 1 || !listed.delete(parseInt(nonceHex ?? '', 16))) throw new Error('sync payload moves a card that is not in its list')
  }
  if (parts[6 + n * 3] !== hexOfString('syncMyStats')) throw new Error('sync payload calls another endpoint than syncMyStats')
  const [timestamp, signature, ...updates] = parts.slice(7 + n * 3)
  if (timestamp !== undefined && !/^[0-9a-f]{1,16}$/i.test(timestamp)) throw new Error('sync payload timestamp is longer than 8 bytes or not readable')
  if (signature !== undefined && !/^[0-9a-f]{128}$/i.test(signature)) throw new Error('sync payload signature is not 64 bytes')
  // One nonce and one attributes part for each card sent, each card once: a part more names no card left.
  const updated = new Set(prep.nonces)
  updates.forEach((x, i) => {
    if (i % 2 === 0 ? !/^[0-9a-f]{1,16}$/i.test(x) || !updated.delete(parseInt(x, 16)) : x.length > MAX_ATTRS_HEX || !/^([0-9a-f]{2})+$/i.test(x)) throw new Error('sync payload updates a card that is not in its list or carries unreadable attributes')
  })
  const maxGas = Math.min(18_000_000 + 5_000_000 * n, 600_000_000) + 2_000_000
  if (!Number.isInteger(prep.gas_limit) || prep.gas_limit <= 0 || prep.gas_limit > maxGas) throw new Error(`sync gas limit ${prep.gas_limit} is above ${maxGas}`)
  return { spec: { label: 'syncMyStats', receiver: agentAddress, value: 0n, data: prep.sc_call_data, gasLimit: BigInt(prep.gas_limit), version: 1 }, foxsy }
}

/** Relayer on the wallet's shard (Onboarding.tsx:801-816: s = b & 3, if s > 2 then b & 1). */
export function shardOfPubkeyLastByte(lastByte: number): number {
  const s = lastByte & 0b11
  return s > 2 ? lastByte & 0b01 : s
}

// ---- fusion and the marketplace (docs/FOXLEAGUE-INTEGRATION.md sections 13 and 14) ----


/**
 * Fusion (FusionTab.tsx:377-420): FOXSY first, then the three cards, to the players contract through
 * a MultiESDTNFTTransfer from the agent to the agent. position_choice picks which input's position the
 * output takes; portrait_choice is required and unused on chain.
 */
export function fusionTx(agentAddress: string, feeAtomic: bigint, nonces: number[], positionChoice: number): TxSpec {
  if (nonces.length !== 3 || positionChoice < 0 || positionChoice > 2) throw new Error('fusion takes 3 cards and a position choice 0..2')
  const cards = nonces.map(n => `@${FXLP_HEX}@${numberToHex(n)}@01`).join('')
  return {
    label: 'fusion',
    receiver: agentAddress,
    value: 0n,
    data: `MultiESDTNFTTransfer@${PLAYERS_HEX}@04@${FOXSY_HEX}@00@${numberToHex(feeAtomic)}${cards}@${hexOfString('fusion')}@${numberToHex(positionChoice)}@00`,
    gasLimit: GAS.fusion,
    version: 1,
  }
}

/**
 * The band a served fusionMint limit must sit in (FoxLeague's app, gasLimits.ts FUSION_MINT_GAS_FLOOR and _CEILING): at
 * least the heaviest measured call (24.3M), at most twice it, where MultiversX keeps the whole limit.
 */
export const FUSION_MINT_GAS = { floor: 24_300_000, ceiling: 48_600_000 } as const

/** The most and the least time a prepared fusion's signature may have left (FoxLeague signs for 10 minutes). */
const MINT_EXPIRY = { minLeftS: 120, maxAheadS: 20 * 60 } as const

const notPlanned = (why: string): never => {
  throw new Error(`FoxLeague's prepared fusion is not the fusion planned (${why}): nothing signed`)
}

/**
 * The card a prepared fusion says it mints (`preview`) against the fusion planned (SEC-21): the next rarity, the position
 * of the input chosen and each stat at least what FoxLeague's formula gives from the inputs' live stats in the snapshot,
 * (a + b + c) x new cap / (3 x old cap) rounded down (docs/ECONOMY-AND-RULES.md 10). Only a lower bound: a stat may have
 * grown since the snapshot and the floors of the new rarity, the contract's own setting, only raise it. Anything less
 * throws. What is signed is held to this preview by fusionSignedCheck.
 */
export function fusionPreviewCheck(preview: FusionPrepared['preview'], inputs: { rarity: string; position: string; live: Record<string, number> }[], positionChoice: number): void {
  const rarities = Object.keys(RARITY_CAP) as Rarity[]
  const from = inputs[0]!.rarity as Rarity
  const to = rarities[rarities.indexOf(from) + 1]
  if (!to || !preview || !Array.isArray(preview.stats)) return notPlanned('its new card is not readable')
  if (preview.rarity !== to || preview.position !== inputs[positionChoice]?.position) notPlanned(`its new card is not the ${to} ${inputs[positionChoice]?.position} planned`)
  for (const stat of STATS) {
    const sum = inputs.reduce((total, card) => total + Math.min(card.live[stat] ?? Number.NaN, RARITY_CAP[from]), 0)
    const least = Math.floor((sum * RARITY_CAP[to]) / (3 * RARITY_CAP[from]))
    if (!Number.isFinite(least)) notPlanned(`the ${stat} of the three cards could not be read`)
    const served = preview.stats.filter(x => x?.stat === stat)
    if (served.length !== 1 || !Number.isInteger(served[0]!.value) || served[0]!.value < least) notPlanned(`its new card's ${stat} is not at least the ${least} the three cards give`)
  }
}

/** The 7 stats (STATS order) of a signed card: name length (u32), name, then 30 bytes with the stats from the 10th on; null when it is not that. */
function signedStats(hex: string): number[] | null {
  const b = Buffer.from(hex, 'hex')
  const body = b.length < 4 ? -1 : 4 + b.readUInt32BE(0)
  return b.length === body + 30 ? [...b.subarray(body + 9, body + 16)] : null
}

/** The average and the per-stat floor of a signed new card, its last two bytes: name, country, shirt, picture, floors; null when it is not that. */
function signedFloors(hex: string): [number, number] | null {
  const b = Buffer.from(hex, 'hex')
  const picture = b.length < 4 ? Number.NaN : 4 + b.readUInt32BE(0) + 2
  if (!(picture + 4 <= b.length)) return null
  return b.length === picture + 4 + b.readUInt32BE(picture) + 2 ? [b.at(-2)!, b.at(-1)!] : null
}

/**
 * The bytes a prepared fusion has the agent sign (a fusionMint fusionMintTx accepted) against the cards and the preview
 * (SEC-21). The players contract makes the new card from the 7 stats FoxLeague signed for each input and compares them
 * with nothing, so each must be at least the card's live stat in the snapshot (at most the cap) and never above the cap
 * (R134B-2). The preview must be what
 * the contract's own rule (player_nft.rs fusion_mint_stats) gives from these stats and floors. The cards, position,
 * rarity, floors, cost and expiry the contract checks itself. Anything else, or bytes that cannot be read, throws.
 */
export function fusionSignedCheck(prep: FusionPrepared, inputs: { rarity: string; live: Record<string, number> }[]): void {
  const parts = prep.sc_call_data.split('@')
  const floors = signedFloors(parts[19]!)
  const cards = [21, 23, 25].map(i => signedStats(parts[i]!))
  if (!floors || cards.includes(null)) return notPlanned('its signed cards are not readable')
  const rarities = Object.keys(RARITY_CAP) as Rarity[]
  const from = inputs[0]!.rarity as Rarity
  const cap = RARITY_CAP[rarities[rarities.indexOf(from) + 1]!]
  for (const [i, card] of inputs.entries()) {
    for (const [k, stat] of STATS.entries()) {
      if (!(cards[i]![k]! >= Math.min(card.live[stat] ?? Number.NaN, RARITY_CAP[from]))) notPlanned(`it signs input ${i + 1} with a ${stat} of ${cards[i]![k]}, the card has ${card.live[stat]}`)
      // Never above the cap of the inputs' rarity: the players contract refuses such an input and the gas is lost (R134B-2).
      if (cards[i]![k]! > RARITY_CAP[from]) notPlanned(`it signs input ${i + 1} with a ${stat} of ${cards[i]![k]}, above the ${from} cap of ${RARITY_CAP[from]}`)
    }
  }
  const [average, minimum] = floors
  const raw = STATS.map((_, k) => Math.floor((cards.reduce((sum, c) => sum + c![k]!, 0) * cap) / (3 * RARITY_CAP[from])))
  const lift = average > 0 ? Math.max(0, Math.ceil((7 * average - raw.reduce((a, b) => a + b, 0)) / 7)) : 0
  for (const [k, stat] of STATS.entries()) {
    const minted = Math.min(Math.max(raw[k]! + lift, minimum), cap)
    const shown = prep.preview?.stats.find(x => x?.stat === stat)?.value
    if (shown !== minted) notPlanned(`its signed cards give a new card with ${stat} ${minted}, its preview says ${shown}`)
  }
}

/**
 * fusionMint (FoxLeague's fusion from its switch on; FusionTab.tsx signs the answer of POST /api/fusion/prepare): the
 * data field comes whole from FoxLeague, which signs the new card, and goes from the agent to the agent like the old
 * fusion, signed with the gas limit served with it. Signed only when it is exactly the fusion planned, checked part by
 * part against FoxLeague's own layout (backend/src/fusion_mint.rs call_data and call_arguments):
 * `MultiESDTNFTTransfer@<players>@04@<FOXSY>@00@<fee>@<FXLP>@<nonce>@01 x 3@fusionMint@<position>@<expiry>@<signature>
 * @<new card>@<nonce1>@<attrs1>@<nonce2>@<attrs2>@<nonce3>@<attrs3>`: the fee the checks allowed and nothing more (the
 * cost the answer names too), the three planned cards in their order once each and as the signed inputs, the position
 * asked, an expiry with at least 2 minutes left and a gas limit inside FUSION_MINT_GAS. Anything else throws.
 */
export function fusionMintTx(agentAddress: string, prep: FusionPrepared, expect: { feeAtomic: bigint; nonces: number[]; positionChoice: number; now: Date }): TxSpec {
  const fail = notPlanned
  if (!prep || typeof prep !== 'object' || typeof prep.sc_call_data !== 'string') fail('no data field')
  if (prep.receiver !== MAINNET.playersContract) fail(`it targets ${String(prep.receiver)}, not the players contract`)
  if (prep.foxsy_token_id !== undefined && prep.foxsy_token_id !== MAINNET.foxsyToken) fail(`it pays in ${String(prep.foxsy_token_id)}`)
  if (expect.nonces.length !== 3 || new Set(expect.nonces).size !== 3) fail('a fusion takes 3 different cards')
  if (!Array.isArray(prep.nonces) || prep.nonces.join(',') !== expect.nonces.join(',') || prep.position_choice !== expect.positionChoice) fail('other cards or another position than planned')
  if (prep.cost_raw !== expect.feeAtomic.toString()) fail(`it names a cost of ${String(prep.cost_raw)} atomic FOXSY, the checks allowed ${expect.feeAtomic}`)
  const gas = prep.gas_limit
  if (!Number.isSafeInteger(gas) || gas < FUSION_MINT_GAS.floor || gas > FUSION_MINT_GAS.ceiling) fail(`a gas limit of ${String(gas)}, outside ${FUSION_MINT_GAS.floor} to ${FUSION_MINT_GAS.ceiling}`)
  const parts = prep.sc_call_data.split('@')
  if (parts.length !== 26) fail(`${parts.length} parts in its data field, a fusionMint has 26`)
  const evenHex = (x: string | undefined, max: number) => typeof x === 'string' && x.length > 0 && x.length <= max && /^([0-9a-f]{2})+$/.test(x)
  /** FoxLeague's number argument: minimal even-length hex, 0 the empty argument. */
  const num = (x: string | undefined): bigint | null => (x === '' ? 0n : typeof x === 'string' && /^([0-9a-f]{2})+$/.test(x) && !x.startsWith('00') ? BigInt(`0x${x}`) : null)
  if (parts[0] !== 'MultiESDTNFTTransfer' || parts[1]?.toLowerCase() !== PLAYERS_HEX) fail('it does not send to the players contract')
  if (parts[2] !== '04') fail('it sends more or less than the fee and three cards')
  if (parts[3] !== FOXSY_HEX || parts[4] !== '00') fail('it does not pay in FOXSY first')
  if (num(parts[5]) !== expect.feeAtomic) fail(`it pays ${String(parts[5])} (hex) atomic FOXSY, the checks allowed ${expect.feeAtomic}`)
  for (let i = 0; i < 3; i++) {
    const [token, nonceHex, amount] = parts.slice(6 + i * 3, 9 + i * 3)
    if (token !== FXLP_HEX || num(nonceHex) !== BigInt(expect.nonces[i]!) || amount !== '01') fail('it moves other cards than the three planned or in another order')
  }
  if (parts[15] !== hexOfString('fusionMint')) fail('it calls another endpoint than fusionMint')
  if (num(parts[16]) !== BigInt(expect.positionChoice)) fail('it takes another position than planned')
  const expiry = num(parts[17])
  const nowS = Math.floor(expect.now.getTime() / 1000)
  if (expiry === null || Number(expiry) !== prep.expiry) fail('its expiry differs from the one it names')
  if (Number(expiry) < nowS + MINT_EXPIRY.minLeftS || Number(expiry) > nowS + MINT_EXPIRY.maxAheadS) fail(`its signature expires at ${String(expiry)}, not between ${MINT_EXPIRY.minLeftS} seconds and ${MINT_EXPIRY.maxAheadS / 60} minutes from now`)
  if (!/^[0-9a-f]{128}$/.test(parts[18] ?? '')) fail('its signature is not 64 bytes')
  if (!evenHex(parts[19], MAX_ATTRS_HEX)) fail('its new card is not readable')
  for (let i = 0; i < 3; i++) {
    if (num(parts[20 + i * 2]) !== BigInt(expect.nonces[i]!) || !evenHex(parts[21 + i * 2], MAX_ATTRS_HEX)) fail('it signs other cards than the three planned')
  }
  return { label: 'fusionMint', receiver: agentAddress, value: 0n, data: prep.sc_call_data, gasLimit: BigInt(gas), version: 1 }
}

/**
 * A fusionMint of these cards before FoxLeague prepared it, only to count its gas (GitHub review of PR #73, R73A-2):
 * FoxLeague's layout with a zero signature (64 bytes, as in every fusionMint), the new card and the inputs' attributes
 * each the least (1 byte) or the most (500 bytes) fusionMintTx signs, and a limit at the floor or the ceiling of
 * FUSION_MINT_GAS, so its fee is the least or the most a fusionMint that fusionMintTx would sign can cost. Never
 * simulated or signed: the signature in a fusionMint is FoxLeague's, and only its prepared data is ever signed.
 */
export function fusionMintBound(agentAddress: string, feeAtomic: bigint, nonces: number[], positionChoice: number, bound: 'least' | 'most', now: Date): TxSpec {
  const cardData = bound === 'least' ? '00' : 'ff'.repeat(500)
  /** FoxLeague's number argument (fusionMintTx): 0 is the empty argument. */
  const num = (n: bigint | number) => (BigInt(n) === 0n ? '' : numberToHex(n))
  const data = [
    'MultiESDTNFTTransfer', PLAYERS_HEX, '04', FOXSY_HEX, '00', num(feeAtomic),
    ...nonces.flatMap(n => [FXLP_HEX, num(n), '01']),
    hexOfString('fusionMint'), num(positionChoice), num(Math.floor(now.getTime() / 1000) + MINT_EXPIRY.maxAheadS), '00'.repeat(64), cardData,
    ...nonces.flatMap(n => [num(n), cardData]),
  ].join('@')
  return { label: 'fusionMint (counted, not prepared)', receiver: agentAddress, value: 0n, data, gasLimit: BigInt(FUSION_MINT_GAS[bound === 'least' ? 'floor' : 'ceiling']), version: 1 }
}

/**
 * Fusion waivers (fusionWaivers.ts): the exact FOXSY and the card go to the players contract and the card comes
 * straight back, receiver = the agent itself. args: the nonce, then the match count (match waiver) or the days
 * when only some are bought (cooldown waiver).
 */
export function fusionWaiverTx(agentAddress: string, nonce: number, costAtomic: bigint, endpoint: 'payFusionCooldownWaiver' | 'payFusionMatchWaiver', count?: number): TxSpec {
  // The match waiver names its match count; the cooldown waiver names days only when it buys some of them
  // (fusionWaivers.ts fusionCooldownWaiverTxData: every quoted day = no days argument).
  const args = `@${numberToHex(nonce)}${endpoint === 'payFusionMatchWaiver' ? `@${numberToHex(count ?? 0)}` : count ? `@${numberToHex(count)}` : ''}`
  return {
    label: endpoint,
    receiver: agentAddress,
    value: 0n,
    data: `MultiESDTNFTTransfer@${PLAYERS_HEX}@02@${FOXSY_HEX}@00@${numberToHex(costAtomic)}@${FXLP_HEX}@${numberToHex(nonce)}@01@${hexOfString(endpoint)}${args}`,
    gasLimit: GAS.fusionWaiver,
    version: 1,
  }
}

/** Auction listing (Marketplace.tsx:1099-1134): the card to the players contract, reserve in whole FOXSY. */
export function auctionListTx(agentAddress: string, nonce: number, reserveFoxsy: number): TxSpec {
  return {
    label: 'auctionList',
    receiver: agentAddress,
    value: 0n,
    data: `ESDTNFTTransfer@${FXLP_HEX}@${numberToHex(nonce)}@01@${PLAYERS_HEX}@${hexOfString('auctionList')}@${numberToHex(wholeToAtomic(reserveFoxsy))}`,
    gasLimit: GAS.auctionList,
    version: 1,
  }
}

/** Bid (Marketplace.tsx:1745-1761): FOXSY to the players contract; the previous top bidder is refunded at once. */
export function auctionBidTx(nonce: number, bidFoxsy: number): TxSpec {
  return {
    label: 'auctionBid',
    receiver: MAINNET.playersContract,
    value: 0n,
    data: `ESDTTransfer@${FOXSY_HEX}@${numberToHex(wholeToAtomic(bidFoxsy))}@${hexOfString('auctionBid')}@${numberToHex(nonce)}`,
    gasLimit: GAS.auctionBid,
    version: 1,
  }
}

/** Cancel an own auction without bids (Marketplace.tsx:1861-1873). */
export function auctionCancelTx(nonce: number): TxSpec {
  return { label: 'auctionCancel', receiver: MAINNET.playersContract, value: 0n, data: `auctionCancel@${numberToHex(nonce)}`, gasLimit: GAS.auctionCancel, version: 1 }
}
