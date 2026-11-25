import { describe, expect, it } from 'vitest'
import googleJson from './fixtures/google-home.json'
import peradeoJson from './fixtures/peradeo-home.json'
import w3cJson from './fixtures/w3c-bad-home.json'
import type { ScanPageResult, ScanRule } from './types'
import { automatedCoverage, buildScanEngagement, scanToIssues } from './convert'
import { classifyRule, CONFIRM_BY_HAND, EXPERIMENTAL_NOTE, frameCoverage, frameNote, groupReasons, nodeReasons } from './classify'
import { runningTotals } from './progress'
import { acrPlainText, automatedSummaryLine, buildAcr } from '../acr'
import { countCaption } from '../findings'
import { percentDone, countByStatus, remediationQueue, rollupByJourney } from '../progress'
import { generateStatement, knownLimitations } from '../statement'
import { findingsSentence, listJoin, plural, verb } from '../text'
import { isBarrier, isImprovement } from '../meta'
import { CRITERIA } from '../../data/wcag'

// Real axe-core 4.14.1 output (with passed rules and undecided reasons), saved with scripts/scan-local.ts.
const google = googleJson as ScanPageResult
const peradeo = peradeoJson as ScanPageResult
const w3c = w3cJson as ScanPageResult // saved before passes were recorded
const DATE = '2026-11-25'

const acrFor = (pages: ScanPageResult[]) => {
  const issues = scanToIssues(pages)
  const eng = buildScanEngagement(pages, { today: DATE })
  return { issues, eng, acr: buildAcr(issues, CRITERIA, eng.notApplicable, { automatedOnly: true, coverage: eng.coverage }) }
}

describe('plural helper', () => {
  it('agrees with the count', () => {
    expect(plural(1, 'barrier')).toBe('1 barrier')
    expect(plural(0, 'barrier')).toBe('0 barriers')
    expect(plural(2, 'criterion', 'criteria')).toBe('2 criteria')
    expect(verb(1, 'is', 'are')).toBe('is')
    expect(verb(3, 'is', 'are')).toBe('are')
    expect(listJoin(['a'])).toBe('a')
    expect(listJoin(['a', 'b', 'c'])).toBe('a, b and c')
  })

  it('writes the findings sentence, leaving out zero improvements', () => {
    expect(findingsSentence({ barriers: 0, improvements: 4, review: 2 })).toBe('0 barriers, 4 best-practice improvements and 2 items that need manual review')
    expect(findingsSentence({ barriers: 1, improvements: 0, review: 1 })).toBe('1 barrier and 1 item that needs manual review')
    expect(findingsSentence({ barriers: 3, improvements: 1, review: 0 }, 'short')).toBe('3 barriers, 1 best-practice improvement and 0 items to review')
  })
})

describe('classifying axe results', () => {
  const rule = (id: string, tags: string[]) => ({ id, tags })
  it('sorts each result into barrier, best practice, review or coverage', () => {
    expect(classifyRule(rule('image-alt', ['wcag2a', 'wcag111']), 'violation')).toEqual({ cls: 'barrier' })
    expect(classifyRule(rule('region', ['best-practice']), 'violation')).toEqual({ cls: 'best-practice' })
    expect(classifyRule(rule('color-contrast', ['wcag2aa', 'wcag143']), 'incomplete')).toEqual({ cls: 'review' })
    expect(classifyRule(rule('frame-tested', ['best-practice', 'review-item']), 'incomplete')).toEqual({ cls: 'coverage' })
  })

  it('sends experimental rules, and rules on the confirm-by-hand list, to review', () => {
    expect(classifyRule(rule('p-as-heading', ['wcag2a', 'wcag131', 'experimental']), 'violation')).toEqual({
      cls: 'review',
      note: EXPERIMENTAL_NOTE,
      experimental: true,
    })
    expect(classifyRule(rule('label-content-name-mismatch', ['wcag21a', 'wcag253']), 'violation')).toEqual({
      cls: 'review',
      note: CONFIRM_BY_HAND['label-content-name-mismatch'],
    })
  })
})

describe('google.com: best-practice findings are not barriers', () => {
  const issues = scanToIssues([google])

  it('files 0 barriers, 4 best-practice improvements and 2 items to review', () => {
    expect(issues.filter(isBarrier)).toHaveLength(0)
    expect(issues.filter(isImprovement).map((i) => i.scan!.ruleId).sort()).toEqual(['label-title-only', 'landmark-one-main', 'page-has-heading-one', 'region'])
    expect(issues.filter((i) => i.status === 'needs-review').map((i) => i.scan!.ruleId).sort()).toEqual(['bypass', 'color-contrast'])
    expect(countCaption(issues, issues)).toBe('0 barriers, 4 best-practice improvements and 2 items to review')
    expect(runningTotals([google])).toMatchObject({ barriers: 0, improvements: 4, review: 2, frames: 0 })
  })

  it('keeps improvements out of the fix queue, progress, percentages and the statement', () => {
    expect(remediationQueue(issues)).toHaveLength(0)
    expect(rollupByJourney(issues).reduce((n, r) => n + r.total, 0)).toBe(2) // only the two review items
    expect(percentDone(countByStatus(issues.filter(isBarrier)))).toBe(100)
    expect(knownLimitations(issues)).toHaveLength(0)
    const eng = buildScanEngagement([google], { today: DATE })
    const s = generateStatement({ organisation: '', jurisdiction: 'canada', email: '', phone: '', responseDays: 5, date: DATE }, issues, eng)
    const known = s.sections.find((x) => x.heading === 'Known limitations')!.paragraphs
    expect(known[0]).toBe('Automated testing found no barriers. Manual testing has not been done yet.')
    expect(known[1]).toBe('Automated testing also suggested 4 best-practice improvements. They are not a failure of WCAG, so they are not listed here.')
  })

  it('explains why axe could not decide, grouped by reason', () => {
    const bypass = issues.find((i) => i.scan!.ruleId === 'bypass')!
    expect(bypass.scan!.reasons!.map((r) => r.reason)).toEqual(['No valid skip link found', 'Page does not have a heading', 'Page does not have a landmark region'])
    const contrast = issues.find((i) => i.scan!.ruleId === 'color-contrast')!
    expect(contrast.scan!.reasons![0]).toMatchObject({
      reason: "Element's background color could not be determined due to a background image",
      count: 2,
    })
    expect(contrast.scan!.reasons![0].selectors).toHaveLength(2)
  })
})

describe('peradeo.com: experimental-style results and frames', () => {
  const { issues, eng, acr } = acrFor([peradeo])

  it('puts the 2.5.3 result in review, with the reason', () => {
    const mismatch = issues.find((i) => i.scan!.ruleId === 'label-content-name-mismatch')!
    expect(mismatch.status).toBe('needs-review')
    expect(mismatch.foundBy).toEqual(['axe-review'])
    expect(mismatch.sc).toEqual(['2.5.3'])
    expect(mismatch.scan!.reviewNote).toBe(CONFIRM_BY_HAND['label-content-name-mismatch'])
    expect(mismatch.scan!.reasons![0].reason).toMatch(/^This check compares visible text/)
    expect(mismatch.after).toBe('')
    expect(acr.rows.find((r) => r.criterion.sc === '2.5.3')!.conformance).toBe('not-evaluated')
  })

  it('records frame-tested as coverage, not an issue', () => {
    expect(issues.some((i) => i.scan!.ruleId === 'frame-tested')).toBe(false)
    expect(frameCoverage([peradeo])).toEqual({ frames: 2, pages: 1 })
    expect(eng.coverageNotes).toEqual(['2 embedded frames could not be scanned. Frames such as maps, videos and payment fields need manual testing.'])
    expect(frameNote({ frames: 1, pages: 1 }, 3)).toBe('1 embedded frame could not be scanned (on 1 page). Frames such as maps, videos and payment fields need manual testing.')
    expect(runningTotals([peradeo]).frames).toBe(2)
  })

  it('says which automated checks passed, and which criteria no rule can test', () => {
    const row = (sc: string) => acr.rows.find((r) => r.criterion.sc === sc)!
    expect(row('1.1.1')).toMatchObject({ conformance: 'not-evaluated', automated: 'passed' })
    expect(row('1.1.1').remarks).toMatch(/^Automated checks passed on 1 page \(rules: [a-z-]+.*\)\. A person still needs to confirm this\.$/)
    expect(row('1.1.1').remarks).toContain('image-alt')
    expect(row('1.3.3')).toMatchObject({ automated: 'not-testable', remarks: 'Not testable automatically. Manual testing needed.' })
    expect(row('1.2.2')).toMatchObject({ automated: 'nothing-to-test' })
    expect(row('1.2.2').remarks).toMatch(/^Automated checks found nothing to test for this \(rules: video-caption\)/)
    expect(row('1.4.3')).toMatchObject({ automated: 'findings' })
    expect(row('1.4.3').remarks).toMatch(/needs manual review/)

    const a = acr.automated!
    expect(a.passed + a.manualOnly + a.withFindings).toBe(CRITERIA.length)
    expect(a.withFindings).toBe(2) // 1.4.3 contrast and 2.5.3, both in review
    expect(automatedSummaryLine(a)).toBe(`Automated checks passed: ${a.passed} criteria · Need manual testing only: ${a.manualOnly} · With findings: 2`)
    expect(acrPlainText(acr, { client: eng.client, standard: eng.standard, date: DATE })).toContain('Automated checks passed:')
  })

  it('lists passed rules without node HTML', () => {
    const cov = automatedCoverage([peradeo])!
    expect(cov.pages).toBe(1)
    const imageAlt = cov.rules.find((r) => r.id === 'image-alt')!
    expect(imageAlt).toEqual({ id: 'image-alt', tags: expect.any(Array), passedOn: [0], ranOn: [0] })
  })
})

describe('experimental rules and the ACR', () => {
  it('an unconfirmed experimental failure does not make a criterion partially supported', () => {
    const experimental: ScanRule = {
      id: 'p-as-heading',
      impact: 'serious',
      tags: ['cat.semantics', 'wcag2a', 'wcag131', 'experimental'],
      help: 'Styled p elements must not be used as headings',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/p-as-heading',
      description: 'Ensure bold, italic text and font-size is not used to style p elements as a heading',
      nodeCount: 1,
      nodes: [{ target: 'p.title', html: '<p class="title"><b>Our services</b></p>', failureSummary: 'Fix all of the following:\n  Styling is used to indicate a heading' }],
    }
    const page: ScanPageResult = { ...google, violations: [experimental], incomplete: [] }
    const { issues, acr } = acrFor([page])
    expect(issues[0]).toMatchObject({ status: 'needs-review', title: expect.stringMatching(/^Check: /) })
    expect(issues[0].scan!.reviewNote).toBe(EXPERIMENTAL_NOTE)
    expect(issues[0].whyItFails).toContain(EXPERIMENTAL_NOTE)
    expect(acr.rows.find((r) => r.criterion.sc === '1.3.1')!.conformance).toBe('not-evaluated')
    expect(acr.counts['partially-supports'] + acr.counts['does-not-support']).toBe(0)
  })
})

describe('older saved scans without pass data', () => {
  it('fall back to the plain Not evaluated wording', () => {
    expect(w3c.passes).toBeUndefined()
    const { eng, acr } = acrFor([w3c])
    expect(eng.coverage).toBeUndefined()
    expect(acr.automated).toBeUndefined()
    const row = acr.rows.find((r) => r.criterion.sc === '2.1.1')!
    expect(row.conformance).toBe('not-evaluated')
    expect(row.remarks).toBe('No barrier found by automated testing. Manual testing is needed before this can be reported as supported.')
  })

  it('derive undecided reasons from the failure summary when the API sent none', () => {
    const node = { target: 'a', html: '<a>', failureSummary: "Fix any of the following:\n  Element's background color could not be determined due to a background image" }
    expect(nodeReasons(node)).toEqual(["Element's background color could not be determined due to a background image"])
    const groups = groupReasons([node, { ...node, target: 'b' }, { target: 'c', html: '', failureSummary: '', reasons: ['Other reason'] }])
    expect(groups.map((g) => [g.reason, g.count, g.selectors])).toEqual([
      ["Element's background color could not be determined due to a background image", 2, ['a', 'b']],
      ['Other reason', 1, ['c']],
    ])
  })
})
