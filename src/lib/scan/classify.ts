// What an axe result becomes in the ledger: a barrier, a best-practice improvement, an item a person must
// review, or a note about scan coverage. One place, so the ledger, the live totals and the report agree.

import { mapRuleToCriteria } from './criteria'
import type { ScanNode, ScanPageResult } from './types'

export type RuleClass = 'barrier' | 'best-practice' | 'review' | 'coverage'

/** Results that describe what the scan could not reach, not a problem on the page. */
export const COVERAGE_RULES = new Set(['frame-tested'])

export const EXPERIMENTAL_NOTE = 'axe marks this rule as experimental, so a person must confirm it.'

/**
 * Rules whose failures are confirmed by hand even though axe 4.14 does not tag them experimental.
 * label-content-name-mismatch compares visible text with the accessible name and is easily thrown by
 * icon fonts, ligatures and visually hidden text.
 */
export const CONFIRM_BY_HAND: Record<string, string> = {
  'label-content-name-mismatch':
    'This check compares visible text with the accessible name and is easily misled by icon fonts and hidden text, so a person must confirm it.',
}

export interface Classified {
  cls: RuleClass
  /** Why a failed rule was moved to review. */
  note?: string
  experimental?: boolean
}

export function classifyRule(rule: { id: string; tags: string[] }, kind: 'violation' | 'incomplete'): Classified {
  if (COVERAGE_RULES.has(rule.id)) return { cls: 'coverage' }
  if (kind === 'incomplete') return { cls: 'review' }
  if (rule.tags.includes('experimental')) return { cls: 'review', note: EXPERIMENTAL_NOTE, experimental: true }
  if (CONFIRM_BY_HAND[rule.id]) return { cls: 'review', note: CONFIRM_BY_HAND[rule.id] }
  return { cls: mapRuleToCriteria(rule.id, rule.tags).bestPractice ? 'best-practice' : 'barrier' }
}

/** Undecided reasons for one node: from the API when present, otherwise the lines of axe's summary. */
export function nodeReasons(node: ScanNode): string[] {
  if (node.reasons?.length) return node.reasons
  return node.failureSummary
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^Fix (any|all) of the following:?$/i.test(l))
}

export interface ReasonGroup {
  reason: string
  /** Elements with this reason, among those the scan returned (up to 25 per rule). */
  count: number
  selectors: string[]
}

/** Groups elements by reason, most common first, with the first few selectors for each. */
export function groupReasons(nodes: ScanNode[], selectorsShown = 3): ReasonGroup[] {
  const map = new Map<string, ReasonGroup>()
  for (const node of nodes) {
    for (const reason of new Set(nodeReasons(node))) {
      const g = map.get(reason) ?? { reason, count: 0, selectors: [] }
      g.count++
      if (g.selectors.length < selectorsShown) g.selectors.push(node.target)
      map.set(reason, g)
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count)
}

/** Frames axe could not get into, across pages. */
export function frameCoverage(pages: ScanPageResult[]): { frames: number; pages: number } {
  let frames = 0
  let withFrames = 0
  for (const p of pages) {
    const n = [...p.violations, ...p.incomplete].filter((r) => COVERAGE_RULES.has(r.id)).reduce((sum, r) => sum + Math.max(r.nodeCount, r.nodes.length), 0)
    frames += n
    if (n) withFrames++
  }
  return { frames, pages: withFrames }
}

/**
 * "1 embedded frame could not be scanned." or '' when there were none. The scanner runs axe in the top
 * page only, so every iframe (maps, video players, payment fields) is outside what it checked.
 */
export function frameNote(c: { frames: number; pages: number }, pageCount: number): string {
  if (!c.frames) return ''
  const frames = c.frames === 1 ? '1 embedded frame' : `${c.frames} embedded frames`
  const where = pageCount > 1 ? ` (on ${c.pages === 1 ? '1 page' : `${c.pages} pages`})` : ''
  return `${frames} could not be scanned${where}. Frames such as maps, videos and payment fields need manual testing.`
}
