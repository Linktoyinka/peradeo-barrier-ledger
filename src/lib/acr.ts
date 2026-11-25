import type { Criterion, Issue, Level } from '../types'

export type Conformance = 'supports' | 'partially-supports' | 'does-not-support' | 'not-applicable'

export const CONFORMANCE_LABEL: Record<Conformance, string> = {
  supports: 'Supports',
  'partially-supports': 'Partially supports',
  'does-not-support': 'Does not support',
  'not-applicable': 'Not applicable',
}

export interface AcrRow {
  criterion: Criterion
  conformance: Conformance
  /** Issues mapped to this criterion that are not fixed and retested (includes won't fix). */
  unresolved: Issue[]
  /** Issues mapped to this criterion that are fixed and retested. */
  resolved: Issue[]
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

/**
 * Conformance for one criterion, from the issues mapped to it.
 *
 * - No unresolved issues: Supports, or Not applicable when the content type does not exist on the site.
 * - Any unresolved blocker, or an unresolved serious barrier in a shared template (site-wide): Does not support.
 * - Otherwise: Partially supports.
 */
export function conformanceFor(issues: Issue[], notApplicable: boolean): Conformance {
  const unresolved = issues.filter((i) => !isResolved(i))
  if (unresolved.length === 0) {
    return notApplicable && issues.length === 0 ? 'not-applicable' : 'supports'
  }
  const severe = unresolved.some((i) => i.severity === 'blocker' || (i.siteWide && i.severity === 'serious'))
  return severe ? 'does-not-support' : 'partially-supports'
}

function remarksFor(row: Omit<AcrRow, 'remarks'>, naReason: string | undefined): string {
  if (row.conformance === 'not-applicable') return naReason ?? 'Not applicable to this site.'
  const parts: string[] = []
  if (row.unresolved.length) {
    const list = row.unresolved.map((i) => `${i.title} (${i.id}${i.status === 'wont-fix' ? ", won't fix" : ''})`).join('; ')
    parts.push(`Known barriers: ${list}.`)
  }
  if (row.resolved.length) {
    const ids = row.resolved.map((i) => i.id).join(', ')
    parts.push(`${row.resolved.length} barrier${row.resolved.length === 1 ? '' : 's'} fixed and retested (${ids}).`)
  }
  if (!parts.length) parts.push('No barriers found in the tested journeys.')
  return parts.join(' ')
}

export function buildAcr(issues: Issue[], criteria: Criterion[], notApplicable: Record<string, string>): AcrSummary {
  const empty = (): Record<Conformance, number> => ({
    supports: 0,
    'partially-supports': 0,
    'does-not-support': 0,
    'not-applicable': 0,
  })
  const counts = empty()
  const byLevel: Record<Level, Record<Conformance, number>> = { A: empty(), AA: empty() }

  const rows = criteria.map((criterion) => {
    const mapped = issues.filter((i) => i.sc.includes(criterion.sc))
    const base = {
      criterion,
      conformance: conformanceFor(mapped, criterion.sc in notApplicable),
      unresolved: mapped.filter((i) => !isResolved(i)),
      resolved: mapped.filter(isResolved),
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
