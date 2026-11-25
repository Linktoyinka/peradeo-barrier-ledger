// Choosing which pages to scan, and checking the address someone typed.

import { journeyForUrl, STORE_JOURNEYS } from './journeys'

export const MAX_PAGES = 10
/** Pages ticked by default besides the home page. */
export const DEFAULT_EXTRA = 4

export type PageReason = 'Home page' | 'Product page' | 'Cart' | 'Checkout' | 'Contact'

export interface CandidatePage {
  url: string
  /** Why this page was picked by default. */
  reason?: PageReason
  checked: boolean
}

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[.*\])$/i

/**
 * Checks a typed address and adds https:// when the scheme is missing. The server does the real
 * safety checks (DNS, redirects); this catches typing mistakes early with a clear message.
 */
export function validateSiteUrl(input: string): { url: string } | { error: string } {
  const raw = input.trim()
  if (!raw) return { error: 'Enter the address of a website, for example example.com.' }
  if (/\s/.test(raw)) return { error: 'The address cannot contain spaces.' }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  let u: URL
  try {
    u = new URL(withScheme)
  } catch {
    return { error: 'That does not look like a web address. Check it and try again, for example example.com.' }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'Only http and https addresses can be scanned.' }
  if (u.username || u.password) return { error: 'Remove the username and password from the address.' }
  if (PRIVATE_HOST.test(u.hostname)) return { error: 'Only public websites can be scanned, not local or private network addresses.' }
  if (!u.hostname.includes('.')) return { error: 'Add the full domain, for example example.com.' }
  u.hash = ''
  return { url: u.href }
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '')

/** Comparison key: same page with or without www, a trailing slash or a hash. */
export function pageKey(url: string): string | null {
  try {
    const u = new URL(url)
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '/'
    return `${bareHost(u.hostname)}${path}${u.search}`
  } catch {
    return null
  }
}

const CONTACT = /(^|\/)(contact|contact-us|contactez-nous|kontakt|get-in-touch|book-a-call)(\/|$|\.)/i

function reasonFor(url: string): PageReason | null {
  let path = ''
  try {
    path = new URL(url).pathname.toLowerCase()
  } catch {
    return null
  }
  if (CONTACT.test(path)) return 'Contact'
  const j = journeyForUrl(url, STORE_JOURNEYS)
  if (j === 'product') return 'Product page'
  if (j === 'cart') return 'Cart'
  if (j === 'checkout') return 'Checkout'
  return null
}

const pathOf = (url: string) => {
  try {
    return new URL(url).pathname
  } catch {
    return '/'
  }
}

const firstSegment = (url: string) => {
  try {
    return new URL(url).pathname.split('/').filter(Boolean)[0] ?? ''
  } catch {
    return ''
  }
}

/**
 * Up to MAX_PAGES pages to offer. The home page comes first and is ticked, then one page each for
 * product, cart, checkout and contact when found (ticked, at most DEFAULT_EXTRA), then other pages,
 * preferring different sections of the site so the list is not ten blog posts.
 */
export function candidatePages(home: string, discovered: string[], max = MAX_PAGES): CandidatePage[] {
  const homeKey = pageKey(home)
  let homeHost = ''
  try {
    homeHost = bareHost(new URL(home).hostname)
  } catch {
    return []
  }
  const seen = new Set<string>(homeKey ? [homeKey] : [])
  const others: string[] = []
  for (const url of discovered) {
    const key = pageKey(url)
    if (!key || seen.has(key)) continue
    try {
      const u = new URL(url)
      if (bareHost(u.hostname) !== homeHost || (u.protocol !== 'http:' && u.protocol !== 'https:')) continue
    } catch {
      continue
    }
    seen.add(key)
    others.push(url)
  }

  const out: CandidatePage[] = [{ url: home, reason: 'Home page', checked: true }]
  const order: PageReason[] = ['Product page', 'Cart', 'Checkout', 'Contact']
  const used = new Set<string>()
  for (const want of order) {
    if (out.length - 1 >= DEFAULT_EXTRA) break
    const hit = others.find((u) => !used.has(u) && reasonFor(u) === want)
    if (hit) {
      used.add(hit)
      out.push({ url: hit, reason: want, checked: true })
    }
  }

  const rest = others.filter((u) => !used.has(u))
  // When the address entered is deep in a site (/demos/shop/home.html), its neighbours come first.
  const startDir = pathOf(home).replace(/[^/]*$/, '')
  const depth = (u: string) => pathOf(u).split('/').length
  const near = startDir === '/' ? [] : rest.filter((u) => pathOf(u).startsWith(startDir)).sort((a, b) => depth(a) - depth(b))
  const far = rest.filter((u) => !near.includes(u))
  const sections = new Set(out.map((p) => firstSegment(p.url)))
  const spread = far.filter((u) => {
    const s = firstSegment(u)
    if (sections.has(s)) return false
    sections.add(s)
    return true
  })
  for (const u of [...near, ...spread, ...far.filter((r) => !spread.includes(r))]) {
    if (out.length >= max) break
    out.push({ url: u, checked: false })
  }
  return out.slice(0, max)
}
