import { describe, expect, it } from 'vitest'
import type { Issue } from '../types'
import { SEED_ISSUES } from '../data/issues'
import { CRITERIA, CRITERIA_BY_SC, compareSc } from '../data/wcag'
import { engagement } from '../data/engagement'
import { acrPlainText, buildAcr, conformanceFor } from './acr'
import { DEFAULT_FILTERS, filterIssues, filtersToQuery, queryToFilters, sortIssues } from './filters'
import { countByStatus, percentDone, remediationQueue, rollupByJourney, scannerSplit } from './progress'
import { diffStats, lineDiff } from './diff'
import { applyRetest, applyStatusChange } from './workflow'
import { buildHash, parseHash } from './route'
import { generateStatement, knownLimitations, statementPlainText } from './statement'
import { tokenizeLine } from './highlight'

const byId = (id: string) => SEED_ISSUES.find((i) => i.id === id)!
const withStatus = (issue: Issue, status: Issue['status']): Issue => ({ ...issue, status })

describe('seed data', () => {
  it('lists all 55 WCAG 2.2 A and AA criteria, without 4.1.1', () => {
    expect(CRITERIA).toHaveLength(55)
    expect(CRITERIA.filter((c) => c.level === 'A')).toHaveLength(31)
    expect(CRITERIA.filter((c) => c.level === 'AA')).toHaveLength(24)
    expect(CRITERIA_BY_SC['4.1.1']).toBeUndefined()
  })

  it('maps every issue to real criteria with unique IDs', () => {
    expect(SEED_ISSUES.length).toBeGreaterThanOrEqual(24)
    expect(new Set(SEED_ISSUES.map((i) => i.id)).size).toBe(SEED_ISSUES.length)
    for (const issue of SEED_ISSUES) {
      for (const sc of issue.sc) expect(CRITERIA_BY_SC[sc], `${issue.id} ${sc}`).toBeDefined()
      expect(issue.before).not.toBe(issue.after)
    }
  })

  it('sorts criterion numbers numerically', () => {
    expect(['1.4.10', '1.4.3', '1.4.11', '1.1.1'].sort(compareSc)).toEqual(['1.1.1', '1.4.3', '1.4.10', '1.4.11'])
  })
})

describe('ACR calculation', () => {
  it('supports a criterion with no unresolved issues', () => {
    expect(conformanceFor([], false)).toBe('supports')
    expect(conformanceFor([withStatus(byId('HL-012'), 'fixed-retested')], false)).toBe('supports')
  })

  it('marks listed content types not applicable only when nothing is mapped', () => {
    expect(conformanceFor([], true)).toBe('not-applicable')
    expect(conformanceFor([withStatus(byId('HL-006'), 'fixed-retested')], true)).toBe('supports')
  })

  it('does not support when an unresolved blocker remains', () => {
    expect(conformanceFor([withStatus(byId('HL-014'), 'in-remediation')], false)).toBe('does-not-support')
  })

  it('does not support when a serious site-wide barrier remains', () => {
    expect(conformanceFor([withStatus(byId('HL-011'), 'open')], false)).toBe('does-not-support')
  })

  it('partially supports for local, non-blocking barriers, including won\'t fix', () => {
    expect(conformanceFor([withStatus(byId('HL-030'), 'open')], false)).toBe('partially-supports')
    expect(conformanceFor([byId('HL-024'), byId('HL-019')], false)).toBe('partially-supports')
  })

  it('totals one row per criterion and recalculates when an issue is fixed', () => {
    const acr = buildAcr(SEED_ISSUES, CRITERIA, engagement.notApplicable)
    const total = Object.values(acr.counts).reduce((a, b) => a + b, 0)
    expect(total).toBe(55)
    expect(acr.counts['not-applicable']).toBe(8)
    const row331 = acr.rows.find((r) => r.criterion.sc === '3.3.1')!
    expect(row331.conformance).toBe('does-not-support')

    const fixed = SEED_ISSUES.map((i) => (i.id === 'HL-026' ? withStatus(i, 'fixed-retested') : i))
    const after = buildAcr(fixed, CRITERIA, engagement.notApplicable)
    expect(after.rows.find((r) => r.criterion.sc === '3.3.1')!.conformance).toBe('supports')
    // 4.1.3 still has HL-018 (serious, not site-wide), so it moves to partial.
    expect(after.rows.find((r) => r.criterion.sc === '4.1.3')!.conformance).toBe('partially-supports')
  })

  it('names unresolved issues in remarks and in the plain-text summary', () => {
    const acr = buildAcr(SEED_ISSUES, CRITERIA, engagement.notApplicable)
    const row = acr.rows.find((r) => r.criterion.sc === '1.4.3')!
    expect(row.remarks).toContain('HL-024')
    expect(row.remarks).toContain("won't fix")
    expect(row.remarks).toContain('HL-019')
    const text = acrPlainText(acr, { client: 'X', standard: 'WCAG 2.2 AA', date: '25 Nov 2026' })
    expect(text).toContain(`Supports: ${acr.counts.supports}`)
    expect(text).toContain('3.3.8 Accessible Authentication (Minimum)')
  })
})

describe('filters and sorting', () => {
  it('filters by criterion, level, severity, journey, status and method', () => {
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, sc: '1.3.1' }).map((i) => i.id)).toEqual(['HL-004', 'HL-030'])
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, journey: 'checkout', severity: 'blocker' }).map((i) => i.id)).toEqual(['HL-026', 'HL-029'])
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, status: 'wont-fix' }).map((i) => i.id)).toEqual(['HL-024'])
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, found: 'voiceover' }).every((i) => i.foundBy.includes('voiceover'))).toBe(true)
    const aa = filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, level: 'AA' })
    expect(aa.every((i) => i.sc.some((sc) => CRITERIA_BY_SC[sc].level === 'AA'))).toBe(true)
  })

  it('splits automated and manual-only finds', () => {
    const auto = filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, found: 'automated' })
    const manual = filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, found: 'manual-only' })
    expect(auto.length + manual.length).toBe(SEED_ISSUES.length)
  })

  it('searches IDs, titles, criterion names and selectors, all words required', () => {
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, q: 'hl-014' }).map((i) => i.id)).toEqual(['HL-014'])
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, q: 'redundant entry' }).map((i) => i.id)).toEqual(['HL-028'])
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, q: 'qty-btn' }).map((i) => i.id)).toEqual(['HL-020'])
    expect(filterIssues(SEED_ISSUES, { ...DEFAULT_FILTERS, q: 'swatch zzz' })).toHaveLength(0)
  })

  it('sorts by severity, criterion and journey with a stable ID tiebreak', () => {
    const sev = sortIssues(SEED_ISSUES, 'severity', 'desc')
    expect(sev[0].severity).toBe('blocker')
    expect(sev.at(-1)!.severity).toBe('minor')
    const blockers = sev.filter((i) => i.severity === 'blocker').map((i) => i.id)
    expect(blockers).toEqual([...blockers].sort())

    const sc = sortIssues(SEED_ISSUES, 'sc', 'asc').map((i) => i.sc[0])
    expect(sc).toEqual([...sc].sort(compareSc))

    const journey = sortIssues(SEED_ISSUES, 'journey', 'desc')
    expect(journey[0].journey).toBe('checkout')
  })

  it('round-trips filters through the URL and rejects junk', () => {
    const f = { ...DEFAULT_FILTERS, sc: '2.5.8', journey: 'product' as const, sort: 'sc' as const, dir: 'asc' as const }
    const q = filtersToQuery(f)
    expect(q).toEqual({ sc: '2.5.8', journey: 'product', sort: 'sc', dir: 'asc' })
    expect(queryToFilters(q)).toEqual(f)
    expect(queryToFilters({ sc: '9.9.9', severity: 'catastrophic', sort: 'nope' })).toEqual(DEFAULT_FILTERS)
    expect(filtersToQuery(DEFAULT_FILTERS)).toEqual({})
  })
})

describe('progress rollups', () => {
  it('counts each status per journey and adds up to the total', () => {
    const rollup = rollupByJourney(SEED_ISSUES)
    expect(rollup.map((r) => r.journey)).toEqual(['browse', 'product', 'cart', 'checkout'])
    expect(rollup.reduce((n, r) => n + r.total, 0)).toBe(SEED_ISSUES.length)
    const cart = rollup.find((r) => r.journey === 'cart')!
    expect(cart.counts).toEqual({ 'needs-review': 0, open: 2, 'in-remediation': 0, 'fixed-retested': 2, 'wont-fix': 1 })
    expect(cart.percentDone).toBe(50)
  })

  it('excludes won\'t fix from percent done', () => {
    expect(percentDone({ 'needs-review': 0, open: 0, 'in-remediation': 0, 'fixed-retested': 3, 'wont-fix': 2 })).toBe(100)
    expect(percentDone(countByStatus([]))).toBe(100)
  })

  it('reports how many barriers scanners missed', () => {
    const split = scannerSplit(SEED_ISSUES)
    expect(split.automated + split.manualOnly).toBe(SEED_ISSUES.length)
    expect(split.automated).toBe(8)
    expect(split.percentManualOnly).toBe(73)
  })

  it('queues checkout first, then by severity', () => {
    const queue = remediationQueue(SEED_ISSUES)
    expect(queue[0].id).toBe('HL-026')
    expect(queue[1].id).toBe('HL-029')
    expect(queue.every((i) => i.status === 'open' || i.status === 'in-remediation')).toBe(true)
  })
})

describe('status workflow', () => {
  it('passing every applicable retest marks the issue fixed and retested', () => {
    const next = applyRetest(byId('HL-026'), { 'nvda-firefox': 'pass', 'voiceover-safari': 'pass', keyboard: 'pass' }, '2026-11-25')
    expect(next.status).toBe('fixed-retested')
    expect(next.history.at(-1)).toMatchObject({ actor: 'You', status: 'fixed-retested' })
    expect(next.retests['voiceover-safari']).toMatchObject({ result: 'pass', date: '2026-11-25' })
  })

  it('a failed retest sends a fixed issue back to remediation', () => {
    const next = applyRetest(byId('HL-012'), { 'nvda-firefox': 'pass', 'voiceover-safari': 'fail', keyboard: 'pass' }, '2026-11-25')
    expect(next.status).toBe('in-remediation')
    expect(next.history.at(-1)!.note).toContain('VoiceOver with Safari')
  })

  it('a partial retest keeps the status and logs the round', () => {
    const next = applyRetest(byId('HL-004'), { 'nvda-firefox': 'pass', 'voiceover-safari': 'not-run', keyboard: 'na' }, '2026-11-25')
    expect(next.status).toBe('in-remediation')
    expect(next.history.at(-1)!.status).toBeNull()
  })

  it('status changes append history and do not mutate the seed', () => {
    const before = byId('HL-028')
    const next = applyStatusChange(before, 'in-remediation', 'Client signed off.', '2026-11-25')
    expect(next.status).toBe('in-remediation')
    expect(next.history).toHaveLength(before.history.length + 1)
    expect(before.status).toBe('open')
  })
})

describe('code diff', () => {
  it('marks added and removed lines with line numbers', () => {
    const d = lineDiff('a\nb\nc', 'a\nB\nc\nd')
    expect(d.map((l) => l.kind)).toEqual(['same', 'removed', 'added', 'same', 'added'])
    expect(d[1]).toMatchObject({ oldNo: 2 })
    expect(d[4]).toMatchObject({ newNo: 4 })
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 })
  })

  it('keeps every line of the seed snippets', () => {
    for (const i of SEED_ISSUES) {
      const d = lineDiff(i.before, i.after)
      expect(d.filter((l) => l.kind !== 'added').length).toBe(i.before.split('\n').length)
      expect(d.filter((l) => l.kind !== 'removed').length).toBe(i.after.split('\n').length)
    }
  })

  it('highlights without losing characters', () => {
    const line = '<input type="text" id="billing_postcode" aria-invalid="true">'
    expect(tokenizeLine(line, 'html').map((t) => t.text).join('')).toBe(line)
    expect(tokenizeLine(line, 'html').some((t) => t.t === 'attr')).toBe(true)
  })
})

describe('hash routes', () => {
  it('parses views, issue IDs and queries', () => {
    expect(parseHash('')).toEqual({ name: 'overview', query: {} })
    expect(parseHash('#/issues?severity=blocker')).toEqual({ name: 'issues', query: { severity: 'blocker' } })
    expect(parseHash('#/issues/hl-014')).toMatchObject({ name: 'issue', id: 'HL-014' })
    expect(parseHash('#/about-this-build').name).toBe('about')
    expect(parseHash('#/nowhere').name).toBe('not-found')
    expect(buildHash('issues', { sc: '1.4.3' })).toBe('#/issues?sc=1.4.3')
  })
})

describe('accessibility statement', () => {
  it('lists open and won\'t-fix issues as known limitations, grouped by journey', () => {
    const groups = knownLimitations(SEED_ISSUES)
    const count = groups.reduce((n, g) => n + g.items.length, 0)
    expect(count).toBe(SEED_ISSUES.filter((i) => i.status !== 'fixed-retested').length)
    expect(groups.find((g) => g.group === 'Cart')!.items.some((t) => t.includes('vendor'))).toBe(true)
  })

  it('changes the legal paragraph with the jurisdiction', () => {
    const input = { organisation: 'Halcyon', jurisdiction: 'aoda' as const, email: 'a@b.ca', phone: '', responseDays: 5, date: '2026-11-25' }
    const aoda = statementPlainText(generateStatement(input, SEED_ISSUES, engagement))
    expect(aoda).toContain('O. Reg. 191/11')
    const sk = statementPlainText(generateStatement({ ...input, jurisdiction: 'saskatchewan' }, SEED_ISSUES, engagement))
    expect(sk).toContain('December 3, 2023')
    expect(sk).toContain('partially conforms')
    const allFixed = SEED_ISSUES.map((i) => withStatus(i, 'fixed-retested'))
    expect(statementPlainText(generateStatement(input, allFixed, engagement))).toContain('fully conforms')
  })
})
