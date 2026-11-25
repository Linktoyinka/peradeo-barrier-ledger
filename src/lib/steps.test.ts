import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import googleJson from './scan/fixtures/google-home.json'
import peradeoJson from './scan/fixtures/peradeo-home.json'
import homeJson from './scan/fixtures/w3c-bad-home.json'
import type { ScanPageResult } from './scan/types'
import type { Issue, StepState } from '../types'
import { buildScanEngagement, scanToIssues } from './scan/convert'
import { confirmReview, dismissReview } from './findings'
import {
  approvePlan,
  autoSync,
  blockers,
  closeEngagement,
  completeAudit,
  completedOn,
  coveredCriteria,
  DONE,
  initialScanState,
  reopenEngagement,
  skipToTesting,
  stateFor,
} from './steps'
import { buildAcr } from './acr'
import { generateStatement, statementPlainText } from './statement'
import { CRITERIA } from '../data/wcag'
import { SEED_ISSUES } from '../data/issues'
import { engagement as SAMPLE } from '../data/engagement'
import { useLedger } from '../stores/ledger'

const google = googleJson as ScanPageResult
const peradeo = peradeoJson as ScanPageResult
const w3c = homeJson as ScanPageResult
const DAY = '2026-11-25'

const ok = (r: ReturnType<typeof completeAudit>): StepState => {
  if (!r.ok) throw new Error(r.error)
  return r.state
}
const settleReview = (issues: Issue[]) => issues.map((i) => (i.status === 'needs-review' ? dismissReview(i, 'Checked by hand', DAY) : i))
const fixAll = (issues: Issue[]) => issues.map((i) => (i.status === 'open' || i.status === 'in-remediation' ? { ...i, status: 'fixed-retested' as const } : i))

describe('step 1: audit', () => {
  const issues = scanToIssues([google])
  const start = initialScanState(buildScanEngagement([google], { today: DAY }))

  it('starts on step 1 with a logged start', () => {
    expect(start.current).toBe(1)
    expect(start.timeline).toEqual([{ step: 1, at: DAY, by: 'Automated scan', kind: 'start', note: 'Automated scan finished; the audit starts.' }])
  })

  it('is blocked while items need review', () => {
    expect(blockers(start, issues)).toEqual(['2 items still need review'])
    const r = completeAudit(start, issues, { checks: ['keyboard'], note: '', at: DAY })
    expect(r).toEqual({ ok: false, error: '2 items still need review.' })
    expect(blockers(start, [confirmReview(issues.find((i) => i.status === 'needs-review')!, 'nvda', '', DAY)])).toEqual([])
  })

  it('needs at least one manual check, then moves to step 2 and records the checks', () => {
    const settled = settleReview(issues)
    expect(completeAudit(start, settled, { checks: [], note: '', at: DAY })).toEqual({ ok: false, error: 'Choose at least one manual check that was done.' })
    const next = ok(completeAudit(start, settled, { checks: ['nvda', 'keyboard'], note: 'Home page only.', at: DAY }))
    expect(next.current).toBe(2)
    expect(next.manualChecks).toEqual({ checks: ['keyboard', 'nvda'], at: DAY, note: 'Home page only.' })
    expect(next.timeline.at(-1)).toEqual({
      step: 1,
      at: DAY,
      by: 'You',
      kind: 'complete',
      note: 'Audit complete. Manual checks: Keyboard only, NVDA. Home page only.',
    })
    expect(completedOn(next, 1)).toBe(DAY)
  })
})

describe('step 2: strategy', () => {
  const issues = settleReview(scanToIssues([w3c]))
  const step2 = ok(completeAudit(initialScanState(buildScanEngagement([w3c], { today: DAY })), issues, { checks: ['keyboard'], note: '', at: DAY }))

  it('approves a plan with a future target date', () => {
    expect(approvePlan(step2, issues, { target: '', note: '', at: DAY })).toEqual({ ok: false, error: 'Enter the target date for remediation.' })
    expect(approvePlan(step2, issues, { target: DAY, note: '', at: DAY })).toEqual({ ok: false, error: 'The target date must be in the future.' })
    const next = ok(approvePlan(step2, issues, { target: '2027-01-29', note: '', at: DAY }))
    expect(next).toMatchObject({ current: 3, remediationTarget: '2027-01-29' })
    expect(next.timeline.at(-1)!.note).toMatch(/^Remediation plan approved for \d+ barriers, target 2027-01-29\.$/)
  })

  it('offers a skip only when no barrier is open', () => {
    expect(skipToTesting(step2, issues, DAY)).toEqual({ ok: false, error: 'Open barriers need a remediation plan first.' })
    const none = fixAll(issues)
    expect(approvePlan(step2, none, { target: '2027-01-29', note: '', at: DAY }).ok).toBe(false)
    const next = ok(skipToTesting(step2, none, DAY))
    expect(next.current).toBe(4)
    expect(next.timeline.at(-1)).toMatchObject({ step: 2, kind: 'skip' })
  })
})

describe('steps 3 and 4: automatic moves, close and reopen', () => {
  const issues = settleReview(scanToIssues([w3c]))
  const step3 = ok(
    approvePlan(ok(completeAudit(initialScanState(buildScanEngagement([w3c])), issues, { checks: ['keyboard'], note: '', at: DAY })), issues, {
      target: '2027-01-29',
      note: '',
      at: DAY,
    }),
  )

  it('waits while barriers are open, then moves to step 4 by itself', () => {
    expect(autoSync(step3, issues, DAY)).toBeNull()
    const open = issues.filter((i) => i.status === 'open' && !i.scan?.bestPractice).length
    expect(blockers(step3, issues)).toEqual([`${open} barriers are still open`])
    // Won't fix counts as closed too.
    const closed = fixAll(issues).map((i, n) => (n === 0 && i.status === 'fixed-retested' ? { ...i, status: 'wont-fix' as const } : i))
    const moved = autoSync(step3, closed, DAY)!
    expect(moved.notice).toBe('All barriers closed, so final retest is next.')
    expect(moved.state.current).toBe(4)
    expect(moved.state.timeline.at(-1)).toMatchObject({ step: 3, kind: 'auto-advance', by: 'Barrier Ledger' })
  })

  it('moves back to step 3 when a barrier is reopened on step 4 or after closing', () => {
    const step4 = autoSync(step3, fixAll(issues), DAY)!.state
    const reopened = fixAll(issues).map((i, n) => (n === 0 ? { ...i, status: 'open' as const } : i))
    const back = autoSync(step4, reopened, DAY)!
    expect(back.state.current).toBe(3)
    expect(back.notice).toBe('1 barrier is open again, so the engagement is back on remediation.')

    const done = ok(closeEngagement(step4, fixAll(issues), DAY))
    expect(autoSync(done, reopened, DAY)!.state).toMatchObject({ current: 3, closedAt: undefined })
  })

  it('closes only when every barrier is closed and nothing waits for review, and can reopen', () => {
    const step4 = autoSync(step3, fixAll(issues), DAY)!.state
    const withReview = [...fixAll(issues), { ...issues[0], id: 'AX-999', status: 'needs-review' as const }]
    expect(closeEngagement(step4, withReview, DAY)).toEqual({ ok: false, error: '1 item still needs review.' })
    const done = ok(closeEngagement(step4, fixAll(issues), DAY))
    expect(done).toMatchObject({ current: DONE, closedAt: DAY })
    const again = ok(reopenEngagement(done, '2026-11-26', 'New page added'))
    expect(again).toMatchObject({ current: 4, closedAt: undefined })
    expect(again.timeline.at(-1)).toMatchObject({ kind: 'reopen', note: 'Engagement reopened. New page added' })
    expect(reopenEngagement(again, DAY).ok).toBe(false)
  })
})

describe('ACR after manual checks', () => {
  it('maps recorded checks to the documented criteria only', () => {
    const map = coveredCriteria(['keyboard', 'nvda', 'zoom', 'contrast'])
    expect([...map.keys()].sort()).toEqual(['1.1.1', '1.3.1', '2.1.1', '2.1.2', '2.4.3', '2.4.4', '2.4.7', '4.1.2'])
  })

  it('says Supports only for covered criteria with no findings; everything else stays Not evaluated', () => {
    const issues = settleReview(scanToIssues([google]))
    const eng = buildScanEngagement([google], { today: DAY })
    const acr = buildAcr(issues, CRITERIA, {}, { automatedOnly: false, coverage: eng.coverage, manual: { checks: ['keyboard', 'nvda'], at: DAY } })
    const supports = acr.rows.filter((r) => r.conformance === 'supports').map((r) => r.criterion.sc).sort()
    expect(supports).toEqual(['1.1.1', '1.3.1', '2.1.1', '2.1.2', '2.4.3', '2.4.4', '2.4.7', '4.1.2'])
    expect(acr.counts['not-evaluated']).toBe(CRITERIA.length - 8)
    expect(acr.rows.find((r) => r.criterion.sc === '2.1.1')!.remarks).toBe('Covered by the manual Keyboard only check recorded on 2026-11-25, with no open barriers.')
    expect(acr.rows.find((r) => r.criterion.sc === '1.4.3')!.remarks).toContain('The recorded manual checks do not cover this criterion.')
  })

  it('a covered criterion with an open barrier still fails, and one with an item in review is not evaluated', () => {
    const issues = scanToIssues([peradeo]) // 2.5.3 and 1.4.3 in review, nothing open
    const confirmed = issues.map((i) => (i.sc.includes('2.5.3') ? confirmReview(i, 'keyboard', '', DAY) : i))
    const acr = buildAcr(confirmed, CRITERIA, {}, { manual: { checks: ['keyboard', 'nvda'], at: DAY } })
    expect(acr.rows.find((r) => r.criterion.sc === '2.5.3')!.conformance).not.toBe('supports')
    const w3cIssues = scanToIssues([w3c])
    const acr2 = buildAcr(w3cIssues, CRITERIA, {}, { manual: { checks: ['nvda'], at: DAY } })
    expect(acr2.rows.find((r) => r.criterion.sc === '1.1.1')!.conformance).toBe('does-not-support') // image-alt is open
  })

  it('the statement names the manual checks once the audit is complete', () => {
    const issues = settleReview(scanToIssues([google]))
    const eng = buildScanEngagement([google], { today: DAY })
    const state = ok(completeAudit(initialScanState(eng), issues, { checks: ['keyboard', 'nvda'], note: '', at: DAY }))
    const text = statementPlainText(
      generateStatement({ organisation: '', jurisdiction: 'canada', email: '', phone: '', responseDays: 5, date: DAY }, issues, {
        ...eng,
        automatedOnly: false,
        stepState: state,
      }),
    )
    expect(text).toContain('we checked by hand with: Keyboard only and NVDA')
    expect(text).toContain('We have not yet confirmed full conformance')
    expect(text).not.toContain('fully conforms')
  })
})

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

describe('store: steps per engagement', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage())
    setActivePinia(createPinia())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('the sample shows step 3 with steps 1 and 2 completed on their dates', () => {
    const ledger = useLedger()
    expect(ledger.steps.current).toBe(3)
    expect(ledger.engagement.currentStep).toBe(3)
    expect(completedOn(ledger.steps, 1)).toBe('2026-10-23')
    expect(completedOn(ledger.steps, 2)).toBe('2026-10-30')
    expect(stateFor(SAMPLE)).toBe(SAMPLE.stepState)
  })

  it('closing every sample barrier moves it to step 4, it can be closed, and reset restores step 3', () => {
    const ledger = useLedger()
    for (const i of SEED_ISSUES) if (i.status === 'open' || i.status === 'in-remediation') ledger.setStatus(i.id, 'fixed-retested', '')
    expect(ledger.steps.current).toBe(4)
    expect(ledger.stepNotice).toBe('All barriers closed, so final retest is next.')
    expect(ledger.closeEngagement().ok).toBe(true)
    expect(ledger.isClosed).toBe(true)

    setActivePinia(createPinia())
    const reloaded = useLedger()
    expect(reloaded.steps.current).toBe(DONE)
    reloaded.reset()
    expect(reloaded.steps.current).toBe(3)
    setActivePinia(createPinia())
    expect(useLedger().steps.current).toBe(3)
  })

  it('runs a scan through every step and keeps the timeline after a reload', () => {
    const ledger = useLedger()
    ledger.addScan(buildScanEngagement([google], { today: DAY }), scanToIssues([google]))
    expect(ledger.steps.current).toBe(1)
    expect(ledger.engagement.automatedOnly).toBe(true)
    for (const i of ledger.issues.filter((x) => x.status === 'needs-review')) ledger.dismissItem(i.id, 'Checked by hand')
    expect(ledger.completeAudit(['keyboard', 'nvda'], '').ok).toBe(true)
    expect(ledger.engagement.automatedOnly).toBe(false)
    // Google has no barriers, so the plan is skipped.
    expect(ledger.approvePlan('2027-01-29', '').ok).toBe(false)
    expect(ledger.skipToTesting().ok).toBe(true)
    expect(ledger.closeEngagement().ok).toBe(true)

    setActivePinia(createPinia())
    const reloaded = useLedger()
    expect(reloaded.steps.current).toBe(DONE)
    expect(reloaded.steps.timeline.map((e) => e.kind)).toEqual(['start', 'complete', 'skip', 'close'])
    expect(reloaded.engagement.stepState!.manualChecks!.checks).toEqual(['keyboard', 'nvda'])
    reloaded.switchTo('sample')
    expect(reloaded.steps.current).toBe(3) // steps are per engagement
  })
})
