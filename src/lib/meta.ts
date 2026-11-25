import type { AssistiveTech, Journey, Method, RetestResult, Severity, Status } from '../types'

export const SEVERITIES: Severity[] = ['blocker', 'serious', 'moderate', 'minor']
export const SEVERITY_LABEL: Record<Severity, string> = {
  blocker: 'Blocker',
  serious: 'Serious',
  moderate: 'Moderate',
  minor: 'Minor',
}
export const SEVERITY_RANK: Record<Severity, number> = { blocker: 4, serious: 3, moderate: 2, minor: 1 }

export const STATUSES: Status[] = ['needs-review', 'open', 'in-remediation', 'fixed-retested', 'wont-fix', 'not-a-barrier']
export const STATUS_LABEL: Record<Status, string> = {
  'needs-review': 'Needs manual review',
  open: 'Open',
  'in-remediation': 'In remediation',
  'fixed-retested': 'Fixed and retested',
  'wont-fix': "Won't fix",
  'not-a-barrier': 'Not a barrier',
}
export const STATUS_RANK: Record<Status, number> = { 'needs-review': 0, open: 1, 'in-remediation': 2, 'fixed-retested': 3, 'wont-fix': 4, 'not-a-barrier': 5 }
/** Statuses that exist only for automated results; hand-logged issues never use them. */
export const REVIEW_STATUSES: ReadonlySet<Status> = new Set<Status>(['needs-review', 'not-a-barrier'])

/** A best-practice finding from a scan: useful, but not a WCAG failure and not a barrier. */
export function isBestPractice(issue: { sc: string[]; scan?: { bestPractice: boolean } }): boolean {
  return issue.sc.length === 0 && issue.scan?.bestPractice === true
}

type Countable = { status: Status; sc: string[]; scan?: { bestPractice: boolean } }

/** A confirmed barrier: not waiting for review, not dismissed and not a best-practice improvement. */
export function isBarrier(issue: Countable): boolean {
  return !REVIEW_STATUSES.has(issue.status) && !isBestPractice(issue)
}

/** A best-practice improvement that is still on the list (not dismissed). */
export function isImprovement(issue: Countable): boolean {
  return !REVIEW_STATUSES.has(issue.status) && isBestPractice(issue)
}

/** The shopping funnel. Always shown, even when a journey has no issues. */
export const STORE_JOURNEYS: Journey[] = ['browse', 'product', 'cart', 'checkout']
export const JOURNEYS: Journey[] = [...STORE_JOURNEYS, 'other']
export const JOURNEY_LABEL: Record<Journey, string> = {
  browse: 'Browse',
  product: 'Product page',
  cart: 'Cart',
  checkout: 'Checkout',
  other: 'Other pages',
}
/** Order of the funnel, used when sorting by journey. */
export const JOURNEY_RANK: Record<Journey, number> = { browse: 0, product: 1, cart: 2, checkout: 3, other: 4 }
/** Step 2 sequencing: checkout and login first. Lower number is fixed first. */
export const JOURNEY_PRIORITY: Record<Journey, number> = { checkout: 0, cart: 1, product: 2, browse: 3, other: 4 }

/** The store journeys, plus "Other pages" only when some issue uses it, so the sample looks unchanged. */
export function journeysIn(issues: { journey: Journey }[]): Journey[] {
  return issues.some((i) => i.journey === 'other') ? JOURNEYS : STORE_JOURNEYS
}

export const METHODS: Method[] = [
  'axe',
  'axe-review',
  'wave',
  'lighthouse',
  'keyboard',
  'nvda',
  'voiceover',
  'talkback',
  'jaws',
  'narrator',
  'zoom',
  'inspection',
  'user-report',
]
/** Methods the sample uses; the others only appear in filters once an issue uses them. */
export const SAMPLE_METHODS: ReadonlySet<Method> = new Set<Method>(['axe', 'wave', 'lighthouse', 'keyboard', 'nvda', 'voiceover', 'talkback', 'zoom', 'inspection'])
/** Ways a person can find or confirm a barrier on the "Add a finding" form. */
export const MANUAL_METHODS: Method[] = ['keyboard', 'nvda', 'voiceover', 'talkback', 'jaws', 'narrator', 'inspection', 'user-report']
export const METHOD_LABEL: Record<Method, string> = {
  axe: 'axe',
  'axe-review': 'axe (needs review)',
  wave: 'WAVE',
  lighthouse: 'Lighthouse',
  keyboard: 'Keyboard only',
  nvda: 'NVDA',
  voiceover: 'VoiceOver',
  talkback: 'TalkBack',
  zoom: 'Zoom and reflow',
  inspection: 'Manual review',
  jaws: 'JAWS',
  narrator: 'Narrator',
  'user-report': 'User report',
}
export const AUTOMATED: ReadonlySet<Method> = new Set<Method>(['axe', 'axe-review', 'wave', 'lighthouse'])

export const ATS: AssistiveTech[] = ['nvda-firefox', 'voiceover-safari', 'keyboard']
export const AT_LABEL: Record<AssistiveTech, string> = {
  'nvda-firefox': 'NVDA with Firefox',
  'voiceover-safari': 'VoiceOver with Safari',
  keyboard: 'Keyboard only',
}
export const RETEST_LABEL: Record<RetestResult, string> = {
  pass: 'Pass',
  fail: 'Fail',
  'not-run': 'Not run',
  na: 'Not applicable',
}

/** Shown for dates a scanned engagement has not scheduled yet. */
export const NOT_SCHEDULED = 'Not scheduled'

export function formatDate(iso: string, opts: { year?: boolean } = {}): string {
  if (!iso) return NOT_SCHEDULED
  const [y, m, d] = iso.split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return opts.year === false ? `${d} ${months[m - 1]}` : `${d} ${months[m - 1]} ${y}`
}

export function formatDateLong(iso: string): string {
  if (!iso) return NOT_SCHEDULED
  const [y, m, d] = iso.split('-').map(Number)
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${months[m - 1]} ${d}, ${y}`
}
