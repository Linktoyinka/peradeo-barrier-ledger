import type { AutomatedCoverage, Criterion, Issue, Level, ManualCheck } from '../types'
import { CHECK_LABEL, coveredCriteria } from './steps'
import { isBarrier } from './meta'
import { mapRuleToCriteria } from './scan/criteria'
import { plural, verb } from './text'

/** 'not-evaluated' is used only for automated-only engagements: no barrier found does not mean the criterion is met. */
export type Conformance = 'supports' | 'partially-supports' | 'does-not-support' | 'not-applicable' | 'not-evaluated'

export const CONFORMANCE_LABEL: Record<Conformance, string> = {
  supports: 'Supports',
  'partially-supports': 'Partially supports',
  'does-not-support': 'Does not support',
  'not-applicable': 'Not applicable',
  'not-evaluated': 'Not evaluated',
}

export interface AcrRow {
  criterion: Criterion
  conformance: Conformance
  /** Issues mapped to this criterion that are not fixed and retested (includes won't fix). */
  unresolved: Issue[]
  /** Issues mapped to this criterion that are fixed and retested. */
  resolved: Issue[]
  /** Automated results a person still has to confirm. They never decide conformance. */
  needsReview: Issue[]
  /** What automated testing showed, when the scan recorded passed rules. */
  automated?: AutomatedResult
  remarks: string
}

/**
 * - findings: confirmed barriers or items to review are mapped here.
 * - passed: at least one axe rule for this criterion passed and nothing failed.
 * - nothing-to-test: rules for it ran but found nothing to check (for example no video on the pages).
 * - not-testable: no axe rule covers this criterion.
 */
export type AutomatedResult = 'findings' | 'passed' | 'nothing-to-test' | 'not-testable'

export interface AcrSummary {
  rows: AcrRow[]
  counts: Record<Conformance, number>
  byLevel: Record<Level, Record<Conformance, number>>
  /** Present when the engagement has pass data: how many criteria automated checks passed, could not test, or found issues for. */
  automated?: { passed: number; manualOnly: number; withFindings: number }
}

export function isResolved(issue: Issue): boolean {
  return issue.status === 'fixed-retested'
}

export interface AcrOptions {
  /** Only automated testing has been done, so a criterion with no confirmed barrier is "not evaluated". */
  automatedOnly?: boolean
  /** Rules axe ran and passed, from the scan. Without it the remarks use plain wording. */
  coverage?: AutomatedCoverage
  /**
   * Manual checks recorded when a scanned engagement's audit was completed. When set, a criterion can be
   * "Supports" only if a recorded check covers it (see CHECK_COVERAGE in steps.ts) and nothing is open or
   * waiting for review; every other criterion without findings stays "Not evaluated".
   */
  manual?: { checks: ManualCheck[]; at: string }
}

const RULES_NAMED = 4

function ruleList(ids: string[]): string {
  const shown = ids.slice(0, RULES_NAMED).join(', ')
  return ids.length > RULES_NAMED ? `${shown} and ${ids.length - RULES_NAMED} more` : shown
}

/** Rules that map to each criterion, from the scan's coverage. Experimental rules are left out. */
export function rulesByCriterion(coverage: AutomatedCoverage): Map<string, AutomatedCoverage['rules']> {
  const map = new Map<string, AutomatedCoverage['rules']>()
  for (const rule of coverage.rules) {
    if (rule.tags.includes('experimental')) continue
    for (const sc of mapRuleToCriteria(rule.id, rule.tags).sc) map.set(sc, [...(map.get(sc) ?? []), rule])
  }
  return map
}

function automatedResult(row: Omit<AcrRow, 'remarks' | 'automated'>, rules: AutomatedCoverage['rules']): AutomatedResult {
  if (row.unresolved.length || row.resolved.length || row.needsReview.length) return 'findings'
  if (rules.some((r) => r.passedOn.length)) return 'passed'
  return rules.length ? 'nothing-to-test' : 'not-testable'
}

function automatedRemark(result: AutomatedResult, rules: AutomatedCoverage['rules']): string {
  const passed = rules.filter((r) => r.passedOn.length)
  switch (result) {
    case 'passed': {
      const pages = new Set(passed.flatMap((r) => r.passedOn)).size
      return `Automated checks passed on ${plural(pages, 'page')} (rules: ${ruleList(passed.map((r) => r.id))}). A person still needs to confirm this.`
    }
    case 'nothing-to-test':
      return `Automated checks found nothing to test for this (rules: ${ruleList(rules.map((r) => r.id))}). Manual testing needed.`
    case 'not-testable':
      return 'Not testable automatically. Manual testing needed.'
    default:
      return passed.length ? `Automated checks passed on other elements (rules: ${ruleList(passed.map((r) => r.id))}).` : ''
  }
}

/**
 * Conformance for one criterion, from the issues mapped to it.
 *
 * - No unresolved issues: Supports, or Not applicable when the content type does not exist on the site.
 * - Any unresolved blocker, or an unresolved serious barrier in a shared template (site-wide): Does not support.
 * - Otherwise: Partially supports.
 */
export function conformanceFor(issues: Issue[], notApplicable: boolean, options: AcrOptions = {}, manuallyCovered = false): Conformance {
  const confirmed = issues.filter(isBarrier)
  const unresolved = confirmed.filter((i) => !isResolved(i))
  if (unresolved.length === 0) {
    if (notApplicable && confirmed.length === 0) return 'not-applicable'
    if (options.manual) {
      const waiting = issues.some((i) => i.status === 'needs-review')
      return manuallyCovered && !waiting ? 'supports' : 'not-evaluated'
    }
    return options.automatedOnly ? 'not-evaluated' : 'supports'
  }
  const severe = unresolved.some((i) => i.severity === 'blocker' || (i.siteWide && i.severity === 'serious'))
  return severe ? 'does-not-support' : 'partially-supports'
}

function remarksFor(
  row: Omit<AcrRow, 'remarks'>,
  naReason: string | undefined,
  rules?: AutomatedCoverage['rules'],
  manual?: { checks: ManualCheck[]; at: string; covering: ManualCheck[] },
): string {
  if (row.conformance === 'not-applicable') return naReason ?? 'Not applicable to this site.'
  const parts: string[] = []
  if (row.conformance === 'supports' && manual?.covering.length) {
    parts.push(`Covered by the manual ${manual.covering.map((c) => CHECK_LABEL[c]).join(' and ')} check recorded on ${manual.at}, with no open barriers.`)
  }
  if (row.conformance === 'not-evaluated') {
    if (row.automated && rules) parts.push(automatedRemark(row.automated, rules))
    else parts.push('No barrier found by automated testing. Manual testing is needed before this can be reported as supported.')
    if (manual) parts.push(manual.covering.length ? 'Covered by a recorded manual check once the items in review are settled.' : 'The recorded manual checks do not cover this criterion.')
  }
  if (row.unresolved.length) {
    const list = row.unresolved.map((i) => `${i.title} (${i.id}${i.status === 'wont-fix' ? ", won't fix" : ''})`).join('; ')
    parts.push(`Known barriers: ${list}.`)
  }
  if (row.resolved.length) {
    const ids = row.resolved.map((i) => i.id).join(', ')
    parts.push(`${plural(row.resolved.length, 'barrier')} fixed and retested (${ids}).`)
  }
  if (row.needsReview.length) {
    const n = row.needsReview.length
    parts.push(`${plural(n, 'automated result')} ${verb(n, 'needs', 'need')} manual review (${row.needsReview.map((i) => i.id).join(', ')}).`)
  }
  if (!parts.filter(Boolean).length) parts.push('No barriers found in the tested journeys.')
  return parts.filter(Boolean).join(' ')
}

export function buildAcr(
  issues: Issue[],
  criteria: Criterion[],
  notApplicable: Record<string, string>,
  options: AcrOptions = {},
): AcrSummary {
  const empty = (): Record<Conformance, number> => ({
    supports: 0,
    'partially-supports': 0,
    'does-not-support': 0,
    'not-applicable': 0,
    'not-evaluated': 0,
  })
  const counts = empty()
  const byLevel: Record<Level, Record<Conformance, number>> = { A: empty(), AA: empty() }
  const useCoverage = (options.automatedOnly || options.manual) && options.coverage
  const manualMap = options.manual ? coveredCriteria(options.manual.checks) : undefined
  const coverageMap = useCoverage ? rulesByCriterion(options.coverage!) : undefined
  const automated = { passed: 0, manualOnly: 0, withFindings: 0 }

  const rows = criteria.map((criterion) => {
    // Dismissed items (not a barrier) are left out entirely.
    const mapped = issues.filter((i) => i.sc.includes(criterion.sc) && i.status !== 'not-a-barrier')
    const confirmed = mapped.filter(isBarrier)
    const base = {
      criterion,
      conformance: conformanceFor(mapped, criterion.sc in notApplicable, options, !!manualMap?.get(criterion.sc)?.length),
      unresolved: confirmed.filter((i) => !isResolved(i)),
      resolved: confirmed.filter(isResolved),
      needsReview: mapped.filter((i) => i.status === 'needs-review'),
    }
    const rules = coverageMap?.get(criterion.sc) ?? []
    const result = coverageMap ? automatedResult(base, rules) : undefined
    if (result === 'passed') automated.passed++
    else if (result === 'findings') automated.withFindings++
    else if (result) automated.manualOnly++
    const withResult = { ...base, ...(result ? { automated: result } : {}) }
    const manual = options.manual ? { ...options.manual, covering: manualMap?.get(criterion.sc) ?? [] } : undefined
    const row: AcrRow = { ...withResult, remarks: remarksFor(withResult, notApplicable[criterion.sc], coverageMap ? rules : undefined, manual) }
    counts[row.conformance]++
    byLevel[criterion.level][row.conformance]++
    return row
  })

  return { rows, counts, byLevel, ...(coverageMap ? { automated } : {}) }
}

/** "Automated checks passed: 18 criteria · Need manual testing only: 30 · With findings: 7". */
export function automatedSummaryLine(a: NonNullable<AcrSummary['automated']>): string {
  return `Automated checks passed: ${plural(a.passed, 'criterion', 'criteria')} · Need manual testing only: ${a.manualOnly} · With findings: ${a.withFindings}`
}

/** Plain-text summary for pasting into an email or a procurement form. */
export function acrPlainText(summary: AcrSummary, meta: { client: string; standard: string; date: string; final?: boolean }): string {
  const lines = [
    `Accessibility Conformance Report (${meta.final ? 'final' : 'draft'}): ${meta.client}`,
    `Standard: ${meta.standard}. Report date: ${meta.date}.`,
    '',
    `Supports: ${summary.counts.supports}`,
    `Partially supports: ${summary.counts['partially-supports']}`,
    `Does not support: ${summary.counts['does-not-support']}`,
    `Not applicable: ${summary.counts['not-applicable']}`,
    ...(summary.counts['not-evaluated'] ? [`Not evaluated (automated testing only): ${summary.counts['not-evaluated']}`] : []),
    ...(summary.automated ? [automatedSummaryLine(summary.automated)] : []),
    '',
  ]
  const notFull = summary.rows.filter((r) => r.conformance === 'partially-supports' || r.conformance === 'does-not-support')
  if (notFull.length) {
    lines.push('Criteria not fully supported:')
    for (const r of notFull) {
      lines.push(`- ${r.criterion.sc} ${r.criterion.name} (Level ${r.criterion.level}): ${CONFORMANCE_LABEL[r.conformance]}. ${r.remarks}`)
    }
  } else {
    lines.push('All applicable criteria are supported.')
  }
  return lines.join('\n')
}
