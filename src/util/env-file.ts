// Writing the env file that holds the recovery words: a new file synced to disk, the rewrite in place for a folder
// that takes no new file (a server built by deploy/bootstrap.sh) and the file a linked env file names. setEnvValues
// (src/setup/keys.ts) and the words of setup (src/wallet/wallet.ts, R1220D-1) both use it.

import { chmodSync, closeSync, existsSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, rmSync, writeSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/**
 * The file `file` names: the file itself or the one its links lead to, also one a link names that is not made yet
 * (R1220D-5: the link stays and that file is made). The words of setup and every key setEnvValues saves go there
 * (R1220M-1).
 */
export function linkTarget(file: string): string {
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

/** The write that puts new content into an open env file and the mode change after it (a test passes failing ones). */
export interface EnvWriteIo {
  write?: (fd: number, data: Buffer) => void
  chmod?: (path: string, mode: number) => void
}

/** Writes all of `data` from the start of the file. */
function writeAll(fd: number, data: Buffer): void {
  for (let done = 0; done < data.length; ) done += writeSync(fd, data, done, data.length - done, done)
}

/** A new file (mode 600, never over an existing one), its content synced to disk before it returns. */
export function writeNewDurably(path: string, data: Buffer): void {
  const fd = openSync(path, 'wx', 0o600)
  try {
    writeAll(fd, data)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

/**
 * Rewrites the env file where it is. It is opened for writing first, so a file this user may read but not write
 * fails before anything is copied. A rewrite in place can be cut short (a full disk, a power cut), so the current
 * content is then copied to <backupDir>/env.backup (mode 600) and synced; the new content is written over the old,
 * cut to its length and synced. A failure names the backup. The backup is removed as soon as the new content is on
 * disk (a mode change that fails afterwards does not keep it), so the recovery words stay in one place; one left
 * by an earlier failure stops the next try: a damaged env file never overwrites the good copy.
 */
export function rewriteInPlace(file: string, data: Buffer, backupDir: string, io: EnvWriteIo = {}): void {
  const backup = join(backupDir, 'env.backup')
  if (existsSync(backup)) throw new Error(`${backup} holds the env file from an earlier rewrite that failed: compare it with ${file}, restore it if ${file} is damaged, delete it and try again`)
  let fd: number
  try {
    fd = openSync(file, 'r+')
  } catch (err) {
    throw new Error(`could not open ${file} for writing (${err instanceof Error ? err.message : String(err)}); ${file} was not changed`, { cause: err })
  }
  try {
    try {
      mkdirSync(backupDir, { recursive: true, mode: 0o700 })
      writeNewDurably(backup, readFileSync(file))
      syncDirectory(backupDir)
    } catch (err) {
      try {
        rmSync(backup, { force: true })
      } catch {
        // nothing to remove
      }
      throw new Error(`could not back up ${file} to ${backup} before rewriting it (${err instanceof Error ? err.message : String(err)}); ${file} was not changed`, { cause: err })
    }
    try {
      ;(io.write ?? writeAll)(fd, data)
      ftruncateSync(fd, data.length)
      fsyncSync(fd)
    } catch (err) {
      throw new Error(`could not rewrite ${file} (${err instanceof Error ? err.message : String(err)}); its previous content is in ${backup}`, { cause: err })
    }
  } finally {
    closeSync(fd)
  }
  // The new content is on disk: the copy goes now, whatever happens to the mode below.
  try {
    rmSync(backup)
  } catch (err) {
    // The new file is saved; the copy only blocks the next rewrite until it is deleted (the error then says so).
    console.error(`saved ${file}, but could not delete ${backup} (${err instanceof Error ? err.message : String(err)}): delete it yourself`)
  }
  try {
    ;(io.chmod ?? chmodSync)(file, 0o600)
  } catch (err) {
    throw new Error(`saved ${file}, but could not set its mode to 600 (${err instanceof Error ? err.message : String(err)}): run chmod 600 ${file}`, { cause: err })
  }
}

/** Makes a new file's name durable too (a directory fsync); a platform that cannot do it has nothing to sync. */
function syncDirectory(dir: string): void {
  let fd: number | undefined
  try {
    fd = openSync(dir, 'r')
    fsyncSync(fd)
  } catch {
    // not supported here
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}
