// Pure helpers that shape raw axe output and page links into the API response.

export const MAX_NODES_PER_RULE = 25
export const MAX_HTML_CHARS = 1500
export const MAX_LINKS = 50
/** Undecided-check messages kept per node, and their length. */
export const MAX_REASONS = 3
export const MAX_REASON_CHARS = 200

/** The parts of an axe node result the scanner reads. Kept loose so it accepts axe's own types. */
export interface RawAxeNode {
  target: unknown
  html: string
  failureSummary?: string
  /** Messages of the checks axe could not decide (incomplete results only). */
  reasons?: string[]
}

export interface RawAxeRule {
  id: string
  impact?: string | null
  tags: string[]
  help: string
  helpUrl: string
  description: string
  nodes: RawAxeNode[]
  /** Total flagged elements when nodes was already cut short inside the page. */
  nodeCount?: number
}

export interface ScanNode {
  /** CSS selector for the element. Elements inside iframes or shadow roots join their path with " >>> ". */
  target: string
  html: string
  failureSummary: string
  /** Why axe could not decide, for needs-review results. */
  reasons?: string[]
}

/** A rule that passed or did not apply: id, tags and how many elements it checked. No HTML. */
export interface RuleSummary {
  id: string
  tags: string[]
  nodeCount: number
}

export interface ScanRule {
  id: string
  impact: 'minor' | 'moderate' | 'serious' | 'critical' | null
  tags: string[]
  help: string
  helpUrl: string
  description: string
  /** Elements axe flagged, before the cap. */
  nodeCount: number
  nodes: ScanNode[]
}

const IMPACTS = new Set(['minor', 'moderate', 'serious', 'critical'])

/** axe targets are arrays of selectors (nested for shadow DOM and frames). Flattens to one string. */
export function targetToSelector(target: unknown): string {
  if (typeof target === 'string') return target
  if (Array.isArray(target)) return target.map((t) => targetToSelector(t)).join(' >>> ')
  return String(target ?? '')
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

export function trimRule(rule: RawAxeRule): ScanRule {
  return {
    id: rule.id,
    impact: rule.impact && IMPACTS.has(rule.impact) ? (rule.impact as ScanRule['impact']) : null,
    tags: [...rule.tags],
    help: rule.help,
    helpUrl: rule.helpUrl,
    description: rule.description,
    nodeCount: Math.max(rule.nodeCount ?? 0, rule.nodes.length),
    nodes: rule.nodes.slice(0, MAX_NODES_PER_RULE).map((n) => ({
      target: targetToSelector(n.target),
      html: truncate(n.html ?? '', MAX_HTML_CHARS),
      failureSummary: n.failureSummary ?? '',
      ...(n.reasons?.length
        ? { reasons: [...new Set(n.reasons.map((r) => truncate(r.trim(), MAX_REASON_CHARS)).filter(Boolean))].slice(0, MAX_REASONS) }
        : {}),
    })),
  }
}

export function trimRules(rules: RawAxeRule[]): ScanRule[] {
  return rules.map(trimRule)
}

/** Passed or inapplicable rules reduced to id, tags and node count. */
export function trimRuleSummaries(rules: { id: string; tags: string[]; nodeCount?: number }[]): RuleSummary[] {
  return rules.map((r) => ({ id: r.id, tags: [...r.tags], nodeCount: r.nodeCount ?? 0 }))
}

const SKIP_EXTENSIONS =
  /\.(pdf|zip|gz|tgz|rar|7z|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|mp3|mp4|m4a|m4v|mov|avi|webm|ogg|wav|flac|docx?|xlsx?|pptx?|csv|txt|xml|json|rss|atom|css|js|mjs|map|woff2?|ttf|otf|eot|exe|dmg|apk|msi)$/i

/**
 * Turns raw href values into same-origin page URLs: resolved against the page, hash removed,
 * files and the page itself skipped, deduplicated, capped at MAX_LINKS.
 */
export function sameOriginPageLinks(hrefs: string[], pageUrl: string, max = MAX_LINKS): string[] {
  let base: URL
  try {
    base = new URL(pageUrl)
  } catch {
    return []
  }
  base.hash = ''
  const seen = new Set<string>([base.href])
  const out: string[] = []
  for (const href of hrefs) {
    if (out.length >= max) break
    if (!href || /^(mailto|tel|javascript|data|blob|sms|ftp):/i.test(href.trim())) continue
    let u: URL
    try {
      u = new URL(href.trim(), base)
    } catch {
      continue
    }
    if (u.origin !== base.origin) continue
    if (SKIP_EXTENSIONS.test(u.pathname)) continue
    u.hash = ''
    if (seen.has(u.href)) continue
    seen.add(u.href)
    out.push(u.href)
  }
  return out
}

/**
 * Keeps sitemap entries on one of the allowed origins, hash removed, deduplicated, capped.
 * With pagesOnly (the default) file URLs such as PDFs are dropped; pass false for child sitemaps.
 */
export function filterPageUrls(locs: string[], origins: string[], max = MAX_LINKS, pagesOnly = true): string[] {
  const allowed = new Set(origins)
  const seen = new Set<string>()
  const out: string[] = []
  for (const loc of locs) {
    if (out.length >= max) break
    let u: URL
    try {
      u = new URL(loc.trim())
    } catch {
      continue
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue
    if (!allowed.has(u.origin)) continue
    if (pagesOnly && SKIP_EXTENSIONS.test(u.pathname)) continue
    u.hash = ''
    if (seen.has(u.href)) continue
    seen.add(u.href)
    out.push(u.href)
  }
  return out
}

/** Reads <loc> values from a sitemap or sitemap index. */
export function parseSitemap(xml: string): { kind: 'index' | 'urlset' | 'unknown'; locs: string[] } {
  const kind = /<(?:\w+:)?sitemapindex[\s>]/i.test(xml) ? 'index' : /<(?:\w+:)?urlset[\s>]/i.test(xml) ? 'urlset' : 'unknown'
  const locs: string[] = []
  const re = /<(?:\w+:)?loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/(?:\w+:)?loc>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) locs.push(decodeXmlEntities(m[1]))
  return { kind, locs }
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}
