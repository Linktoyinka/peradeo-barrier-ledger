import type { Criterion, Issue, Level } from '../types'
import { isBarrier } from './meta'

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
  remarks: string
}

export interface AcrSummary {
  rows: AcrRow[]
  counts: Record<Conformance, number>
  byLevel: Record<Level, Record<Conformance, number>>
}

export function isResolved(issue: Issue): boolean {
  return issue.status === 'fixed-retested'
}

export interface AcrOptions {
  /** Only automated testing has been done, so a criterion with no confirmed barrier is "not evaluated". */
  automatedOnly?: boolean
}

/**
 * Conformance for one criterion, from the issues mapped to it.
 *
 * - No unresolved issues: Supports, or Not applicable when the content type does not exist on the site.
 * - Any unresolved blocker, or an unresolved serious barrier in a shared template (site-wide): Does not support.
 * - Otherwise: Partially supports.
 */
export function conformanceFor(issues: Issue[], notApplicable: boolean, options: AcrOptions = {}): Conformance {
  const confirmed = issues.filter(isBarrier)
  const unresolved = confirmed.filter((i) => !isResolved(i))
  if (unresolved.length === 0) {
    if (notApplicable && confirmed.length === 0) return 'not-applicable'
    return options.automatedOnly ? 'not-evaluated' : 'supports'
  }
  const severe = unresolved.some((i) => i.severity === 'blocker' || (i.siteWide && i.severity === 'serious'))
  return severe ? 'does-not-support' : 'partially-supports'
}

function remarksFor(row: Omit<AcrRow, 'remarks'>, naReason: string | undefined): string {
  if (row.conformance === 'not-applicable') return naReason ?? 'Not applicable to this site.'
  const parts: string[] = []
  if (row.conformance === 'not-evaluated') {
    parts.push('No barrier found by automated testing. Manual testing is needed before this can be reported as supported.')
  }
  if (row.unresolved.length) {
    const list = row.unresolved.map((i) => `${i.title} (${i.id}${i.status === 'wont-fix' ? ", won't fix" : ''})`).join('; ')
    parts.push(`Known barriers: ${list}.`)
  }
  if (row.resolved.length) {
    const ids = row.resolved.map((i) => i.id).join(', ')
    parts.push(`${row.resolved.length} barrier${row.resolved.length === 1 ? '' : 's'} fixed and retested (${ids}).`)
  }
  if (row.needsReview.length) {
    const n = row.needsReview.length
    parts.push(`${n} automated result${n === 1 ? ' needs' : 's need'} manual review (${row.needsReview.map((i) => i.id).join(', ')}).`)
  }
  if (!parts.length) parts.push('No barriers found in the tested journeys.')
  return parts.join(' ')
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

  const rows = criteria.map((criterion) => {
    // Dismissed items (not a barrier) are left out entirely.
    const mapped = issues.filter((i) => i.sc.includes(criterion.sc) && i.status !== 'not-a-barrier')
    const confirmed = mapped.filter(isBarrier)
    const base = {
      criterion,
      conformance: conformanceFor(mapped, criterion.sc in notApplicable, options),
      unresolved: confirmed.filter((i) => !isResolved(i)),
      resolved: confirmed.filter(isResolved),
      needsReview: mapped.filter((i) => i.status === 'needs-review'),
    }
    const row: AcrRow = { ...base, remarks: remarksFor(base, notApplicable[criterion.sc]) }
    counts[row.conformance]++
    byLevel[criterion.level][row.conformance]++
    return row
  })

  return { rows, counts, byLevel }
}

/** Plain-text summary for pasting into an email or a procurement form. */
export function acrPlainText(summary: AcrSummary, meta: { client: string; standard: string; date: string }): string {
  const lines = [
    `Accessibility Conformance Report (draft): ${meta.client}`,
    `Standard: ${meta.standard}. Report date: ${meta.date}.`,
    '',
    `Supports: ${summary.counts.supports}`,
    `Partially supports: ${summary.counts['partially-supports']}`,
    `Does not support: ${summary.counts['does-not-support']}`,
    `Not applicable: ${summary.counts['not-applicable']}`,
    ...(summary.counts['not-evaluated'] ? [`Not evaluated (automated testing only): ${summary.counts['not-evaluated']}`] : []),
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
