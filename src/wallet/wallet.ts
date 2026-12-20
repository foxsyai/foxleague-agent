// Agent wallets: one set of recovery words per install, the agent at index N = account N on the MultiversX
// path m/44'/508'/0'/0'/N' (sdk-core Mnemonic.deriveKey). Adding an agent takes the next index. An imported
// team brings its own key instead (wallet/imported.ts). A secret key never leaves the wallet except to
// sign, and the strategist never sees it.

import { randomBytes } from 'node:crypto'
import { chmodSync, closeSync, existsSync, fchownSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import {
  Address,
  AddressComputer,
  Message,
  MessageComputer,
  Mnemonic,
  Transaction,
  TransactionComputer,
  UserPem,
  type UserSecretKey,
} from '@multiversx/sdk-core'
import { agentName } from '../names.ts'
import { rewriteInPlace } from '../util/env-file.ts'

export interface AgentWallet {
  index: number
  address: string
  /** Hex of the 32-byte public key (contract views take addresses this way). */
  pubkeyHex: string
  shard: number
  signTransaction(tx: Transaction): void
  /** MultiversX signed message (v1 prefix "\x17Elrond Signed Message:\n"), 64-byte signature hex. */
  signMessage(text: string): string
}

const addressComputer = new AddressComputer()
const txComputer = new TransactionComputer()
const messageComputer = new MessageComputer()

export function validateMnemonic(words: string): void {
  // Mnemonic.fromString checks the BIP39 word list and checksum.
  Mnemonic.fromString(words)
  const n = words.trim().split(/\s+/).length
  if (n !== 24 && n !== 12) throw new Error(`a mnemonic has 12 or 24 words, got ${n}`)
}

export function deriveWallet(mnemonic: string, index: number): AgentWallet {
  if (!Number.isInteger(index) || index < 0 || index > 999) throw new Error(`agent index out of range: ${index}`)
  return walletFromSecretKey(Mnemonic.fromString(mnemonic).deriveKey(index), index)
}

/** The wallet of one secret key (derived from the recovery words or imported), for the agent at `index`. */
export function walletFromSecretKey(sk: UserSecretKey, index: number): AgentWallet {
  const pk = sk.generatePublicKey()
  const addr = pk.toAddress('erd')
  return {
    index,
    address: addr.toBech32(),
    pubkeyHex: addr.toHex(),
    shard: addressComputer.getShardOfAddress(addr),
    signTransaction(tx: Transaction) {
      if (tx.sender.toBech32() !== addr.toBech32()) throw new Error('refusing to sign: sender is not this agent')
      tx.signature = sk.sign(txComputer.computeBytesForSigning(tx))
    },
    signMessage(text: string) {
      const msg = new Message({ data: Buffer.from(text, 'utf8'), address: addr })
      return Buffer.from(sk.sign(messageComputer.computeBytesForSigning(msg))).toString('hex')
    },
  }
}

export function addressOf(mnemonic: string, index: number): string {
  return deriveWallet(mnemonic, index).address
}

/** The recovery words in the env file no longer give an agent's saved address: they were replaced after it was made. */
export class ChangedWordsError extends Error {}

/**
 * Throws ChangedWordsError, with what to do, when the words do not give every agent from the recovery words its
 * saved address. Such an install must not start: each agent would sign with another wallet than the one its
 * team, history and limits belong to. Imported teams have their own keys and are skipped.
 */
export function assertSameWords(agents: { index: number; address: string; source: string }[], mnemonic: string, envFile: string, dataDir: string): void {
  for (const a of agents) {
    if (a.source === 'imported') continue
    const fromWords = addressOf(mnemonic, a.index)
    if (fromWords === a.address) continue
    throw new ChangedWordsError([
      `The recovery words in ${envFile} are not the ones this install's agents were made with: ${agentName(a.index)} is ${a.address}, the words give ${fromWords}.`,
      `- Put the original words back in ${envFile}, then start the agent again.`,
      `- To play another wallet's FoxLeague team, keep the original words and use Import team in the dashboard.`,
      `- To start over with the new words instead, stop the agent and move agent.db, agent.db-wal and agent.db-shm from ${dataDir} to another folder. The history and settings start fresh, so do it only when the old agent wallets are empty or you keep their words.`,
    ].join('\n'))
  }
}

export function shardOf(bech32: string): number {
  return addressComputer.getShardOfAddress(Address.newFromBech32(bech32))
}

/** An AGENT_MNEMONIC line of an env file, the way Node reads one: spaces around the name, an optional `export`. */
const MNEMONIC_LINE = /^[ \t]*(export[ \t]+)?AGENT_MNEMONIC[ \t]*=([^]*)$/

/**
 * Writes a new 24-word mnemonic into the env file as AGENT_MNEMONIC (mode 600). Refuses when one
 * is already there: replacing it would orphan every funded agent wallet. A line that holds anything at all
 * counts as "already there", also a value this code cannot read. Only a line with no value (as .env.example
 * ships it: nothing, spaces or an empty pair of quotes) is filled, in place; with no line at all one is added.
 */
export function generateMnemonicInto(envFile: string): { created: boolean } {
  const existing = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
  const lines = existing.split('\n')
  let fill = -1
  for (const [i, line] of lines.entries()) {
    const m = MNEMONIC_LINE.exec(line)
    if (!m) continue
    const value = m[2]!.trim()
    if (value !== '' && value !== '""' && value !== "''") return { created: false }
    fill = i // the last one: that is the line Node reads
  }
  const words = Mnemonic.generate().getWords().join(' ')
  validateMnemonic(words)
  let next: string
  if (fill >= 0) {
    lines[fill] = `${MNEMONIC_LINE.exec(lines[fill]!)![1] ? 'export ' : ''}AGENT_MNEMONIC="${words}"`
    next = lines.join('\n')
  } else {
    const line = `AGENT_MNEMONIC="${words}"\n`
    next = existing && !existing.endsWith('\n') ? `${existing}\n${line}` : existing + line
  }
  replacePrivately(envFile, next)
  return { created: true }
}

/**
 * Puts a new file of mode 600 in the place of `file`: an .env made by hand may be readable by others, and a write into it
 * would show the words to whoever has it open before the mode is narrowed (audit 2026-12-20, SEC-3). A link stays a link
 * and the owner stays the owner, so a service that runs as another user than the one at the terminal still reads it.
 * A link to a file not made yet stays a link too: the file it names is made (R1220D-5).
 *
 * A folder that takes no new file (a server built by deploy/bootstrap.sh: /etc/foxleague-agent is root's, only the env
 * file is the service user's) gets the rewrite in place that setEnvValues uses there, with its copy in the data folder,
 * for a file of mode 600 that is the caller's own: nobody else can hold that one open (R1220D-1). Any other is refused.
 */
function replacePrivately(file: string, content: string): void {
  const target = linkTarget(file)
  const before = existsSync(target) ? statSync(target) : null
  const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`
  let fd: number
  try {
    // Through the descriptor, never the name: in a folder of another user the name could be swapped in between.
    fd = openSync(tmp, 'wx', 0o600)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if ((code !== 'EACCES' && code !== 'EPERM') || !before) throw err
    if (!before.isFile() || before.uid !== process.getuid?.() || (before.mode & 0o077) !== 0) {
      throw new Error(`could not write ${file}: its folder takes no new file, and only a file of mode 600 that is yours is rewritten where it is. Run chmod 600 ${file} (as its owner) and try again`, { cause: err })
    }
    rewriteInPlace(target, Buffer.from(content), resolve(process.env.AGENT_DATA_DIR ?? 'data'))
    return
  }
  try {
    try {
      writeFileSync(fd, content)
      if (before && before.uid !== process.getuid?.()) fchownSync(fd, before.uid, before.gid)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, target)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

/**
 * The file `file` names: the file itself, or the one its links lead to, also one a link names that is not made yet
 * (R1220D-5: the link stays and that file is made).
 */
function linkTarget(file: string): string {
  let at = file
  for (let links = 0; links < 40; links++) {
    let link: boolean
    try {
      link = lstatSync(at).isSymbolicLink()
    } catch {
      return at // nothing there yet: made where the last link points
    }
    if (!link) return realpathSync(at)
    at = resolve(dirname(at), readlinkSync(at))
  }
  throw new Error(`${file}: too many links in a row`)
}

/**
 * Local-only PEM export so the owner can log into the FoxLeague web app with an agent's wallet and
 * watch it. Refused on the server, refused inside the repository (so it never lands in git), and
 * written with mode 600.
 */
export function exportPem(mnemonic: string, index: number, outPath: string, opts: { isServer: boolean; repoRoot: string }): string {
  if (opts.isServer) throw new Error('PEM export is local-only: refused on the server (AGENT_IS_SERVER is set)')
  const out = resolve(outPath)
  const rel = relative(resolve(opts.repoRoot), out)
  // Inside the repository only the pem/ folder, which git ignores and deploy.sh never ships.
  const inRepo = !rel.startsWith('..') && !isAbsolute(rel)
  if (inRepo && rel.split(sep)[0] !== 'pem') throw new Error(`refusing to write a PEM inside the repository (${out}); use pem/ or a path outside it`)
  if (existsSync(out)) throw new Error(`${out} exists; not overwriting`)
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
  const sk = Mnemonic.fromString(mnemonic).deriveKey(index)
  const address = sk.generatePublicKey().toAddress('erd').toBech32()
  writeFileSync(out, new UserPem(address, sk).toText() + '\n', { mode: 0o600 })
  chmodSync(out, 0o600)
  return out
}
