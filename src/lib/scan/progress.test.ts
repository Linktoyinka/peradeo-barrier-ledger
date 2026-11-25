import { describe, expect, it } from 'vitest'
import homeJson from './fixtures/w3c-bad-home.json'
import ticketsJson from './fixtures/w3c-bad-tickets.json'
import type { ScanPageResult } from './types'
import { scanToIssues } from './convert'
import { isBarrier, isImprovement } from '../meta'
import {
  averagePageMs,
  DEFAULT_PAGE_MS,
  estimateRemainingMs,
  formatDuration,
  formatDurationLong,
  formatEstimate,
  percentDone,
  runningTotals,
  scanSummary,
} from './progress'

const home = homeJson as ScanPageResult
const tickets = ticketsJson as ScanPageResult

describe('duration formatting', () => {
  it.each([
    [0, '0 s'],
    [999, '0 s'],
    [12_400, '12 s'],
    [60_000, '1 min'],
    [72_900, '1 min 12 s'],
    [3_725_000, '1 h 2 min'],
    [-5, '0 s'],
  ])('%i ms is %s', (ms, text) => expect(formatDuration(ms)).toBe(text))

  it('has a spoken form for screen readers', () => {
    expect(formatDurationLong(72_000)).toBe('1 minute 12 seconds')
    expect(formatDurationLong(1_000)).toBe('1 second')
    expect(formatDurationLong(120_000)).toBe('2 minutes')
  })
})

describe('time remaining estimate', () => {
  it('uses 15 s per page before any page is done', () => {
    expect(averagePageMs([])).toBe(DEFAULT_PAGE_MS)
    expect(estimateRemainingMs({ durations: [], queued: 4 })).toBe(60_000)
    // The page in flight counts for what is left of its expected time.
    expect(estimateRemainingMs({ durations: [], queued: 4, currentElapsedMs: 5_000 })).toBe(70_000)
  })

  it('switches to the average of finished pages', () => {
    expect(estimateRemainingMs({ durations: [8_000, 12_000], queued: 3, currentElapsedMs: 4_000 })).toBe(36_000)
  })

  it('never goes negative when the current page runs long', () => {
    expect(estimateRemainingMs({ durations: [6_000], queued: 0, currentElapsedMs: 20_000 })).toBe(0)
    expect(estimateRemainingMs({ durations: [6_000], queued: 2, currentElapsedMs: 20_000 })).toBe(12_000)
  })

  it('rounds the label so it does not jitter, and says it is approximate', () => {
    expect(formatEstimate(43_200)).toBe('About 45 s left')
    expect(formatEstimate(1_200)).toBe('About 5 s left')
    expect(formatEstimate(96_000)).toBe('About 1 min 40 s left')
    expect(formatEstimate(0)).toBe('Almost done')
  })

  it('computes percent done', () => {
    expect(percentDone(0, 5)).toBe(0)
    expect(percentDone(2, 5)).toBe(40)
    expect(percentDone(3, 3)).toBe(100)
    expect(percentDone(1, 0)).toBe(0)
  })
})

describe('running totals', () => {
  it('counts barriers, review items and severities like the ledger does', () => {
    const t = runningTotals([home, tickets])
    const issues = scanToIssues([home, tickets])
    const barriers = issues.filter(isBarrier)
    expect(t.barriers).toBe(barriers.length)
    expect(t.improvements).toBe(issues.filter(isImprovement).length)
    expect(t.review).toBe(issues.filter((i) => i.status === 'needs-review').length)
    for (const s of ['blocker', 'serious', 'moderate', 'minor'] as const) {
      expect(t.bySeverity[s], s).toBe(barriers.filter((i) => i.severity === s).length)
    }
    expect(runningTotals([])).toEqual({ barriers: 0, improvements: 0, review: 0, frames: 0, bySeverity: { blocker: 0, serious: 0, moderate: 0, minor: 0 } })
  })

  it('writes the finished summary', () => {
    expect(scanSummary({ pages: 5, elapsedMs: 72_000, barriers: 41, review: 6 })).toBe('Scanned 5 pages in 1 min 12 s: 41 barriers and 6 items to review.')
    expect(scanSummary({ pages: 1, elapsedMs: 9_000, barriers: 1, review: 0, failed: 2 })).toBe(
      'Scanned 1 page in 9 s: 1 barrier and 0 items to review. 2 pages could not be scanned.',
    )
    expect(scanSummary({ pages: 1, elapsedMs: 9_000, barriers: 0, improvements: 4, review: 1, frames: 1 })).toBe(
      'Scanned 1 page in 9 s: 0 barriers, 4 best-practice improvements and 1 item to review. 1 embedded frame could not be scanned.',
    )
  })
})
