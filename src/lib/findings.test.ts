import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import homeJson from './scan/fixtures/w3c-bad-home.json'
import ticketsJson from './scan/fixtures/w3c-bad-tickets.json'
import type { ScanPageResult } from './scan/types'
import type { Issue } from '../types'
import { buildScanEngagement, scanToIssues } from './scan/convert'
import { SAMPLE_ID } from './scan/persist'
import {
  confirmReview,
  countCaption,
  createFinding,
  dismissReview,
  emptyFinding,
  findingSplit,
  findingToInput,
  nextFindingId,
  updateFinding,
  validateFinding,
  type FindingInput,
} from './findings'
import { buildAcr } from './acr'
import { countByStatus, percentDone, remediationQueue, rollupByJourney } from './progress'
import { generateStatement, knownLimitations } from './statement'
import { CRITERIA } from '../data/wcag'
import { isBarrier, isBestPractice, isImprovement } from './meta'
import { SEED_ISSUES } from '../data/issues'
import { useLedger } from '../stores/ledger'

const home = homeJson as ScanPageResult
const tickets = ticketsJson as ScanPageResult
const DATE = '2026-11-25'

function finding(over: Partial<FindingInput> = {}): FindingInput {
  return {
    ...emptyFinding('other'),
    page: '/WAI/demos/bad/before/survey.html',
    sc: '4.1.2',
    severity: 'serious',
    method: 'nvda',
    title: 'Survey radio buttons are read without their question',
    whyItFails: 'NVDA reads "radio button, not checked, 1 of 5" with no question.',
    impact: 'Screen reader users cannot answer the survey.',
    ...over,
  }
}

class MemoryStorage {
  data = new Map<string, string>()
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
}

describe('manual findings (pure)', () => {
  it('validates required fields in form order', () => {
    const errors = validateFinding(emptyFinding())
    expect(Object.keys(errors)).toEqual(['page', 'sc', 'title', 'whyItFails', 'impact'])
    expect(validateFinding(finding())).toEqual({})
    expect(validateFinding(finding({ sc: '1.4.6' })).sc).toBeDefined() // AAA, not in the 2.2 A/AA list
    expect(validateFinding(finding({ method: 'axe' })).method).toBeDefined()
    expect(validateFinding(finding({ before: '<a>', after: '<a>' })).after).toBeDefined()
  })

  it('creates an open, manual issue found by the chosen method', () => {
    const issue = createFinding(finding(), [], DATE)
    expect(issue).toMatchObject({
      id: 'MF-001',
      status: 'open',
      sc: ['4.1.2'],
      foundBy: ['nvda'],
      journey: 'other',
      manual: { createdAt: DATE },
      limitation: 'Survey radio buttons are read without their question.',
    })
    expect(issue.history[0]).toMatchObject({ actor: 'You', status: 'open', note: 'Logged by hand. Found with NVDA.' })
    expect(Object.values(issue.retests).every((r) => r.result === 'not-run')).toBe(true)
  })

  it('numbers findings after the highest existing manual ID', () => {
    const a = createFinding(finding(), [], DATE)
    const b = { ...a, id: 'MF-007' }
    expect(nextFindingId([a, b, ...SEED_ISSUES])).toBe('MF-008')
  })

  it('edits a finding, keeping status and history, and round-trips through the form', () => {
    const issue = { ...createFinding(finding(), [], DATE), status: 'in-remediation' as const }
    const edited = updateFinding(issue, { ...findingToInput(issue), severity: 'blocker', title: 'New title' }, '2026-11-26')
    expect(edited).toMatchObject({ id: 'MF-001', status: 'in-remediation', severity: 'blocker', title: 'New title' })
    expect(edited.history.at(-1)).toMatchObject({ status: null, note: 'Finding edited.' })
    expect(findingToInput(edited).method).toBe('nvda')
    expect(() => updateFinding(SEED_ISSUES[0], finding(), DATE)).toThrow()
  })
})

describe('reviewing needs-review items', () => {
  const issues = scanToIssues([home])
  const review = issues.find((i) => i.status === 'needs-review')!

  it('confirming makes it an open barrier and records method and note', () => {
    const next = confirmReview(review, 'keyboard', 'Text over the photo is unreadable', DATE)
    expect(next.status).toBe('open')
    expect(next.title).not.toMatch(/^Check:/)
    expect(next.foundBy).toEqual(['axe-review', 'keyboard'])
    expect(next.history.at(-1)).toMatchObject({
      status: 'open',
      note: 'Confirmed as a barrier with Keyboard only. Text over the photo is unreadable.',
    })
  })

  it('dismissing needs a note and marks it not a barrier', () => {
    expect(() => dismissReview(review, '  ', DATE)).toThrow()
    const next = dismissReview(review, 'Measured 7.1:1 against the photo', DATE)
    expect(next.status).toBe('not-a-barrier')
    expect(next.history.at(-1)!.note).toBe('Checked by hand: not a barrier. Measured 7.1:1 against the photo.')
    expect(confirmReview(next, 'keyboard', '', DATE)).toBe(next) // only needs-review items change
  })
})

describe('effects on the report, progress and statement', () => {
  const pages = [home, tickets]
  const base = scanToIssues(pages)
  const eng = buildScanEngagement(pages, { today: DATE })
  const acrOf = (list: Issue[]) => buildAcr(list, CRITERIA, eng.notApplicable, { automatedOnly: true })
  const row = (list: Issue[], sc: string) => acrOf(list).rows.find((r) => r.criterion.sc === sc)!

  it('a confirmed 3.3.1 finding makes 3.3.1 Does not support; before that it is Not evaluated', () => {
    expect(row(base, '3.3.1').conformance).toBe('not-evaluated')
    const blocker = createFinding(finding({ sc: '3.3.1', severity: 'blocker', title: 'Errors are shown only in red' }), base, DATE)
    expect(row([...base, blocker], '3.3.1').conformance).toBe('does-not-support')
  })

  it('a dismissed review item does not count; a confirmed one does', () => {
    const review = base.filter((i) => i.status === 'needs-review' && i.sc.includes('1.4.3'))
    const others = base.filter((i) => !review.includes(i) && !i.sc.includes('1.4.3'))
    const dismissed = review.map((i) => dismissReview(i, 'Checked with a colour picker', DATE))
    const r1 = row([...others, ...dismissed], '1.4.3')
    expect(r1.conformance).toBe('not-evaluated')
    expect(r1.needsReview).toHaveLength(0)
    expect(r1.unresolved).toHaveLength(0)

    const confirmed = review.map((i) => confirmReview(i, 'keyboard', '', DATE))
    // Same element on both pages (shared template) and serious, so confirming it means Does not support.
    expect(confirmed.every((i) => i.siteWide)).toBe(true)
    expect(row([...others, ...confirmed], '1.4.3').conformance).toBe('does-not-support')
  })

  it('progress and the statement follow confirm and dismiss', () => {
    const [first, second] = base.filter((i) => i.status === 'needs-review')
    const list = base.map((i) =>
      i === first ? confirmReview(i, 'nvda', '', DATE) : i === second ? dismissReview(i, 'Passes', DATE) : i,
    )
    const counts = countByStatus(list)
    expect(counts['not-a-barrier']).toBe(1)
    expect(counts['needs-review']).toBe(base.filter((i) => i.status === 'needs-review').length - 2)
    expect(percentDone(counts)).toBe(0)
    expect(remediationQueue(list).some((i) => i.id === first.id)).toBe(true)
    expect(remediationQueue(list).some((i) => i.id === second.id)).toBe(false)
    // Best-practice improvements are not barriers, so progress leaves them out.
    expect(rollupByJourney(list).find((r) => r.journey === 'other')!.total).toBe(list.filter((i) => !isBestPractice(i)).length)
    const limits = knownLimitations(list).flatMap((g) => g.items)
    const scanBarriers = base.filter(isBarrier).length
    expect(limits).toHaveLength(scanBarriers + 1) // the confirmed item joins, the dismissed one does not
    const statement = generateStatement(
      { organisation: '', jurisdiction: 'canada', email: '', phone: '', responseDays: 5, date: DATE },
      list,
      eng,
    )
    expect(statement.sections.find((s) => s.heading === 'Known limitations')!.paragraphs[0]).toContain(`${limits.length} barriers`)
  })

  it('counts automated and manual finds separately', () => {
    const manual = createFinding(finding(), base, DATE)
    const confirmedReview = confirmReview(base.find((i) => i.status === 'needs-review')!, 'nvda', '', DATE)
    const list = [...base.filter((i) => i.id !== confirmedReview.id), confirmedReview, manual]
    const barriersFromScan = base.filter(isBarrier).length
    expect(findingSplit(list)).toEqual({ automated: barriersFromScan + 1, manual: 1 })
  })
})

describe('issues caption', () => {
  const base = scanToIssues([home, tickets])
  const barriers = base.filter(isBarrier).length
  const improvements = base.filter(isImprovement).length
  const review = base.filter((i) => i.status === 'needs-review').length

  it('counts barriers, best-practice improvements and items to review separately', () => {
    expect(barriers + improvements + review).toBe(base.length)
    expect(countCaption(base, base)).toBe(`${barriers} barriers, ${improvements} best-practice improvements and ${review} items to review`)
    expect(countCaption(SEED_ISSUES, SEED_ISSUES)).toBe(`${SEED_ISSUES.length} barriers`)
    const one = [base.find((i) => i.status === 'needs-review')!]
    expect(countCaption(one, one)).toBe('0 barriers and 1 item to review')
  })

  it('says how many are shown when filtered, and counts dismissed items', () => {
    const shown = base.slice(0, 3)
    expect(countCaption(shown, base)).toBe(`Showing 3 of ${base.length}: 3 barriers`)
    const withDismissed = base.map((i) => (i.status === 'needs-review' ? dismissReview(i, 'Passes', DATE) : i))
    expect(countCaption(withDismissed, withDismissed)).toBe(`${barriers} barriers and ${improvements} best-practice improvements, ${review} dismissed`)
  })
})

describe('ledger store: findings per engagement', () => {
  let storage: MemoryStorage
  beforeEach(() => {
    storage = new MemoryStorage()
    vi.stubGlobal('localStorage', storage)
    setActivePinia(createPinia())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('adds, edits and deletes a finding on the sample, and keeps it after a reload', () => {
    const ledger = useLedger()
    const added = ledger.addFinding(finding({ journey: 'checkout', page: '/checkout/' }))
    expect(added.id).toBe('MF-001')
    expect(ledger.issues.at(-1)!.id).toBe('MF-001')
    expect(ledger.changedCount).toBe(1)

    setActivePinia(createPinia())
    const reloaded = useLedger()
    expect(reloaded.byId.get('MF-001')!.title).toBe(added.title)
    expect(reloaded.issues).toHaveLength(SEED_ISSUES.length + 1)

    reloaded.editFinding('MF-001', { ...findingToInput(added), title: 'Edited title' })
    setActivePinia(createPinia())
    expect(useLedger().byId.get('MF-001')!.title).toBe('Edited title')

    const again = useLedger()
    expect(again.deleteFinding('HL-001')).toBe(false) // seed issues cannot be deleted
    expect(again.deleteFinding('MF-001')).toBe(true)
    setActivePinia(createPinia())
    expect(useLedger().byId.has('MF-001')).toBe(false)
  })

  it('reset removes findings added to the sample', () => {
    const ledger = useLedger()
    ledger.addFinding(finding())
    ledger.reset()
    expect(ledger.issues).toHaveLength(SEED_ISSUES.length)
    setActivePinia(createPinia())
    expect(useLedger().issues).toHaveLength(SEED_ISSUES.length)
  })

  it('keeps findings with the scan they were added to', () => {
    const ledger = useLedger()
    const scanId = ledger.addScan(buildScanEngagement([home]), scanToIssues([home]))
    const f = ledger.addFinding(finding())
    const review = ledger.issues.find((i) => i.status === 'needs-review')!
    ledger.confirmItem(review.id, 'nvda', 'Checked on the live page')
    expect(ledger.deleteFinding(review.id)).toBe(false) // scanned issues cannot be deleted

    ledger.switchTo(SAMPLE_ID)
    expect(ledger.byId.has(f.id)).toBe(false)

    setActivePinia(createPinia())
    const reloaded = useLedger()
    reloaded.switchTo(scanId)
    expect(reloaded.byId.get(f.id)!.manual).toBeDefined()
    expect(reloaded.byId.get(review.id)!.status).toBe('open')
  })

  it('dismissing in the store requires a note', () => {
    const ledger = useLedger()
    ledger.addScan(buildScanEngagement([home]), scanToIssues([home]))
    const review = ledger.issues.find((i) => i.status === 'needs-review')!
    expect(ledger.dismissItem(review.id, '')).toBeUndefined()
    expect(ledger.dismissItem(review.id, 'Passes at 4.8:1')!.status).toBe('not-a-barrier')
  })
})
