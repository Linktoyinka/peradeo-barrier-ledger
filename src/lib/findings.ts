// Manual findings and the review of automated "needs review" items. Pure functions; the store calls them.

import type { AssistiveTech, CodeLang, Issue, Journey, Method, Retest, Severity } from '../types'
import { CRITERIA_BY_SC } from '../data/wcag'
import { JOURNEYS, MANUAL_METHODS, METHOD_LABEL, SEVERITIES, isBarrier, isImprovement } from './meta'
import { listJoin, plural } from './text'

export interface FindingInput {
  /** Page URL or name, for example "/checkout/" or "Product page template". */
  page: string
  journey: Journey
  sc: string
  severity: Severity
  method: Method
  title: string
  whyItFails: string
  impact: string
  lang: CodeLang
  before: string
  after: string
  remediation: string
}

export type FindingField = keyof FindingInput
export type FindingErrors = Partial<Record<FindingField, string>>

export const MANUAL_ID_PREFIX = 'MF'

export function emptyFinding(journey: Journey = 'browse'): FindingInput {
  return {
    page: '',
    journey,
    sc: '',
    severity: 'serious',
    method: 'keyboard',
    title: '',
    whyItFails: '',
    impact: '',
    lang: 'html',
    before: '',
    after: '',
    remediation: '',
  }
}

/** Field errors in form order, so the error summary lists them top to bottom. */
export function validateFinding(input: FindingInput): FindingErrors {
  const e: FindingErrors = {}
  if (!input.page.trim()) e.page = 'Enter the page URL or the name of the page or template.'
  if (!JOURNEYS.includes(input.journey)) e.journey = 'Choose a journey.'
  if (!CRITERIA_BY_SC[input.sc]) e.sc = 'Choose the WCAG 2.2 criterion this fails.'
  if (!SEVERITIES.includes(input.severity)) e.severity = 'Choose a severity.'
  if (!MANUAL_METHODS.includes(input.method)) e.method = 'Choose how the barrier was found.'
  if (!input.title.trim()) e.title = 'Enter a short title that says what is wrong.'
  else if (input.title.trim().length > 140) e.title = 'Keep the title under 140 characters.'
  if (!input.whyItFails.trim()) e.whyItFails = 'Describe what fails.'
  if (!input.impact.trim()) e.impact = 'Describe who it affects and how.'
  if (input.after.trim() && input.after.trim() === input.before.trim()) e.after = 'The suggested fix is the same as the before code.'
  return e
}

/** MF-001, MF-002 … continuing after the highest manual ID in the engagement. */
export function nextFindingId(issues: Issue[]): string {
  const max = issues.reduce((n, i) => {
    const m = new RegExp(`^${MANUAL_ID_PREFIX}-(\\d+)$`).exec(i.id)
    return m ? Math.max(n, Number(m[1])) : n
  }, 0)
  return `${MANUAL_ID_PREFIX}-${String(max + 1).padStart(3, '0')}`
}

const NOT_RUN: Record<AssistiveTech, Retest> = {
  'nvda-firefox': { result: 'not-run' },
  'voiceover-safari': { result: 'not-run' },
  keyboard: { result: 'not-run' },
}

function sentence(text: string): string {
  const t = text.trim()
  return /[.!?]$/.test(t) ? t : `${t}.`
}

function fields(input: FindingInput) {
  return {
    title: input.title.trim(),
    sc: [input.sc],
    journey: input.journey,
    page: input.page.trim(),
    severity: input.severity,
    foundBy: [input.method],
    whyItFails: input.whyItFails.trim(),
    impact: input.impact.trim(),
    limitation: sentence(input.title),
    lang: input.lang,
    before: input.before.replace(/\s+$/, ''),
    after: input.after.replace(/\s+$/, ''),
    remediation: input.remediation.trim(),
  }
}

export function createFinding(input: FindingInput, existing: Issue[], date: string): Issue {
  return {
    id: nextFindingId(existing),
    ...fields(input),
    siteWide: false,
    template: 'Not identified yet',
    selector: '',
    status: 'open',
    retests: { ...NOT_RUN },
    history: [{ date, actor: 'You', status: 'open', note: `Logged by hand. Found with ${METHOD_LABEL[input.method]}.` }],
    manual: { createdAt: date },
  }
}

/** Applies form edits to a manual finding and records the edit. Status and retests are kept. */
export function updateFinding(issue: Issue, input: FindingInput, date: string): Issue {
  if (!issue.manual) throw new Error(`${issue.id} is not a manual finding`)
  return {
    ...issue,
    ...fields(input),
    history: [...issue.history, { date, actor: 'You', status: null, note: 'Finding edited.' }],
  }
}

export function findingToInput(issue: Issue): FindingInput {
  const method = issue.foundBy.find((m) => MANUAL_METHODS.includes(m)) ?? 'inspection'
  return {
    page: issue.page,
    journey: issue.journey,
    sc: issue.sc[0] ?? '',
    severity: issue.severity,
    method,
    title: issue.title,
    whyItFails: issue.whyItFails,
    impact: issue.impact,
    lang: issue.lang,
    before: issue.before,
    after: issue.after,
    remediation: issue.remediation,
  }
}

/** A person checked a needs-review item and it is a real barrier: it becomes open. */
export function confirmReview(issue: Issue, method: Method, note: string, date: string): Issue {
  if (issue.status !== 'needs-review') return issue
  const extra = note.trim() ? ` ${sentence(note)}` : ''
  return {
    ...issue,
    status: 'open',
    title: issue.title.replace(/^Check: /, ''),
    foundBy: issue.foundBy.includes(method) ? issue.foundBy : [...issue.foundBy, method],
    history: [...issue.history, { date, actor: 'You', status: 'open', note: `Confirmed as a barrier with ${METHOD_LABEL[method]}.${extra}` }],
  }
}

/** A person checked a needs-review item and it passes. A note is required, so the reason is on record. */
export function dismissReview(issue: Issue, note: string, date: string): Issue {
  if (issue.status !== 'needs-review') return issue
  if (!note.trim()) throw new Error('A note is required to dismiss an item')
  return {
    ...issue,
    status: 'not-a-barrier',
    history: [...issue.history, { date, actor: 'You', status: 'not-a-barrier', note: `Checked by hand: not a barrier. ${sentence(note)}` }],
  }
}

/**
 * "23 barriers and 4 items to review", with best-practice improvements and dismissed items counted
 * separately, and "Showing x of y" when filtered.
 */
export function countCaption(shown: Issue[], all: Issue[]): string {
  const parts = (list: Issue[]) => {
    const barriers = list.filter(isBarrier).length
    const improvements = list.filter(isImprovement).length
    const review = list.filter((i) => i.status === 'needs-review').length
    const dismissed = list.filter((i) => i.status === 'not-a-barrier').length
    const items = [plural(barriers, 'barrier')]
    if (improvements) items.push(plural(improvements, 'best-practice improvement'))
    if (review) items.push(`${plural(review, 'item')} to review`)
    let text = listJoin(items)
    if (dismissed) text += `, ${dismissed} dismissed`
    return text
  }
  return shown.length === all.length ? parts(all) : `Showing ${shown.length} of ${all.length}: ${parts(shown)}`
}

export interface FindingSplit {
  /** Barriers that came from the scan (confirmed review items included). */
  automated: number
  /** Barriers logged by hand. */
  manual: number
}

export function findingSplit(issues: Issue[]): FindingSplit {
  const barriers = issues.filter(isBarrier)
  return {
    automated: barriers.filter((i) => i.scan).length,
    manual: barriers.filter((i) => i.manual).length,
  }
}
