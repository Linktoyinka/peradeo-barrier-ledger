import type { AssistiveTech, Journey, Method, RetestResult, Severity, Status } from '../types'

export const SEVERITIES: Severity[] = ['blocker', 'serious', 'moderate', 'minor']
export const SEVERITY_LABEL: Record<Severity, string> = {
  blocker: 'Blocker',
  serious: 'Serious',
  moderate: 'Moderate',
  minor: 'Minor',
}
export const SEVERITY_RANK: Record<Severity, number> = { blocker: 4, serious: 3, moderate: 2, minor: 1 }

export const STATUSES: Status[] = ['open', 'in-remediation', 'fixed-retested', 'wont-fix']
export const STATUS_LABEL: Record<Status, string> = {
  open: 'Open',
  'in-remediation': 'In remediation',
  'fixed-retested': 'Fixed and retested',
  'wont-fix': "Won't fix",
}
export const STATUS_RANK: Record<Status, number> = { open: 0, 'in-remediation': 1, 'fixed-retested': 2, 'wont-fix': 3 }

export const JOURNEYS: Journey[] = ['browse', 'product', 'cart', 'checkout']
export const JOURNEY_LABEL: Record<Journey, string> = {
  browse: 'Browse',
  product: 'Product page',
  cart: 'Cart',
  checkout: 'Checkout',
}
/** Order of the funnel, used when sorting by journey. */
export const JOURNEY_RANK: Record<Journey, number> = { browse: 0, product: 1, cart: 2, checkout: 3 }
/** Step 2 sequencing: checkout and login first. Lower number is fixed first. */
export const JOURNEY_PRIORITY: Record<Journey, number> = { checkout: 0, cart: 1, product: 2, browse: 3 }

export const METHODS: Method[] = ['axe', 'wave', 'lighthouse', 'keyboard', 'nvda', 'voiceover', 'talkback', 'zoom', 'inspection']
export const METHOD_LABEL: Record<Method, string> = {
  axe: 'axe',
  wave: 'WAVE',
  lighthouse: 'Lighthouse',
  keyboard: 'Keyboard only',
  nvda: 'NVDA',
  voiceover: 'VoiceOver',
  talkback: 'TalkBack',
  zoom: 'Zoom and reflow',
  inspection: 'Manual inspection',
}
export const AUTOMATED: ReadonlySet<Method> = new Set<Method>(['axe', 'wave', 'lighthouse'])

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

export function formatDate(iso: string, opts: { year?: boolean } = {}): string {
  const [y, m, d] = iso.split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return opts.year === false ? `${d} ${months[m - 1]}` : `${d} ${months[m - 1]} ${y}`
}

export function formatDateLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${months[m - 1]} ${d}, ${y}`
}
