// Scan engine shared by the Vercel function (api/scan.ts) and the local runner (scripts/scan-local.ts).
// Opens one page in headless Chrome, runs axe-core on it and returns trimmed results plus page links.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import puppeteer, { type Browser, type HTTPRequest } from 'puppeteer-core'
import { ScanError } from './errors.js'
import {
  cachedResolver,
  checkPublicUrl,
  checkRedirectChain,
  isPrivateAddress,
  parseScanUrl,
  systemResolver,
  type Resolver,
} from './safety.js'
import {
  filterPageUrls,
  MAX_LINKS,
  MAX_NODES_PER_RULE,
  parseSitemap,
  sameOriginPageLinks,
  trimRules,
  trimRuleSummaries,
  type RawAxeRule,
  type RuleSummary,
  type ScanRule,
} from './trim.js'

export const USER_AGENT =
  'Mozilla/5.0 (compatible; BarrierLedgerScan/1.0; accessibility check; contact via peradeo-barrier-ledger-concept.vercel.app)'
export const NAV_TIMEOUT_MS = 20_000
export const TOTAL_BUDGET_MS = 45_000
export const VIEWPORT = { width: 1280, height: 900, deviceScaleFactor: 1 }
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

const WINDOWS_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
/** Not needed to judge accessibility, and the slowest part of most pages. Stylesheets stay: contrast needs CSS. */
const SKIPPED_RESOURCES = new Set(['image', 'media', 'font', 'texttrack', 'manifest', 'prefetch', 'ping'])

export interface ScanResult {
  url: string
  finalUrl: string
  title: string
  scannedAt: string
  axeVersion: string
  violations: ScanRule[]
  incomplete: ScanRule[]
  passesCount: number
  /** Rules that passed, without node HTML: enough to say which checks ran clean. */
  passes: RuleSummary[]
  /** Rules that found nothing to test on the page (for example no video). */
  inapplicable: Omit<RuleSummary, 'nodeCount'>[]
  links: string[]
  /** In-page requests refused because they pointed at private addresses or non-web schemes. */
  blockedRequests: number
}

export interface ScanOptions {
  resolve?: Resolver
  budgetMs?: number
}

let axeSource: string | null = null
function getAxeSource(): string {
  if (!axeSource) {
    const require = createRequire(import.meta.url)
    axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
  }
  return axeSource
}

/** Installed Chrome on Windows or when CHROME_PATH is set; @sparticuz/chromium on Linux (Vercel). */
async function launchBrowser(): Promise<Browser> {
  const localChrome = process.env.CHROME_PATH || (process.platform === 'win32' ? WINDOWS_CHROME : '')
  if (localChrome) {
    return puppeteer.launch({
      executablePath: localChrome,
      headless: true,
      defaultViewport: VIEWPORT,
      args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio'],
    })
  }
  const { default: chromium } = await import('@sparticuz/chromium')
  chromium.setGraphicsMode = false
  return puppeteer.launch({
    args: await puppeteer.defaultArgs({ args: chromium.args, headless: 'shell' }),
    executablePath: await chromium.executablePath(),
    headless: 'shell',
    defaultViewport: VIEWPORT,
  })
}

/** Runs work with a hard deadline. On timeout the cleanup closes the browser, which ends any pending step. */
async function withBudget<T>(ms: number, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ScanError(504, 'timeout', `The scan took longer than ${Math.round(ms / 1000)} seconds and was stopped.`)), ms)
  })
  try {
    return await Promise.race([work(), timeout])
  } finally {
    clearTimeout(timer)
  }
}

// Runs inside the page. Kept as a plain-JS string because bundlers (tsx, esbuild) can wrap functions in
// helpers such as __name that do not exist in the page. Nodes are cut to maxNodes here to keep the
// payload small; nodeCount keeps the real total.
const AXE_RUN_IN_PAGE = `async function (tags, maxNodes) {
  var r = await window.axe.run(document, {
    runOnly: { type: 'tag', values: tags },
    resultTypes: ['violations', 'incomplete', 'passes']
  });
  function slim(rules, withReasons) {
    return rules.map(function (rule) {
      return {
        id: rule.id,
        impact: rule.impact || null,
        tags: rule.tags,
        help: rule.help,
        helpUrl: rule.helpUrl,
        description: rule.description,
        nodeCount: rule.nodes.length,
        nodes: rule.nodes.slice(0, maxNodes).map(function (n) {
          var node = { target: n.target, html: n.html, failureSummary: n.failureSummary || '' };
          if (withReasons) {
            // Why axe could not decide: the messages of the checks that came back undecided.
            var seen = [];
            [].concat(n.any || [], n.all || [], n.none || []).forEach(function (c) {
              if (c && c.message && seen.indexOf(c.message) === -1) seen.push(c.message);
            });
            node.reasons = seen;
          }
          return node;
        })
      };
    });
  }
  return {
    violations: slim(r.violations, false),
    incomplete: slim(r.incomplete, true),
    passesCount: r.passes.length,
    passes: r.passes.map(function (rule) {
      return { id: rule.id, tags: rule.tags, nodeCount: rule.nodes.length };
    }),
    inapplicable: r.inapplicable.map(function (rule) {
      return { id: rule.id, tags: rule.tags };
    }),
    version: (r.testEngine && r.testEngine.version) || ''
  };
}`

interface InPageAxe {
  violations: RawAxeRule[]
  incomplete: RawAxeRule[]
  passesCount: number
  passes: RuleSummary[]
  inapplicable: Omit<RuleSummary, 'nodeCount'>[]
  version: string
}

export async function scanPage(input: string, options: ScanOptions = {}): Promise<ScanResult> {
  const url = parseScanUrl(input)
  const resolve = cachedResolver(options.resolve ?? systemResolver)
  await checkPublicUrl(url, resolve)

  let browser: Browser | undefined
  try {
    return await withBudget(options.budgetMs ?? TOTAL_BUDGET_MS, async () => {
      browser = await launchBrowser()
      const page = await browser.newPage()
      page.setDefaultTimeout(NAV_TIMEOUT_MS)
      await page.setUserAgent({ userAgent: USER_AGENT })
      await page.setBypassServiceWorker(true) // service worker fetches would skip interception
      await page.setBypassCSP(true) // so axe can be injected on pages with a strict CSP
      await page.setRequestInterception(true)

      let blockedRequests = 0
      let navigationBlock: ScanError | null = null

      const handle = async (req: HTTPRequest) => {
        if (req.isInterceptResolutionHandled()) return
        const reqUrl = req.url()
        try {
          if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank') return await req.continue()
          if (SKIPPED_RESOURCES.has(req.resourceType())) return await req.abort('blockedbyclient')
          try {
            await checkPublicUrl(new URL(reqUrl), resolve)
          } catch (err) {
            blockedRequests += 1
            if (req.isNavigationRequest() && req.frame() === page.mainFrame()) {
              navigationBlock = err instanceof ScanError ? err : new ScanError(403, 'blocked', 'The page tried to load a blocked address.')
            }
            return await req.abort('blockedbyclient')
          }
          await req.continue()
        } catch {
          // The page closed or the request was already handled; nothing to do.
        }
      }
      page.on('request', (req) => void handle(req))

      let response
      try {
        response = await page.goto(url.href, { waitUntil: 'load', timeout: NAV_TIMEOUT_MS })
      } catch (err) {
        if (navigationBlock) throw navigationBlock
        const message = err instanceof Error ? err.message : String(err)
        if (err instanceof Error && err.name === 'TimeoutError') {
          throw new ScanError(504, 'nav_timeout', `The page did not finish loading within ${NAV_TIMEOUT_MS / 1000} seconds.`)
        }
        throw new ScanError(502, 'load_failed', `The page failed to load (${message.split('\n')[0]}).`)
      }
      if (navigationBlock) throw navigationBlock
      if (!response) throw new ScanError(502, 'load_failed', 'The page returned no response.')

      // Re-check every redirect hop and the final URL, then the address Chrome actually connected to.
      const finalUrl = page.url()
      await checkRedirectChain([...response.request().redirectChain().map((r) => r.url()), finalUrl], resolve)
      const remoteIp = response.remoteAddress()?.ip
      if (remoteIp && isPrivateAddress(remoteIp)) {
        throw new ScanError(403, 'blocked_address', `The page was served from ${remoteIp}, a private or reserved address.`)
      }
      if (response.status() >= 400) {
        throw new ScanError(502, 'http_error', `The page answered with HTTP ${response.status()}.`)
      }

      // Give client-rendered pages a moment to settle. Not an error if the network never goes quiet.
      await page.waitForNetworkIdle({ idleTime: 500, timeout: 3000 }).catch(() => undefined)

      await page.evaluate(getAxeSource())
      const axe = (await page.evaluate(
        `(${AXE_RUN_IN_PAGE})(${JSON.stringify(AXE_TAGS)}, ${MAX_NODES_PER_RULE})`,
      )) as InPageAxe

      const hrefs = await page.$$eval('a[href], area[href]', (els) => els.map((el) => (el as HTMLAnchorElement).href))

      return {
        url: url.href,
        finalUrl,
        title: (await page.title()).trim(),
        scannedAt: new Date().toISOString(),
        axeVersion: axe.version,
        violations: trimRules(axe.violations),
        incomplete: trimRules(axe.incomplete),
        passesCount: axe.passesCount,
        passes: trimRuleSummaries(axe.passes),
        inapplicable: trimRuleSummaries(axe.inapplicable).map(({ id, tags }) => ({ id, tags })),
        links: sameOriginPageLinks(hrefs, finalUrl),
        blockedRequests,
      }
    })
  } finally {
    if (browser) await (browser as Browser).close().catch(() => undefined)
  }
}

// ───────────────────────── Sitemap discovery ─────────────────────────

const SITEMAP_TIMEOUT_MS = 8_000
const SITEMAP_MAX_BYTES = 5 * 1024 * 1024
const SITEMAP_MAX_CHILDREN = 5
const MAX_REDIRECTS = 4

export interface SitemapResult {
  origin: string
  sitemapUrl: string | null
  urls: string[]
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

/** Fetches a URL, following redirects by hand so each hop gets the same address checks. Null when missing. */
async function fetchPublicText(start: URL, resolve: Resolver, fetchImpl: FetchLike): Promise<{ finalUrl: URL; text: string } | null> {
  let current = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await checkPublicUrl(current, resolve)
    let res: Response
    try {
      res = await fetchImpl(current.href, {
        redirect: 'manual',
        signal: AbortSignal.timeout(SITEMAP_TIMEOUT_MS),
        headers: { 'user-agent': USER_AGENT, accept: 'application/xml, text/xml;q=0.9, */*;q=0.5' },
      })
    } catch {
      return null
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) return null
      current = new URL(location, current)
      continue
    }
    if (!res.ok || !res.body) return null
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > SITEMAP_MAX_BYTES) {
        await reader.cancel()
        break
      }
      chunks.push(value)
    }
    return { finalUrl: current, text: Buffer.concat(chunks).toString('utf8') }
  }
  return null
}

/**
 * Reads /sitemap.xml for the origin of the given URL, following one level of sitemap index.
 * Returns up to 50 same-origin page URLs, or an empty list when there is no usable sitemap.
 */
export async function discoverFromSitemap(
  input: string,
  options: { resolve?: Resolver; fetchImpl?: FetchLike } = {},
): Promise<SitemapResult> {
  const start = parseScanUrl(input)
  const resolve = cachedResolver(options.resolve ?? systemResolver)
  const fetchImpl = options.fetchImpl ?? ((u, init) => fetch(u, init))
  const sitemapUrl = new URL('/sitemap.xml', start.origin)

  const root = await fetchPublicText(sitemapUrl, resolve, fetchImpl)
  if (!root) return { origin: start.origin, sitemapUrl: null, urls: [] }

  // /sitemap.xml may redirect (for example example.com to www.example.com); accept pages on either origin.
  const origins = [...new Set([start.origin, root.finalUrl.origin])]
  const parsed = parseSitemap(root.text)
  let locs: string[] = []
  if (parsed.kind === 'index') {
    const children = filterPageUrls(parsed.locs, origins, SITEMAP_MAX_CHILDREN, false)
    for (const child of children) {
      if (filterPageUrls(locs, origins).length >= MAX_LINKS) break
      const doc = await fetchPublicText(new URL(child), resolve, fetchImpl).catch(() => null)
      if (doc) locs = locs.concat(parseSitemap(doc.text).locs)
    }
  } else if (parsed.kind === 'urlset') {
    locs = parsed.locs
  }
  return { origin: root.finalUrl.origin, sitemapUrl: root.finalUrl.href, urls: filterPageUrls(locs, origins) }
}
