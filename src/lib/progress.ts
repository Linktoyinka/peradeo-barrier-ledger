import type { Issue, Journey, Method, Status } from '../types'
import { AUTOMATED, JOURNEY_PRIORITY, METHODS, SEVERITY_RANK, isBarrier, isBestPractice, journeysIn } from './meta'

export type StatusCounts = Record<Status, number>

export interface JourneyProgress {
  journey: Journey
  counts: StatusCounts
  total: number
  /** Fixed and retested, as a share of confirmed issues that will be fixed (won't fix and needs review excluded). */
  percentDone: number
  blockersOpen: number
}

function emptyCounts(): StatusCounts {
  return { 'needs-review': 0, open: 0, 'in-remediation': 0, 'fixed-retested': 0, 'wont-fix': 0, 'not-a-barrier': 0 }
}

export function countByStatus(issues: Issue[]): StatusCounts {
  const counts = emptyCounts()
  for (const i of issues) counts[i.status]++
  return counts
}

export function percentDone(counts: StatusCounts): number {
  const fixable = counts.open + counts['in-remediation'] + counts['fixed-retested']
  return fixable === 0 ? 100 : Math.round((counts['fixed-retested'] / fixable) * 100)
}

/** Progress per journey. Best-practice improvements are left out: they are not barriers. */
export function rollupByJourney(all: Issue[]): JourneyProgress[] {
  const issues = all.filter((i) => !isBestPractice(i))
  return journeysIn(all).map((journey) => {
    const inJourney = issues.filter((i) => i.journey === journey)
    const counts = countByStatus(inJourney)
    return {
      journey,
      counts,
      total: inJourney.length,
      percentDone: percentDone(counts),
      blockersOpen: inJourney.filter((i) => i.severity === 'blocker' && i.status !== 'fixed-retested' && isBarrier(i)).length,
    }
  })
}

export interface ScannerSplit {
  total: number
  automated: number
  manualOnly: number
  percentManualOnly: number
  byMethod: { method: Method; count: number; automated: boolean }[]
}

/** How many barriers automated tools flagged versus those found only by manual and assistive-technology testing. */
export function scannerSplit(all: Issue[]): ScannerSplit {
  // Items still waiting for review, or dismissed, are not barriers.
  const issues = all.filter(isBarrier)
  const automated = issues.filter((i) => i.foundBy.some((m) => AUTOMATED.has(m))).length
  const manualOnly = issues.length - automated
  return {
    total: issues.length,
    automated,
    manualOnly,
    percentManualOnly: issues.length ? Math.round((manualOnly / issues.length) * 100) : 0,
    byMethod: METHODS.map((method) => ({
      method,
      count: issues.filter((i) => i.foundBy.includes(method)).length,
      automated: AUTOMATED.has(method),
    })).filter((m) => m.count > 0),
  }
}

/** Unresolved, fixable barriers in the step 2 order: checkout first, then by severity. Best-practice improvements are listed separately. */
export function remediationQueue(issues: Issue[]): Issue[] {
  return issues
    .filter((i) => (i.status === 'open' || i.status === 'in-remediation') && !isBestPractice(i))
    .sort(
      (a, b) =>
        JOURNEY_PRIORITY[a.journey] - JOURNEY_PRIORITY[b.journey] ||
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        a.id.localeCompare(b.id),
    )
}
