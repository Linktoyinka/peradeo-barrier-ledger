// axe rule -> WCAG 2.2 success criteria, and axe impact -> ledger severity.
//
// Criteria come from axe's own wcagNNN tags. Rules axe files as best practice map to no criterion:
// they are useful findings but not WCAG failures, so they never count against conformance. A related
// criterion is recorded for context only.

import type { Severity } from '../../types'
import { CRITERIA_BY_SC } from '../../data/wcag'
import { SEVERITY_RANK } from '../meta'
import type { AxeImpact } from './types'

export interface CriterionMapping {
  /** WCAG 2.2 A or AA criteria, primary first. Empty for best-practice rules. */
  sc: string[]
  bestPractice: boolean
  relatedSc?: string
  note: string
}

/** "wcag1410" -> "1.4.10". Level tags such as "wcag21aa" and "wcag2a" are ignored. */
export function tagToSc(tag: string): string | null {
  const m = /^wcag(\d)(\d)(\d{1,2})$/.exec(tag)
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null
}

/** Best-practice rules with the nearest criterion and why the rule is not a failure on its own. */
const BEST_PRACTICE: Record<string, { related?: string; note: string }> = {
  region: {
    related: '2.4.1',
    note: 'Content outside landmarks is not a WCAG failure by itself. Landmarks are one way to meet 2.4.1 Bypass Blocks and help screen reader users move around the page.',
  },
  'landmark-one-main': {
    related: '2.4.1',
    note: 'A missing main landmark is not a WCAG failure by itself, but it is the usual way to let people jump to the content (2.4.1 Bypass Blocks).',
  },
  'landmark-no-duplicate-main': { related: '1.3.1', note: 'More than one main landmark confuses landmark navigation. Not a WCAG failure by itself.' },
  'landmark-no-duplicate-banner': { related: '1.3.1', note: 'More than one banner landmark confuses landmark navigation. Not a WCAG failure by itself.' },
  'landmark-no-duplicate-contentinfo': { related: '1.3.1', note: 'More than one contentinfo landmark confuses landmark navigation. Not a WCAG failure by itself.' },
  'landmark-unique': { related: '1.3.1', note: 'Landmarks of the same type need different names to be told apart. Not a WCAG failure by itself.' },
  'landmark-banner-is-top-level': { related: '1.3.1', note: 'A nested banner landmark is announced in the wrong place. Not a WCAG failure by itself.' },
  'landmark-contentinfo-is-top-level': { related: '1.3.1', note: 'A nested contentinfo landmark is announced in the wrong place. Not a WCAG failure by itself.' },
  'landmark-main-is-top-level': { related: '1.3.1', note: 'A nested main landmark is announced in the wrong place. Not a WCAG failure by itself.' },
  'landmark-complementary-is-top-level': { related: '1.3.1', note: 'A nested complementary landmark is announced in the wrong place. Not a WCAG failure by itself.' },
  'heading-order': {
    related: '1.3.1',
    note: 'Skipped heading levels are not a WCAG failure by themselves. Check that the headings still describe the structure of the page (1.3.1).',
  },
  'page-has-heading-one': { related: '1.3.1', note: 'A page without a level-one heading is harder to scan with a screen reader. Not a WCAG failure by itself.' },
  'empty-heading': { related: '1.3.1', note: 'An empty heading is announced as a heading with no text. Treated as best practice by axe.' },
  'empty-table-header': { related: '1.3.1', note: 'An empty table header gives no context to the cells under it. Treated as best practice by axe.' },
  'skip-link': { related: '2.4.1', note: 'A skip link whose target is missing does nothing. Treated as best practice by axe.' },
  tabindex: { related: '2.4.3', note: 'A positive tabindex changes the focus order away from the reading order. Check 2.4.3 Focus Order manually.' },
  accesskeys: { note: 'Duplicate access keys make shortcuts unpredictable. Not a WCAG failure by itself.' },
  'image-redundant-alt': { related: '1.1.1', note: 'Alt text that repeats nearby text is read twice. Not a WCAG failure by itself.' },
  'label-title-only': { related: '3.3.2', note: 'A field named only by its title attribute has no visible label. Check 3.3.2 Labels or Instructions manually.' },
  'meta-viewport-large': { related: '1.4.4', note: 'A low maximum zoom limits magnification on phones. Treated as best practice by axe.' },
  'aria-allowed-role': { related: '4.1.2', note: 'A role that does not suit the element can confuse assistive technology. Treated as best practice by axe.' },
  'aria-dialog-name': { related: '4.1.2', note: 'A dialog without a name is announced without context. Treated as best practice by axe.' },
  'aria-treeitem-name': { related: '4.1.2', note: 'A tree item without a name is announced without context. Treated as best practice by axe.' },
  'aria-text': { related: '4.1.2', note: 'role="text" can hide focusable content from screen readers. Treated as best practice by axe.' },
  'presentation-role-conflict': { related: '4.1.2', note: 'A presentational role is ignored when the element is focusable or has global ARIA. Treated as best practice by axe.' },
  'focus-order-semantics': { related: '2.4.3', note: 'A focusable element without a suitable role. Treated as experimental by axe.' },
  'scrollable-region-focusable': { related: '2.1.1', note: 'A scrolling area that cannot be reached by keyboard. Check 2.1.1 Keyboard manually.' },
  'frame-tested': { note: 'axe could not test inside these frames (usually third-party embeds). Test their content manually.' },
  'table-duplicate-name': { related: '1.3.1', note: 'A table caption and summary that say the same thing are read twice. Not a WCAG failure by itself.' },
  'identical-links-same-purpose': { related: '2.4.4', note: 'Links with the same name go to different places. This is a Level AAA check (2.4.9).' },
}

export function mapRuleToCriteria(ruleId: string, tags: string[]): CriterionMapping {
  const inScope: string[] = []
  const outOfScope: string[] = []
  for (const tag of tags) {
    const sc = tagToSc(tag)
    if (!sc) continue
    if (CRITERIA_BY_SC[sc]) {
      if (!inScope.includes(sc)) inScope.push(sc)
    } else if (!outOfScope.includes(sc)) {
      outOfScope.push(sc)
    }
  }
  const outNote = outOfScope.length
    ? `axe also tags ${outOfScope.join(', ')}, which ${outOfScope.length === 1 ? 'is' : 'are'} not a WCAG 2.2 Level A or AA criterion.`
    : ''

  if (inScope.length) {
    return { sc: inScope, bestPractice: false, note: outNote }
  }
  const bp = BEST_PRACTICE[ruleId]
  const base = bp?.note ?? 'axe files this rule as best practice. It is not a WCAG 2.2 Level A or AA failure by itself.'
  return {
    sc: [],
    bestPractice: true,
    relatedSc: bp?.related,
    note: [base, outNote].filter(Boolean).join(' '),
  }
}

const IMPACT_TO_SEVERITY: Record<AxeImpact, Severity> = {
  critical: 'blocker',
  serious: 'serious',
  moderate: 'moderate',
  minor: 'minor',
}

/**
 * axe impact to ledger severity. Missing impact becomes moderate. Best-practice findings are capped at
 * moderate, because the remediation queue and the ACR treat blockers as WCAG failures.
 */
export function severityFor(impact: AxeImpact | null | undefined, bestPractice: boolean): Severity {
  const base = (impact && IMPACT_TO_SEVERITY[impact]) || 'moderate'
  if (bestPractice && SEVERITY_RANK[base] > SEVERITY_RANK.moderate) return 'moderate'
  return base
}
