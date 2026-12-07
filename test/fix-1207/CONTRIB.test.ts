// The public side of contributing (7 Dec 2026): CONTRIBUTING.md and a pull request template, as the sister project
// has them, kept true to the workflows they describe:
//   CONTRIB-1  CONTRIBUTING.md and AGENTS.md name exactly the paths the review's hand check names, read from the
//              workflow, so the two pages cannot fall behind it;
//   CONTRIB-2  CONTRIBUTING.md and the pull request template hold every command CI runs, read from ci.yml;
//   CONTRIB-3  the README's Contributing section stays short and points to CONTRIBUTING.md;
//   CONTRIB-4  the template asks what a pull request changes and how it is proven; it warns against pasting secrets.
// The text rules (TEXT-2) and the npm ci rule (R71A-2) cover both new files through their own lists.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => (existsSync(join(REPO, f)) ? readFileSync(join(REPO, f), 'utf8') : '')
const REVIEW = read('.github/workflows/claude-review.yml')
const CI = read('.github/workflows/ci.yml')
const CONTRIBUTING = read('CONTRIBUTING.md')
const TEMPLATE = read('.github/PULL_REQUEST_TEMPLATE.md')
const README = read('README.md')

/** Every name the hand check of the review hands to git diff: the folders, the names at any depth and at the root. */
function handChecked(): string[] {
  const script = REVIEW.slice(REVIEW.indexOf('- name: A change to the CI or the review is checked by hand'))
  const fixed = /git -c core\.quotePath=false diff [^\n]*HEAD -- (\S+) (\S+) "\$\{steer\[@\]\}" "\$\{root\[@\]\}"/.exec(script)
  assert.ok(fixed, 'the hand check still diffs its folders, the steer list and the root list (renamed? this test must follow it)')
  const anyDepth = [...script.matchAll(/for n in ([^;]+); do steer\+=/g)].flatMap(m => m[1]!.trim().split(/\s+/))
  // The whole line: `:(glob)` inside the list holds a closing bracket of its own.
  const root = /^\s*root=\((.*)\)\s*$/m.exec(script)?.[1]?.trim().split(/\s+/) ?? []
  const names = [fixed[1]!, fixed[2]!, ...anyDepth, ...root]
    .map(n => n.replace(/^'|'$/g, '').replace(/^:\([a-z,]+\)/, '').replace(/\/\*\*$/, ''))
  assert.ok(anyDepth.length >= 6 && root.length >= 5, `the name lists were found (${anyDepth.length} at any depth, ${root.length} at the root)`)
  return [...new Set(names)]
}

/** Is this name written as code (in backticks, a folder with or without its slash) on the page? */
const names = (page: string, name: string): boolean => page.includes(`\`${name}\``) || page.includes(`\`${name}/\``)

test('CONTRIB-1 CONTRIBUTING.md and AGENTS.md name every path the review checks by hand', () => {
  assert.ok(CONTRIBUTING, 'CONTRIBUTING.md exists')
  const all = handChecked()
  for (const must of ['.github', 'scripts/ci', 'AGENTS.md', '.mcp.json', '.env.example']) assert.ok(all.includes(must), `the hand check names ${must}`)
  for (const [page, text] of [['CONTRIBUTING.md', CONTRIBUTING], ['AGENTS.md', read('AGENTS.md')]] as const) {
    assert.deepEqual(all.filter(n => !names(text, n)), [], `${page} names every path the hand check names`)
  }
  assert.match(CONTRIBUTING, /checked by hand/)
})

test('CONTRIB-2 CONTRIBUTING.md and the pull request template hold every command CI runs', () => {
  const commands = [...new Set(CI.split('\n').filter(l => !/^\s*#/.test(l)).join('\n')
    .match(/npm ci --ignore-scripts|npm audit(?: --[\w=-]+)*|npm run \w+|npm test|python3 \S+|node --check/g) ?? [])]
  for (const must of ['npm ci --ignore-scripts', 'npm run typecheck', 'npm test', 'npm run build', 'node --check']) {
    assert.ok(commands.includes(must), `ci.yml runs ${must}`)
  }
  assert.ok(commands.some(c => c.startsWith('python3 scripts/ci/')), 'ci.yml runs the gate tests')
  const block = /Before you push, run what CI runs:\s*```bash\n([\s\S]*?)```/.exec(CONTRIBUTING)?.[1] ?? ''
  assert.ok(block, 'CONTRIBUTING.md has the block of what CI runs')
  assert.deepEqual(commands.filter(c => !block.includes(c)), [], 'CONTRIBUTING.md runs what CI runs')
  const checklist = TEMPLATE.split('\n').filter(l => l.startsWith('- [ ] ')).join('\n')
  assert.ok(checklist, 'the template has a checklist')
  assert.deepEqual(commands.filter(c => !checklist.includes(c)), [], 'the checklist names what CI runs')
})

test('CONTRIB-3 the README\'s Contributing section is short and points to CONTRIBUTING.md', () => {
  const at = README.indexOf('\n## Contributing\n')
  assert.ok(at >= 0, 'README.md has a Contributing section')
  const section = README.slice(at + 1).split('\n## ')[0]!.split('\n').slice(1).filter(l => l.trim())
  assert.match(section.join(' '), /\(CONTRIBUTING\.md\)/, 'it links CONTRIBUTING.md')
  assert.ok(section.length <= 4, `it stays short (${section.length} lines)`)
})

test('CONTRIB-4 the template asks what a pull request changes and how it is proven; it warns against pasting secrets', () => {
  assert.ok(TEMPLATE, '.github/PULL_REQUEST_TEMPLATE.md exists')
  assert.match(TEMPLATE, /^## What it changes$/m)
  assert.match(TEMPLATE, /^## How it is proven$/m)
  assert.match(TEMPLATE, /fails without/, 'a test that fails without the change')
  assert.match(TEMPLATE, /CONTRIBUTING\.md/)
  assert.match(TEMPLATE, /SECURITY\.md/)
  assert.match(TEMPLATE, /[Nn]ever paste recovery words/)
  for (const page of [CONTRIBUTING]) {
    assert.match(page, /\(SECURITY\.md\)/, 'a security hole goes to SECURITY.md')
    assert.match(page, /\(AGENTS\.md\)/, 'the rules are in AGENTS.md')
    assert.match(page, /[Nn]ever paste/)
    assert.match(page, /merge-check/)
    assert.match(page, /runs nothing|starts nothing/, 'opening a pull request runs nothing')
  }
})
