// DS-12: promptHidden (src/setup/keys.ts) turns the terminal's echo off before it writes the question. It wrote the
// question first: a key typed as soon as the question showed, by a fast hand or on a loaded computer, could reach the
// terminal while it still echoed and stand on the screen. DS-8 typed the DeepSeek key that way and saw it echoed now and
// then (2 of 12 runs under load on 04c5a3a). The same function asks for the API keys and the dashboard password, so
// what it does otherwise stays as it was: nothing typed is written, a backspace takes the last character, Enter ends the
// answer (trimmed), the echo comes back, the input pauses and a new line follows.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { promptHidden } from '../../src/setup/keys.ts'

const QUESTION = 'DeepSeek API key (sk-..., nothing you type is shown; Enter changes nothing): '

/** A terminal on standard input that writes down what is done to it, in order, in the same list as the writes. */
class FakeTty extends EventEmitter {
  isTTY = true
  readonly calls: string[]
  constructor(calls: string[]) {
    super()
    this.calls = calls
  }
  setRawMode(on: boolean): this {
    this.calls.push(`raw ${on}`)
    return this
  }
  resume(): this {
    this.calls.push('resume')
    return this
  }
  pause(): this {
    this.calls.push('pause')
    return this
  }
  setEncoding(encoding: string): this {
    this.calls.push(`encoding ${encoding}`)
    return this
  }
}

/** Runs `body` with `stdin` in the place of process.stdin and the writes of the prompt recorded, then puts both back. */
async function onTerminal<T>(stdin: object, calls: string[], body: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, 'stdin')!
  const write = process.stdout.write
  // Only the prompt's own writes are taken; anything else (the test runner's) goes out as it would.
  const ours = (chunk: unknown): boolean => typeof chunk === 'string' && (chunk === QUESTION || chunk === '\n' || /mark/.test(chunk))
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (!ours(chunk)) return (write as (...a: unknown[]) => boolean).call(process.stdout, chunk, ...rest)
    calls.push(`write ${JSON.stringify(chunk)}`)
    return true
  }) as typeof process.stdout.write
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true, enumerable: true, writable: true })
  try {
    return await body()
  } finally {
    Object.defineProperty(process, 'stdin', original)
    process.stdout.write = write
  }
}

test('DS-12 promptHidden turns the echo off before the question is written and reads the answer as before', async () => {
  const calls: string[] = []
  const tty = new FakeTty(calls)
  const value = await onTerminal(tty, calls, async () => {
    const answer = promptHidden(QUESTION)
    assert.ok(calls.indexOf('raw true') >= 0, 'raw mode is turned on')
    assert.ok(calls.indexOf(`write ${JSON.stringify(QUESTION)}`) >= 0, 'the question is written')
    assert.ok(calls.indexOf('raw true') < calls.indexOf(`write ${JSON.stringify(QUESTION)}`), `the echo goes off before the question shows: ${calls.join(', ')}`)
    // Typed in pieces, with a mistake taken back, spaces around and a character after Enter that is not read.
    tty.emit('data', '  sk-deepmarkX')
    tty.emit('data', '\u007f0000 \rleft')
    return answer
  })
  assert.equal(value, 'sk-deepmark0000')
  assert.deepEqual(calls, ['raw true', `write ${JSON.stringify(QUESTION)}`, 'resume', 'encoding utf8', 'raw false', 'pause', 'write "\\n"'])
  assert.equal(tty.listenerCount('data'), 0, 'the input is let go')
})

test('DS-12 promptHidden still refuses a standard input that is not a terminal, before it writes anything', async () => {
  const calls: string[] = []
  const tty = new FakeTty(calls)
  tty.isTTY = false
  await onTerminal(tty, calls, async () => {
    await assert.rejects(promptHidden(QUESTION), /needs an interactive terminal/)
  })
  assert.deepEqual(calls, [])
})
