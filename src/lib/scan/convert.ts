// Scan results -> ledger Issues and an Engagement. Pure: no DOM, no Node APIs.
//
// One Issue per axe rule per page. axe violations become open issues found by "axe"; axe's
// "needs review" results become issues with status needs-review, found by "axe-review", which mark
// where manual testing has to start.

import type { AssistiveTech, Engagement, Issue, Journey, Method, Retest, Severity, Status } from '../../types'
import { SEVERITY_RANK } from '../meta'
import { mapRuleToCriteria, severityFor } from './criteria'
import { applyFixTemplate } from './fixes'
import { journeyForUrl, looksLikeStore, SITE_JOURNEYS, STORE_JOURNEYS, type JourneyConfig } from './journeys'
import type { ScanPageResult, ScanRule } from './types'

/** Selectors listed on an issue. */
export const SELECTORS_SHOWN = 5

export interface ConvertOptions {
  /** Journey rules, or 'auto': store rules when any page looks like a store page, otherwise "Other pages". */
  journeys?: JourneyConfig | 'auto'
  /** ISO date for history entries; defaults to the earliest scan date. */
  date?: string
  /** Prefix for issue IDs. */
  idPrefix?: string
}

function isoDate(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : new Date().toISOString().slice(0, 10)
}

export function pageLabel(url: string): string {
  try {
    const u = new URL(url)
    return `${u.pathname}${u.search}` || '/'
  } catch {
    return url
  }
}

export function resolveJourneyConfig(pages: ScanPageResult[], journeys: ConvertOptions['journeys'] = 'auto'): JourneyConfig {
  if (journeys !== 'auto') return journeys
  return looksLikeStore(pages.map((p) => p.finalUrl || p.url)) ? STORE_JOURNEYS : SITE_JOURNEYS
}

const NOT_RUN: Record<AssistiveTech, Retest> = {
  'nvda-firefox': { result: 'not-run' },
  'voiceover-safari': { result: 'not-run' },
  keyboard: { result: 'not-run' },
}

function firstSentence(summary: string): string {
  // axe summaries look like "Fix any of the following:\n  Element has ...\n  aria-label ...". Keep the first check.
  const lines = summary
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^Fix (any|all) of the following:?$/i.test(l))
  return lines[0] ?? ''
}

interface Draft {
  pageIndex: number
  pageUrl: string
  rule: ScanRule
  review: boolean
}

/** Rules that fire on the same first element on every page come from a shared template. */
function siteWideKeys(pages: ScanPageResult[]): Set<string> {
  const out = new Set<string>()
  if (pages.length < 2) return out
  const seen = new Map<string, number>()
  for (const page of pages) {
    const keys = new Set([...page.violations, ...page.incomplete].map((r) => `${r.id}|${r.nodes[0]?.target ?? ''}`))
    for (const k of keys) seen.set(k, (seen.get(k) ?? 0) + 1)
  }
  for (const [k, n] of seen) if (n === pages.length) out.add(k)
  return out
}

function toIssue(d: Draft, id: string, journey: Journey, siteWide: boolean, date: string): Issue {
  const { rule, review } = d
  const mapping = mapRuleToCriteria(rule.id, rule.tags)
  const severity: Severity = severityFor(rule.impact, mapping.bestPractice)
  const first = rule.nodes[0]
  const count = Math.max(rule.nodeCount, rule.nodes.length)
  const selectors = rule.nodes.slice(0, SELECTORS_SHOWN).map((n) => n.target)
  const fix = applyFixTemplate(
    rule.id,
    { html: first?.html ?? '', target: first?.target ?? '', failureSummary: first?.failureSummary ?? '', count },
    { help: rule.help, helpUrl: rule.helpUrl },
  )
  const page = pageLabel(d.pageUrl)
  const elements = `${count} element${count === 1 ? '' : 's'}`
  const more = count > selectors.length ? `, and ${count - selectors.length} more` : ''
  const check = first ? firstSentence(first.failureSummary) : ''

  const whyItFails = review
    ? `axe could not decide whether ${elements} on this page pass: ${check || rule.help}. A person has to check ${count === 1 ? 'it' : 'them'}. Elements: ${selectors.join(', ')}${more}.`
    : `${rule.description}. axe flagged ${elements} on this page: ${selectors.join(', ')}${more}.${check ? ` First element: ${check}.` : ''}`
      .replace(/\.\./g, '.')

  const titleBase = fix.template ? fix.template.title(count) : rule.help
  const status: Status = review ? 'needs-review' : 'open'
  const method: Method = review ? 'axe-review' : 'axe'

  return {
    id,
    title: review ? `Check: ${titleBase}` : titleBase,
    sc: mapping.sc,
    journey,
    page,
    siteWide,
    template: siteWide ? 'Shared template (same element on every scanned page)' : 'Not identified yet',
    selector: first?.target ?? '',
    severity,
    status,
    foundBy: [method],
    whyItFails: mapping.note ? `${whyItFails} ${mapping.note}` : whyItFails,
    impact: fix.template?.impact ?? `${rule.help}. See the rule reference for who is affected.`,
    limitation: fix.template?.limitation ?? `${rule.help} (on ${page}).`,
    lang: 'html',
    before: first?.html ?? '',
    // Needs-review results are not confirmed barriers, so no fix code is suggested for them yet.
    after: review ? '' : fix.after,
    remediation: review ? `If manual testing confirms the barrier: ${fix.notes.replace(/^Suggested fix, review before shipping\. /, '')}` : fix.notes,
    retests: { ...NOT_RUN },
    history: [
      {
        date,
        actor: 'Automated scan',
        status,
        note: review ? 'axe-core marked this for manual review.' : `Found by axe-core on ${page}.`,
      },
    ],
    scan: {
      ruleId: rule.id,
      helpUrl: rule.helpUrl,
      pageUrl: d.pageUrl,
      nodeCount: count,
      selectors,
      axeTags: [...rule.tags],
      bestPractice: mapping.bestPractice,
      relatedSc: mapping.relatedSc,
      mappingNote: mapping.note,
      suggestedFix: !review && fix.after !== '',
    },
  }
}

/**
 * Turns scan results for one or more pages into ledger issues. Violations come first, in page order,
 * most severe first; needs-review items follow. IDs run AX-001, AX-002 and so on.
 */
export function scanToIssues(pages: ScanPageResult[], options: ConvertOptions = {}): Issue[] {
  const config = resolveJourneyConfig(pages, options.journeys)
  const date = options.date ?? isoDate(pages.map((p) => p.scannedAt).sort()[0] ?? '')
  const prefix = options.idPrefix ?? 'AX'
  const siteWide = siteWideKeys(pages)

  const drafts: Draft[] = pages.flatMap((page, pageIndex) => [
    ...page.violations.map((rule) => ({ pageIndex, pageUrl: page.finalUrl || page.url, rule, review: false })),
    ...page.incomplete.map((rule) => ({ pageIndex, pageUrl: page.finalUrl || page.url, rule, review: true })),
  ])
  const sev = (d: Draft) => SEVERITY_RANK[severityFor(d.rule.impact, mapRuleToCriteria(d.rule.id, d.rule.tags).bestPractice)]
  drafts.sort(
    (a, b) =>
      Number(a.review) - Number(b.review) || a.pageIndex - b.pageIndex || sev(b) - sev(a) || a.rule.id.localeCompare(b.rule.id),
  )

  return drafts.map((d, i) =>
    toIssue(
      d,
      `${prefix}-${String(i + 1).padStart(3, '0')}`,
      journeyForUrl(d.pageUrl, config),
      siteWide.has(`${d.rule.id}|${d.rule.nodes[0]?.target ?? ''}`),
      date,
    ),
  )
}

/** Client name from the home page title ("Acme | Home" -> "Acme"), else the host without www. */
export function clientName(pages: ScanPageResult[]): string {
  const url = (p: ScanPageResult) => {
    try {
      return new URL(p.finalUrl || p.url)
    } catch {
      return null
    }
  }
  const home = pages.find((p) => url(p)?.pathname === '/')
  const title = home?.title.split(/\s+[|–—-]\s+/)[0].trim()
  if (title) return title
  const host = pages.map(url).find(Boolean)?.hostname ?? 'Scanned site'
  return host.replace(/^www\./, '')
}

/**
 * An engagement for a scan: step 1 of 4, dated today, standard WCAG 2.2 AA, scope the scanned pages.
 * Later steps and the remediation target stay unscheduled (empty dates) until someone plans them.
 * Nothing is marked not applicable: an automated scan cannot tell which content types are absent.
 */
export function buildScanEngagement(pages: ScanPageResult[], options: { today?: string; journeys?: ConvertOptions['journeys'] } = {}): Engagement {
  const today = options.today ?? isoDate(new Date().toISOString())
  const urls = pages.map((p) => p.finalUrl || p.url)
  const isStore = looksLikeStore(urls, resolveJourneyConfig(pages, options.journeys))
  const host = (() => {
    try {
      return new URL(urls[0]).hostname.replace(/^www\./, '')
    } catch {
      return 'the site'
    }
  })()
  const n = pages.length
  return {
    client: clientName(pages),
    clientSummary: `Automated scan of ${n} page${n === 1 ? '' : 's'} on ${host}`,
    platform: 'Platform not recorded',
    standard: 'WCAG 2.2 Level AA',
    laws: [],
    templatesTested: n,
    currentStep: 1,
    reportDate: today,
    remediationTarget: '',
    steps: [
      {
        name: 'Accessibility assessment & audit',
        detail: `Automated axe-core scan of ${n} page${n === 1 ? '' : 's'}. Manual testing with keyboard and screen readers has not started; automated tools find only part of the barriers.`,
        duration: 'In progress',
        start: today,
      },
      {
        name: 'Compliance strategy & planning',
        detail: 'Barriers sequenced by user impact once manual testing confirms them.',
        duration: 'Not scheduled',
        start: '',
      },
      {
        name: 'Technical implementation & remediation',
        detail: 'Fixes made in the templates and components that produce each barrier.',
        duration: 'Not scheduled',
        start: '',
      },
      {
        name: 'Testing, training & ongoing support',
        detail: 'Full retest, ACR and accessibility statement, then ongoing monitoring.',
        duration: 'Not scheduled',
        start: '',
      },
    ],
    notApplicable: {},
    source: 'scan',
    automatedOnly: true,
    siteKind: isStore ? 'store' : 'site',
    pages: urls,
  }
}
