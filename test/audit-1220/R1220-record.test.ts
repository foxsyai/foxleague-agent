// The record of the review of the 2026-12-20 security fixes (AGENTS.md: every audit or security-relevant change is a new
// section of docs/SECURITY-REVIEW.md in the table format, with what stays open). It stands right after the audit it
// reviews, holds a row for every finding (R1220E-1 shares the row of R1220D-1) and keeps the text rules.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const REPO = resolve(import.meta.dirname, '..', '..')
const review = readFileSync(join(REPO, 'docs/SECURITY-REVIEW.md'), 'utf8')

const IDS = [
  'R1220A-1', 'R1220A-2', 'R1220A-3', 'R1220A-4', 'R1220A-5',
  'R1220B-1', 'R1220B-2', 'R1220B-3', 'R1220B-4',
  'R1220C-1', 'R1220C-2',
  'R1220D-1', 'R1220D-2', 'R1220D-3', 'R1220D-4', 'R1220D-5', 'R1220D-6',
  'R1220E-2', 'R1220E-3', 'R1220E-4',
]

test('R1220 record: the review of the security fixes has its section right after the audit, a row for every finding and what stays open', () => {
  const audit = review.indexOf('\n## Security audit of the whole code (2026-12-20)\n')
  const start = review.indexOf('\n## Review of the security fixes (2026-12-20)\n')
  assert.ok(audit > 0 && start > audit, 'after the audit it reviews')
  assert.equal(review.indexOf('\n## ', audit + 1), start, 'right after it')
  const end = review.indexOf('\n## ', start + 1)
  const section = review.slice(start, end > 0 ? end : undefined)
  assert.ok(section.includes('\n| Id | Severity | Finding | Fix |\n|---|---|---|---|\n'))
  for (const id of IDS) {
    const row = section.split('\n').find(l => l.startsWith(`| ${id} |`))
    assert.ok(row, `a row for ${id}`)
    assert.equal(row.split(' | ').length, 4, `${id} has four cells`)
    assert.match(row, /^\| R1220[A-E]-\d \| (low|medium) \| /)
  }
  assert.ok(!section.split('\n').some(l => l.startsWith('| R1220E-1 |')), 'R1220E-1 shares the row of R1220D-1')
  assert.match(section, /R1220E-1/)
  assert.ok(section.includes('\nStays open:\n'))
  assert.doesNotMatch(section, /—|, and |, or |\bbots?\b/i)
  // The rows of the audit that the review corrected.
  const auditText = review.slice(audit, start)
  assert.match(auditText.split('\n').find(l => l.startsWith('| SEC-24 |')) ?? '', /Partial: closed for one pair of wallets/)
  assert.doesNotMatch(auditText.split('\n').find(l => l.startsWith('| SEC-37 |')) ?? '', /\bbots?\b/i)
})
