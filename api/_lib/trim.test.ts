import { describe, expect, it } from 'vitest'
import { createRateLimiter, clientIp } from './rate-limit.js'
import {
  filterPageUrls,
  MAX_HTML_CHARS,
  MAX_LINKS,
  MAX_NODES_PER_RULE,
  parseSitemap,
  sameOriginPageLinks,
  targetToSelector,
  trimRule,
  trimRuleSummaries,
  MAX_REASONS,
  type RawAxeRule,
} from './trim.js'

function rule(nodes: number, extra: Partial<RawAxeRule> = {}): RawAxeRule {
  return {
    id: 'color-contrast',
    impact: 'serious',
    tags: ['cat.color', 'wcag2aa', 'wcag143'],
    help: 'Elements must meet minimum color contrast ratio thresholds',
    helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
    description: 'Ensure the contrast between foreground and background colors meets WCAG 2 AA minimum contrast ratio thresholds',
    nodes: Array.from({ length: nodes }, (_, i) => ({
      target: [`#item-${i}`],
      html: `<a id="item-${i}">Link ${i}</a>`,
      failureSummary: 'Fix any of the following:\n  Element has insufficient color contrast of 3.2',
    })),
    ...extra,
  }
}

describe('trimRule', () => {
  it('keeps the axe fields and caps nodes per rule', () => {
    const t = trimRule(rule(40))
    expect(t.id).toBe('color-contrast')
    expect(t.impact).toBe('serious')
    expect(t.tags).toContain('wcag143')
    expect(t.helpUrl).toMatch(/^https:/)
    expect(t.nodes).toHaveLength(MAX_NODES_PER_RULE)
    expect(t.nodeCount).toBe(40)
    expect(t.nodes[0]).toEqual({
      target: '#item-0',
      html: '<a id="item-0">Link 0</a>',
      failureSummary: 'Fix any of the following:\n  Element has insufficient color contrast of 3.2',
    })
  })

  it('keeps the in-page total when nodes were already cut short', () => {
    expect(trimRule(rule(25, { nodeCount: 312 })).nodeCount).toBe(312)
  })

  it('truncates long html to the limit', () => {
    const long = rule(1)
    long.nodes[0].html = `<div>${'x'.repeat(5000)}</div>`
    const html = trimRule(long).nodes[0].html
    expect(html.length).toBe(MAX_HTML_CHARS)
    expect(html.endsWith('…')).toBe(true)
  })

  it('normalises unknown impact to null and fills a missing failure summary', () => {
    const t = trimRule({ ...rule(1, { impact: undefined }), nodes: [{ target: ['a'], html: '<a></a>' }] })
    expect(t.impact).toBeNull()
    expect(t.nodes[0].failureSummary).toBe('')
  })

  it('flattens frame and shadow DOM targets', () => {
    expect(targetToSelector(['iframe#pay', '#card-number'])).toBe('iframe#pay >>> #card-number')
    expect(targetToSelector([['my-widget', 'button']])).toBe('my-widget >>> button')
    expect(targetToSelector('#plain')).toBe('#plain')
  })
})

describe('undecided reasons and passed rules', () => {
  it('keeps short, unique reasons per node, capped', () => {
    const r = rule(1)
    r.nodes[0].reasons = [
      "Element's background color could not be determined due to a background image",
      "Element's background color could not be determined due to a background image",
      'b',
      'c',
      'd',
      'x'.repeat(500),
    ]
    const node = trimRule(r).nodes[0]
    expect(node.reasons).toHaveLength(MAX_REASONS)
    expect(node.reasons![0]).toMatch(/background image$/)
    expect(new Set(node.reasons).size).toBe(node.reasons!.length)
  })

  it('omits reasons when there are none, so violations stay small', () => {
    expect(trimRule(rule(1)).nodes[0]).not.toHaveProperty('reasons')
    const empty = rule(1)
    empty.nodes[0].reasons = []
    expect(trimRule(empty).nodes[0]).not.toHaveProperty('reasons')
  })

  it('reduces passed rules to id, tags and node count, with no HTML', () => {
    const out = trimRuleSummaries([{ id: 'image-alt', tags: ['wcag2a', 'wcag111'], nodeCount: 12, nodes: [{ html: '<img>' }] } as never])
    expect(out).toEqual([{ id: 'image-alt', tags: ['wcag2a', 'wcag111'], nodeCount: 12 }])
    expect(trimRuleSummaries([{ id: 'video-caption', tags: ['wcag122'] }])).toEqual([{ id: 'video-caption', tags: ['wcag122'], nodeCount: 0 }])
  })
})

describe('sameOriginPageLinks', () => {
  const page = 'https://www.example.com/shop/'

  it('resolves, filters to the same origin, drops hashes and duplicates and skips the page itself', () => {
    const out = sameOriginPageLinks(
      [
        '/about',
        'https://www.example.com/about#team',
        'contact',
        'https://example.com/other-origin',
        'https://twitter.com/example',
        'mailto:hi@example.com',
        'tel:+15550100',
        'javascript:void(0)',
        '#top',
        '/files/menu.pdf',
        '/img/hero.JPG',
        '/search?q=chairs',
        'http://www.example.com/insecure',
      ],
      page,
    )
    expect(out).toEqual(['https://www.example.com/about', 'https://www.example.com/shop/contact', 'https://www.example.com/search?q=chairs'])
  })

  it('caps the list', () => {
    const hrefs = Array.from({ length: 120 }, (_, i) => `/p/${i}`)
    expect(sameOriginPageLinks(hrefs, page)).toHaveLength(MAX_LINKS)
  })
})

describe('sitemaps', () => {
  it('reads a urlset with namespaces, CDATA and entities', () => {
    const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://example.com/</loc></url>
      <url><loc> <![CDATA[https://example.com/a?x=1&y=2]]> </loc></url>
      <url><loc>https://example.com/b?x=1&amp;y=2</loc></url>
    </urlset>`
    const s = parseSitemap(xml)
    expect(s.kind).toBe('urlset')
    expect(s.locs).toEqual(['https://example.com/', 'https://example.com/a?x=1&y=2', 'https://example.com/b?x=1&y=2'])
  })

  it('recognises a sitemap index', () => {
    const xml = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://example.com/post-sitemap.xml</loc></sitemap></sitemapindex>`
    expect(parseSitemap(xml)).toEqual({ kind: 'index', locs: ['https://example.com/post-sitemap.xml'] })
  })

  it('filters entries to allowed origins and pages', () => {
    const locs = ['https://example.com/a', 'https://www.example.com/b', 'https://cdn.other.com/c', 'https://example.com/a#x', 'https://example.com/doc.pdf', 'not a url']
    expect(filterPageUrls(locs, ['https://example.com', 'https://www.example.com'])).toEqual(['https://example.com/a', 'https://www.example.com/b'])
    expect(filterPageUrls(['https://example.com/page-sitemap.xml'], ['https://example.com'], 5, false)).toEqual(['https://example.com/page-sitemap.xml'])
  })
})

describe('rate limiter', () => {
  it('allows the limit, then asks the client to wait until the window ends', () => {
    const rl = createRateLimiter(3, 60_000)
    expect([rl.hit('a', 0), rl.hit('a', 1), rl.hit('a', 2)]).toEqual([0, 0, 0])
    expect(rl.hit('a', 30_000)).toBe(30)
    expect(rl.hit('b', 30_000)).toBe(0)
    expect(rl.hit('a', 60_000)).toBe(0)
  })

  it('reads the client IP from forwarding headers', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }))).toBe('203.0.113.9')
    expect(clientIp(new Headers({ 'x-real-ip': '198.51.100.4' }))).toBe('198.51.100.4')
    expect(clientIp(new Headers())).toBe('unknown')
  })
})
