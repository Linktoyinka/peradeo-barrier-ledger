import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import homeJson from './fixtures/w3c-bad-home.json'
import surveyJson from './fixtures/w3c-bad-survey.json'
import type { ScanPageResult } from './types'
import { buildScanEngagement, scanToIssues } from './convert'
import { ACTIVE_KEY, loadScans, MAX_SCANS, SAMPLE_ID, saveScans, SCANS_KEY, trimScan, type SavedScan, type StorageLike } from './persist'
import { candidatePages, MAX_PAGES, pageKey, validateSiteUrl } from './pages'
import { describeScanError } from './api'
import { useLedger } from '../../stores/ledger'
import { SEED_ISSUES } from '../../data/issues'

const home = homeJson as ScanPageResult
const survey = surveyJson as ScanPageResult

/** In-memory localStorage. With a quota, writes beyond that many characters throw like a full browser store. */
class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  constructor(private quota = Infinity) {}
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null
  }
  setItem(k: string, v: string) {
    const size = [...this.data].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0) + v.length
    if (size > this.quota) throw new DOMException('Quota exceeded', 'QuotaExceededError')
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
}

function makeScan(id: string, createdAt: string, pages: ScanPageResult[] = [home]): SavedScan {
  return { id, createdAt, engagement: buildScanEngagement(pages, { today: createdAt.slice(0, 10) }), issues: scanToIssues(pages) }
}

describe('saved scan persistence', () => {
  it('round-trips scans newest first and ignores junk', () => {
    const s = new MemoryStorage()
    const a = makeScan('scan-a', '2026-11-20T10:00:00Z')
    const b = makeScan('scan-b', '2026-11-24T10:00:00Z')
    expect(saveScans(s, [a, b])).toMatchObject({ ok: true, trimmed: false })
    expect(loadScans(s).map((x) => x.id)).toEqual(['scan-b', 'scan-a'])
    s.setItem(SCANS_KEY, '{not json')
    expect(loadScans(s)).toEqual([])
    s.setItem(SCANS_KEY, JSON.stringify([{ id: 1 }, b]))
    expect(loadScans(s).map((x) => x.id)).toEqual(['scan-b'])
    expect(loadScans(null)).toEqual([])
  })

  it(`keeps at most ${MAX_SCANS} scans`, () => {
    const s = new MemoryStorage()
    const many = Array.from({ length: 7 }, (_, i) => makeScan(`scan-${i}`, `2026-11-${10 + i}T10:00:00Z`))
    const r = saveScans(s, many)
    expect(r.kept).toHaveLength(MAX_SCANS)
    expect(r.kept[0].id).toBe('scan-6')
    expect(loadScans(s)).toHaveLength(MAX_SCANS)
  })

  it('shortens code snippets, then drops the oldest scans, when storage is full', () => {
    // Real pages often have long snippets (inline SVG, big wrappers); simulate them.
    const bulky = (scan: SavedScan): SavedScan => ({ ...scan, issues: scan.issues.map((i) => ({ ...i, before: i.before + ' '.repeat(3000) })) })
    const a = bulky(makeScan('scan-a', '2026-11-20T10:00:00Z', [home, survey]))
    const b = bulky(makeScan('scan-b', '2026-11-24T10:00:00Z', [home, survey]))
    const full = JSON.stringify([b, a]).length
    const trimmedBoth = JSON.stringify([trimScan(b), trimScan(a)]).length
    const trimmedOne = JSON.stringify([trimScan(b)]).length
    expect(trimmedBoth).toBeLessThan(full)

    const roomy = new MemoryStorage(trimmedBoth + 10)
    const r1 = saveScans(roomy, [a, b])
    expect(r1).toMatchObject({ ok: true, trimmed: true })
    expect(r1.kept.map((x) => x.id)).toEqual(['scan-b', 'scan-a'])
    expect(loadScans(roomy).flatMap((x) => x.issues).every((i) => i.before.length <= 400 && i.after.length <= 400)).toBe(true)

    const tight = new MemoryStorage(trimmedOne + 10)
    const r2 = saveScans(tight, [a, b])
    expect(r2.ok).toBe(true)
    expect(r2.kept.map((x) => x.id)).toEqual(['scan-b'])

    expect(saveScans(new MemoryStorage(10), [a]).ok).toBe(false)
  })
})

describe('ledger store: engagements', () => {
  let storage: MemoryStorage
  beforeEach(() => {
    storage = new MemoryStorage()
    vi.stubGlobal('localStorage', storage)
    setActivePinia(createPinia())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('opens the sample by default', () => {
    const ledger = useLedger()
    expect(ledger.activeId).toBe(SAMPLE_ID)
    expect(ledger.isSample).toBe(true)
    expect(ledger.engagement.client).toBe('Halcyon Lug & Strap')
    expect(ledger.issues).toHaveLength(SEED_ISSUES.length)
    expect(ledger.engagementOptions).toEqual([{ id: SAMPLE_ID, label: 'Halcyon Lug & Strap (sample)', isSample: true }])
  })

  it('adds a scan, switches to it and remembers it across reloads', () => {
    const ledger = useLedger()
    const pages = [home, survey]
    const id = ledger.addScan(buildScanEngagement(pages, { today: '2026-11-25' }), scanToIssues(pages), new Date('2026-11-25T12:00:00Z'))
    expect(ledger.activeId).toBe(id)
    expect(ledger.isSample).toBe(false)
    expect(ledger.engagement.source).toBe('scan')
    expect(ledger.issues[0].id).toBe('AX-001')
    expect(ledger.engagementOptions[1]).toEqual({ id, label: 'w3.org, scanned 25 Nov 2026', isSample: false })
    expect(storage.getItem(ACTIVE_KEY)).toBe(id)

    setActivePinia(createPinia())
    const reloaded = useLedger()
    expect(reloaded.activeId).toBe(id)
    expect(reloaded.issues).toHaveLength(scanToIssues(pages).length)
  })

  it('keeps status changes per engagement', () => {
    const ledger = useLedger()
    ledger.setStatus('HL-001', 'open', 'Sample note')
    const id = ledger.addScan(buildScanEngagement([home]), scanToIssues([home]))
    ledger.setStatus('AX-001', 'in-remediation', '')
    expect(ledger.byId.get('AX-001')!.status).toBe('in-remediation')

    ledger.switchTo(SAMPLE_ID)
    expect(ledger.byId.get('HL-001')!.history.at(-1)!.note).toBe('Sample note')
    expect(ledger.byId.has('AX-001')).toBe(false)

    ledger.switchTo(id)
    expect(ledger.byId.get('AX-001')!.status).toBe('in-remediation')
    setActivePinia(createPinia())
    expect(useLedger().byId.get('AX-001')!.status).toBe('in-remediation')
  })

  it('deletes a scan and falls back to the sample', () => {
    const ledger = useLedger()
    const id = ledger.addScan(buildScanEngagement([home]), scanToIssues([home]))
    ledger.deleteScan(id)
    expect(ledger.activeId).toBe(SAMPLE_ID)
    expect(ledger.scans).toHaveLength(0)
    expect(storage.getItem(SCANS_KEY)).toBeNull()
    expect(storage.getItem(ACTIVE_KEY)).toBeNull()
    expect(ledger.switchTo('scan-missing')).toBe(false)
  })

  it('falls back to the sample when the remembered scan is gone', () => {
    storage.setItem(ACTIVE_KEY, 'scan-deleted-elsewhere')
    expect(useLedger().activeId).toBe(SAMPLE_ID)
  })

  it('still works in memory when storage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    })
    setActivePinia(createPinia())
    const ledger = useLedger()
    expect(ledger.isSample).toBe(true)
    const id = ledger.addScan(buildScanEngagement([home]), scanToIssues([home]))
    expect(ledger.activeId).toBe(id)
    expect(ledger.storageNotice).toMatch(/could not be saved/)
  })
})

describe('page selection', () => {
  it('validates typed addresses', () => {
    expect(validateSiteUrl('peradeo.com')).toEqual({ url: 'https://peradeo.com/' })
    expect(validateSiteUrl(' http://example.ca/shop/#top ')).toEqual({ url: 'http://example.ca/shop/' })
    for (const bad of ['', 'not a url', 'ftp://example.com', 'localhost:3000', 'http://192.168.1.10', 'intranet', 'https://user:pw@example.com']) {
      expect(validateSiteUrl(bad), bad).toHaveProperty('error')
    }
  })

  it('ticks the home page plus one page per journey and contact', () => {
    const found = [
      'https://shop.example.com/about/',
      'https://shop.example.com/blog/a/',
      'https://shop.example.com/blog/b/',
      'https://shop.example.com/product/fkm-strap/',
      'https://shop.example.com/product/leather-strap/',
      'https://shop.example.com/cart/',
      'https://shop.example.com/checkout/',
      'https://shop.example.com/contact-us/',
      'https://www.shop.example.com/faq/',
      'https://other.example.com/product/x/',
    ]
    const list = candidatePages('https://shop.example.com/', found)
    const ticked = list.filter((c) => c.checked)
    expect(ticked.map((c) => [c.url, c.reason])).toEqual([
      ['https://shop.example.com/', 'Home page'],
      ['https://shop.example.com/product/fkm-strap/', 'Product page'],
      ['https://shop.example.com/cart/', 'Cart'],
      ['https://shop.example.com/checkout/', 'Checkout'],
      ['https://shop.example.com/contact-us/', 'Contact'],
    ])
    const rest = list.filter((c) => !c.checked).map((c) => c.url)
    // Different sections first, the second blog post and product last; other hosts excluded; www counts as the same site.
    expect(rest).toEqual([
      'https://shop.example.com/about/',
      'https://shop.example.com/blog/a/',
      'https://www.shop.example.com/faq/',
      'https://shop.example.com/blog/b/',
      'https://shop.example.com/product/leather-strap/',
    ])
  })

  it(`offers at most ${MAX_PAGES} pages, without duplicates of the home page`, () => {
    const found = ['https://example.org', 'https://example.org/#main', ...Array.from({ length: 40 }, (_, i) => `https://example.org/p${i}`)]
    const list = candidatePages('https://example.org/', found)
    expect(list).toHaveLength(MAX_PAGES)
    expect(list.filter((c) => pageKey(c.url) === 'example.org/')).toHaveLength(1)
    expect(list.filter((c) => c.checked)).toHaveLength(1)
  })

  it('uses the W3C demo home page links from a real scan', () => {
    const list = candidatePages(home.finalUrl, home.links)
    expect(list[0]).toMatchObject({ url: home.finalUrl, checked: true })
    expect(list.length).toBeGreaterThan(3)
    expect(list.every((c) => new URL(c.url).hostname === 'www.w3.org')).toBe(true)
    // Pages next to the address entered come first: the other demo pages, not the W3C home page.
    expect(list.slice(1, 5).map((c) => new URL(c.url).pathname)).toEqual([
      '/WAI/demos/bad/before/news.html',
      '/WAI/demos/bad/before/tickets.html',
      '/WAI/demos/bad/before/survey.html',
      '/WAI/demos/bad/before/template.html',
    ])
  })
})

describe('scan error messages', () => {
  it('turns API errors into plain words', () => {
    expect(describeScanError(403, { error: 'blocked_address' }).message).toMatch(/private or local network/)
    const limited = describeScanError(429, { error: 'rate_limited' }, 290)
    expect(limited.message).toMatch(/Wait about 5 minutes/)
    expect(limited.stopRun).toBe(true)
    expect(describeScanError(502, { error: 'http_error', message: 'The page answered with HTTP 403.' }).message).toMatch(/block automated browsers/)
    expect(describeScanError(502, { error: 'http_error', message: 'The page answered with HTTP 404.' }).message).toBe(
      'The page answered with HTTP 404, so there was nothing to scan.',
    )
    expect(describeScanError(502, { error: 'dns_failed' }).message).toMatch(/could not be found/)
    expect(describeScanError(504, { error: 'nav_timeout' }).message).toMatch(/too long to load/)
    expect(describeScanError(500, {}).message).toMatch(/unexpected error/)
  })
})
