// Timing, estimates and running totals for the live scan view. Pure, so it can be tested.

import type { Severity } from '../../types'
import { severityFor } from './criteria'
import { classifyRule, frameCoverage, frameNote } from './classify'
import { findingsSentence, plural } from '../text'
import type { ScanPageResult } from './types'

/** Used for the estimate until the first page has finished. */
export const DEFAULT_PAGE_MS = 15_000

/** "0 s", "12 s", "1 min 12 s", "1 h 3 min". Rounds down to whole seconds. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h) return `${h} h ${m} min`
  if (m) return s ? `${m} min ${s} s` : `${m} min`
  return `${s} s`
}

/** Spoken form for screen readers: "1 minute 12 seconds". */
export function formatDurationLong(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  if (m && s) return `${part(m, 'minute')} ${part(s, 'second')}`
  if (m) return part(m, 'minute')
  return part(s, 'second')
}

export function averagePageMs(durations: number[]): number {
  return durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : DEFAULT_PAGE_MS
}

/**
 * Estimated time left: the average page time so far (or 15 s before any page is done) for each page
 * still queued, plus what is left of that average for the page being scanned now.
 */
export function estimateRemainingMs(input: { durations: number[]; queued: number; currentElapsedMs?: number }): number {
  const avg = averagePageMs(input.durations)
  const current = input.currentElapsedMs === undefined ? 0 : Math.max(avg - input.currentElapsedMs, 0)
  return Math.round(avg * Math.max(input.queued, 0) + current)
}

/** "About 45 s left" style estimate, rounded so it does not jitter: to 5 s under a minute, then to 10 s. */
export function formatEstimate(ms: number): string {
  if (ms <= 0) return 'Almost done'
  const step = ms < 60_000 ? 5_000 : 10_000
  const rounded = Math.max(step, Math.round(ms / step) * step)
  return `About ${formatDuration(rounded)} left`
}

export function percentDone(done: number, total: number): number {
  return total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 0
}

export interface RunningTotals {
  /** One per axe rule per page, as they become issues in the ledger. */
  barriers: number
  /** Best-practice findings: not WCAG failures, so not barriers. */
  improvements: number
  review: number
  /** Embedded frames axe could not scan. */
  frames: number
  /** Barriers only. */
  bySeverity: Record<Severity, number>
}

/** Totals for finished pages, classified exactly as the ledger will file them. */
export function runningTotals(pages: ScanPageResult[]): RunningTotals {
  const bySeverity: Record<Severity, number> = { blocker: 0, serious: 0, moderate: 0, minor: 0 }
  let barriers = 0
  let improvements = 0
  let review = 0
  for (const page of pages) {
    for (const [kind, rules] of [['violation', page.violations], ['incomplete', page.incomplete]] as const) {
      for (const rule of rules) {
        const c = classifyRule(rule, kind).cls
        if (c === 'barrier') {
          barriers++
          bySeverity[severityFor(rule.impact, false)]++
        } else if (c === 'best-practice') improvements++
        else if (c === 'review') review++
      }
    }
  }
  return { barriers, improvements, review, frames: frameCoverage(pages).frames, bySeverity }
}

/** "Scanned 5 pages in 1 min 12 s: 41 barriers, 3 best-practice improvements and 6 items to review." */
export function scanSummary(input: {
  pages: number
  elapsedMs: number
  barriers: number
  improvements?: number
  review: number
  failed?: number
  frames?: number
}): string {
  let text = `Scanned ${plural(input.pages, 'page')} in ${formatDuration(input.elapsedMs)}: ${findingsSentence(
    { barriers: input.barriers, improvements: input.improvements ?? 0, review: input.review },
    'short',
  )}.`
  if (input.failed) text += ` ${plural(input.failed, 'page')} could not be scanned.`
  const frames = frameNote({ frames: input.frames ?? 0, pages: 1 }, 1)
  if (frames) text += ` ${frames.split('. ')[0]}.`
  return text
}
