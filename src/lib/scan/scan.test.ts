import { describe, expect, it } from 'vitest'
import homeJson from './fixtures/w3c-bad-home.json'
import ticketsJson from './fixtures/w3c-bad-tickets.json'
import surveyJson from './fixtures/w3c-bad-survey.json'
import type { ScanPageResult, ScanRule } from './types'
import { mapRuleToCriteria, severityFor, tagToSc } from './criteria'
import { journeyForUrl, looksLikeStore, SITE_JOURNEYS, STORE_JOURNEYS, type JourneyConfig } from './journeys'
import { applyFixTemplate, FIX_TEMPLATES, SUGGESTED_FIX_MARKER, type FixContext } from './fixes'
import { contrastRatio, parseContrastSummary, parseHex } from './html'
import { buildScanEngagement, clientName, scanToIssues } from './convert'
import { CRITERIA, CRITERIA_BY_SC } from '../../data/wcag'
import { SEED_ISSUES } from '../../data/issues'
import { acrPlainText, buildAcr } from '../acr'
import { countByStatus, percentDone, remediationQueue, rollupByJourney, scannerSplit } from '../progress'
import { generateStatement, knownLimitations, statementPlainText } from '../statement'
import { filterIssues, DEFAULT_FILTERS, sortIssues } from '../filters'
import { formatDate, isBarrier, isBestPractice, journeysIn } from '../meta'

// Real axe-core 4.14.1 output for the W3C "inaccessible" demo pages, saved with scripts/scan-local.ts.
const home = homeJson as ScanPageResult
const tickets = ticketsJson as ScanPageResult
const survey = surveyJson as ScanPageResult
const pages = [home, tickets, survey]

const rule = (page: ScanPageResult, id: string, kind: 'violations' | 'incomplete' = 'violations'): ScanRule =>
  page[kind].find((r) => r.id === id)!

function ctx(html: string, failureSummary = '', target = 'x'): FixContext {
  return { html, failureSummary, target, count: 1 }
}
const after = (ruleId: string, c: FixContext) => applyFixTemplate(ruleId, c, { help: 'Help text', helpUrl: 'https://example.com/rule' })

describe('rule to criterion mapping', () => {
  it('reads criteria from axe wcag tags', () => {
    expect(tagToSc('wcag111')).toBe('1.1.1')
    expect(tagToSc('wcag1410')).toBe('1.4.10')
    expect(tagToSc('wcag2411')).toBe('2.4.11')
    expect(tagToSc('wcag21aa')).toBeNull()
    expect(tagToSc('wcag2a')).toBeNull()
    expect(tagToSc('best-practice')).toBeNull()
  })

  it('maps real fixture rules to WCAG 2.2 criteria, primary first', () => {
    expect(mapRuleToCriteria('image-alt', rule(home, 'image-alt').tags).sc).toEqual(['1.1.1'])
    expect(mapRuleToCriteria('link-name', rule(home, 'link-name').tags).sc).toEqual(['2.4.4', '4.1.2'])
    expect(mapRuleToCriteria('target-size', rule(home, 'target-size').tags).sc).toEqual(['2.5.8'])
    expect(mapRuleToCriteria('html-has-lang', rule(home, 'html-has-lang').tags).sc).toEqual(['3.1.1'])
    expect(mapRuleToCriteria('label', rule(survey, 'label').tags).sc).toEqual(['4.1.2'])
  })

  it('every criterion produced from the fixtures exists in the WCAG 2.2 table', () => {
    for (const page of pages) {
      for (const r of [...page.violations, ...page.incomplete]) {
        for (const sc of mapRuleToCriteria(r.id, r.tags).sc) expect(CRITERIA_BY_SC[sc], `${r.id} ${sc}`).toBeDefined()
      }
    }
  })

  it('maps best-practice rules to no criterion, with a related one for context', () => {
    const region = mapRuleToCriteria('region', rule(home, 'region').tags)
    expect(region).toMatchObject({ sc: [], bestPractice: true, relatedSc: '2.4.1' })
    expect(region.note).toMatch(/not a WCAG failure/)
    expect(mapRuleToCriteria('heading-order', ['cat.semantics', 'best-practice'])).toMatchObject({ sc: [], relatedSc: '1.3.1' })
    expect(mapRuleToCriteria('some-new-rule', ['best-practice'])).toMatchObject({ sc: [], bestPractice: true, relatedSc: undefined })
  })

  it('does not invent conformance for criteria outside WCAG 2.2 A and AA', () => {
    // 1.4.6 is AAA and 4.1.1 is obsolete in WCAG 2.2.
    const aaa = mapRuleToCriteria('color-contrast-enhanced', ['wcag2aaa', 'wcag146'])
    expect(aaa.sc).toEqual([])
    expect(aaa.note).toMatch(/1\.4\.6.*not a WCAG 2\.2 Level A or AA/)
    expect(mapRuleToCriteria('duplicate-id-aria', ['wcag2a', 'wcag411', 'wcag412']).sc).toEqual(['4.1.2'])
  })
})

describe('severity', () => {
  it('maps axe impact to the ledger scale', () => {
    expect(severityFor('critical', false)).toBe('blocker')
    expect(severityFor('serious', false)).toBe('serious')
    expect(severityFor('moderate', false)).toBe('moderate')
    expect(severityFor('minor', false)).toBe('minor')
    expect(severityFor(null, false)).toBe('moderate')
  })

  it('caps best-practice findings at moderate', () => {
    expect(severityFor('critical', true)).toBe('moderate')
    expect(severityFor('serious', true)).toBe('moderate')
    expect(severityFor('minor', true)).toBe('minor')
  })
})

describe('journeys', () => {
  it.each([
    ['https://shop.example.com/', 'browse'],
    ['https://shop.example.com/about-us/', 'browse'],
    ['https://shop.example.com/shop/', 'browse'],
    ['https://shop.example.com/shop/page/2/', 'browse'],
    ['https://shop.example.com/product-category/straps/', 'browse'],
    ['https://shop.example.com/collections/leather', 'browse'],
    ['https://shop.example.com/product/fkm-rubber-strap-22mm/', 'product'],
    ['https://example.myshopify.com/products/horween-strap?variant=4412', 'product'],
    ['https://shop.example.com/shop/horween-chromexcel-strap/', 'product'],
    ['https://shop.example.com/cart/', 'cart'],
    ['https://shop.example.com/basket', 'cart'],
    ['https://shop.example.com/checkout/', 'checkout'],
    ['https://shop.example.com/checkout/order-pay/4127/?key=wc_order_x', 'checkout'],
    ['https://example.myshopify.com/checkouts/c/8f2a1b', 'checkout'],
    ['https://shop.example.com/cart/checkout', 'checkout'],
  ])('%s is %s', (url, journey) => expect(journeyForUrl(url)).toBe(journey))

  it('uses "Other pages" for sites that are not stores', () => {
    expect(journeyForUrl('https://example.org/about', SITE_JOURNEYS)).toBe('other')
    expect(looksLikeStore(pages.map((p) => p.finalUrl))).toBe(false)
    expect(looksLikeStore(['https://shop.example.com/', 'https://shop.example.com/cart/'])).toBe(true)
  })

  it('accepts a custom rule set', () => {
    const custom: JourneyConfig = { rules: [{ journey: 'checkout', pattern: /^\/book\// }], fallback: 'other' }
    expect(journeyForUrl('https://clinic.example.ca/book/physio', custom)).toBe('checkout')
    expect(journeyForUrl('https://clinic.example.ca/team', custom)).toBe('other')
  })
})

describe('grouping scan results into issues', () => {
  const issues = scanToIssues(pages)

  it('makes one issue per axe rule per page', () => {
    const expected = pages.reduce((n, p) => n + p.violations.length + p.incomplete.length, 0)
    expect(issues).toHaveLength(expected)
    const keys = issues.map((i) => `${i.scan!.ruleId}|${i.scan!.pageUrl}|${i.status}`)
    expect(new Set(keys).size).toBe(issues.length)
    expect(new Set(issues.map((i) => i.id)).size).toBe(issues.length)
    expect(issues[0].id).toBe('AX-001')
  })

  it('lists the affected elements and uses the first node as Before', () => {
    const img = issues.find((i) => i.scan!.ruleId === 'image-alt' && i.page.endsWith('home.html'))!
    const raw = rule(home, 'image-alt')
    expect(img.scan!.nodeCount).toBe(33)
    expect(img.scan!.selectors).toHaveLength(5)
    expect(img.scan!.selectors[0]).toBe(raw.nodes[0].target)
    expect(img.selector).toBe(raw.nodes[0].target)
    expect(img.before).toBe(raw.nodes[0].html)
    expect(img.whyItFails).toContain('33 elements')
    expect(img.whyItFails).toContain('and 28 more')
    expect(img.title).toBe('33 images without a text alternative')
    expect(img.page).toBe('/WAI/demos/bad/before/home.html')
  })

  it('sets severity, criteria, found by, status and retests', () => {
    const img = issues.find((i) => i.scan!.ruleId === 'image-alt')!
    expect(img).toMatchObject({ severity: 'blocker', sc: ['1.1.1'], foundBy: ['axe'], status: 'open', lang: 'html' })
    expect(Object.values(img.retests).every((r) => r.result === 'not-run')).toBe(true)
    expect(img.history[0]).toMatchObject({ actor: 'Automated scan', status: 'open' })
    const region = issues.find((i) => i.scan!.ruleId === 'region')!
    expect(region).toMatchObject({ sc: [], severity: 'moderate' })
    expect(region.scan).toMatchObject({ bestPractice: true, relatedSc: '2.4.1' })
  })

  it('marks a rule site-wide when the same element fails on every scanned page', () => {
    const lang = issues.filter((i) => i.scan!.ruleId === 'html-has-lang')
    expect(lang).toHaveLength(3)
    expect(lang.every((i) => i.siteWide)).toBe(true)
    // Different first element on each page (the report link for that page).
    expect(issues.filter((i) => i.scan!.ruleId === 'target-size').every((i) => !i.siteWide)).toBe(true)
    expect(scanToIssues([home]).every((i) => !i.siteWide)).toBe(true)
  })

  it('assigns journeys with the auto rule set', () => {
    expect(issues.every((i) => i.journey === 'other')).toBe(true)
    const storePage: ScanPageResult = { ...home, url: 'https://shop.example.com/checkout/', finalUrl: 'https://shop.example.com/checkout/' }
    const homePage: ScanPageResult = { ...home, url: 'https://shop.example.com/', finalUrl: 'https://shop.example.com/' }
    const store = scanToIssues([homePage, storePage])
    expect(new Set(store.map((i) => i.journey))).toEqual(new Set(['browse', 'checkout']))
    expect(scanToIssues([home], { journeys: STORE_JOURNEYS }).every((i) => i.journey === 'browse')).toBe(true)
  })

  it('orders violations by page and severity, then needs-review items last', () => {
    const firstReview = issues.findIndex((i) => i.status === 'needs-review')
    expect(firstReview).toBeGreaterThan(0)
    expect(issues.slice(firstReview).every((i) => i.status === 'needs-review')).toBe(true)
    expect(issues[0].severity).toBe('blocker')
  })
})

describe('needs-review (incomplete) results', () => {
  const issues = scanToIssues([home])
  const review = issues.filter((i) => i.status === 'needs-review')

  it('become needs-review issues found by axe (needs review), with no suggested code', () => {
    expect(review).toHaveLength(home.incomplete.length)
    const contrast = review[0]
    expect(contrast.foundBy).toEqual(['axe-review'])
    expect(contrast.title).toMatch(/^Check: /)
    expect(contrast.after).toBe('')
    expect(contrast.scan!.suggestedFix).toBe(false)
    expect(contrast.whyItFails).toMatch(/could not decide/)
    expect(contrast.whyItFails).toContain('background image')
    expect(contrast.remediation).toMatch(/^If manual testing confirms the barrier: /)
  })

  it('stay out of the remediation queue, percent done and the public statement', () => {
    expect(remediationQueue(issues).some((i) => i.status === 'needs-review')).toBe(false)
    const counts = countByStatus(issues)
    expect(counts['needs-review']).toBe(review.length)
    expect(percentDone(counts)).toBe(0)
    // Only confirmed barriers are published; review items and best-practice improvements are not.
    const limitations = knownLimitations(issues).flatMap((g) => g.items)
    expect(limitations).toHaveLength(issues.filter(isBarrier).length)
  })
})

describe('fix templates', () => {
  it('covers at least 40 rules, and every template runs on odd input without throwing', () => {
    expect(Object.keys(FIX_TEMPLATES).length).toBeGreaterThanOrEqual(40)
    for (const [id, t] of Object.entries(FIX_TEMPLATES)) {
      expect(t.title(3), id).toBeTruthy()
      expect(() => t.fix?.(ctx('<div class="x">Text</div>', 'Fix any of the following:\n  something'))).not.toThrow()
      expect(() => t.fix?.(ctx(''))).not.toThrow()
    }
  })

  it('image-alt adds an alt placeholder and marks the code as a suggestion', () => {
    const r = after('image-alt', ctx('<img src="/img/hero.jpg" width="640">'))
    expect(r.after.split('\n')[0]).toBe(SUGGESTED_FIX_MARKER)
    expect(r.after).toContain('<img src="/img/hero.jpg" width="640" alt="[Describe the image, or leave empty if decorative]">')
    expect(r.notes).toMatch(/^Suggested fix, review before shipping\./)
    expect(r.notes).toContain('https://example.com/rule')
  })

  it('link-name puts the name on the image inside an image link', () => {
    const r = after('link-name', ctx('<a href="/cart"><img src="cart.svg"></a>'))
    expect(r.after).toContain('<a href="/cart"><img src="cart.svg" alt="[Where this link goes]"></a>')
    const text = after('link-name', ctx('<a href="/cart"><svg></svg></a>'))
    expect(text.after).toContain('<a href="/cart" aria-label="[Where this link goes]">')
  })

  it('color-contrast computes a passing colour from the real failure summary', () => {
    const node = rule(home, 'color-contrast').nodes[0]
    const finding = parseContrastSummary(node.failureSummary)!
    expect(finding).toEqual({ ratio: 3.88, fg: '#41545d', bg: '#a9b8bf', expected: 4.5 })
    const r = after('color-contrast', ctx(node.html, node.failureSummary, node.target))
    const color = /color: (#[0-9a-f]{6})/.exec(r.after)![1]
    expect(contrastRatio(parseHex(color)!, parseHex('#a9b8bf')!)).toBeGreaterThanOrEqual(4.5)
    expect(r.after).toContain('was #41545d')
  })

  it('label and select-name add a tied label', () => {
    const r = after('label', ctx('<input type="email" name="billing_email">'))
    expect(r.after).toContain('<label for="billing_email-input">[Field label]</label>')
    expect(r.after).toContain('id="billing_email-input"')
    const s = after('select-name', ctx('<select id="size">'))
    expect(s.after).toContain('<label for="size">[What this list chooses]</label>\n<select id="size">')
  })

  it('html-has-lang, target-size and heading-order', () => {
    expect(after('html-has-lang', ctx('<html>')).after).toContain('<html lang="en">')
    expect(after('target-size', ctx('<a href="/x" style="color: red">x</a>')).after).toContain(
      'style="color: red; display: inline-block; min-width: 24px; min-height: 24px"',
    )
    expect(after('heading-order', ctx('<h4 class="t">Reviews</h4>')).after).toContain('<h3 class="t">Reviews</h3>')
  })

  it('ARIA templates read the attribute from the failure summary', () => {
    const allowed = after('aria-allowed-attr', ctx('<a href="/x" aria-checked="true">x</a>', 'Fix all of the following:\n  ARIA attribute is not allowed: aria-checked="true"'))
    expect(allowed.after).toContain('<a href="/x">x</a>')
    const misspelt = after('aria-valid-attr', ctx('<div role="dialog" aria-labeledby="t1">', 'Invalid ARIA attribute name: aria-labeledby'))
    expect(misspelt.after).toContain('<div role="dialog" aria-labelledby="t1">')
  })

  it('autocomplete-valid guesses a token from the field name', () => {
    expect(after('autocomplete-valid', ctx('<input name="billing_email" autocomplete="mail">')).after).toContain('autocomplete="email"')
  })

  it('falls back to axe help text with no After code when there is no template', () => {
    const r = after('some-future-rule', ctx('<div>'))
    expect(r.after).toBe('')
    expect(r.notes).toContain('Help text')
    expect(r.notes).toContain('https://example.com/rule')
  })

  it('leaves After empty when a template cannot show the fix from one element', () => {
    expect(after('region', ctx('<p id="logos">Logo</p>')).after).toBe('')
    expect(after('list', ctx('<ul><div>x</div></ul>')).after).toBe('')
  })
})

describe('scanned engagement, ACR, statement and progress', () => {
  const issues = scanToIssues(pages)
  const eng = buildScanEngagement(pages, { today: '2026-11-25' })

  it('builds an engagement at step 1 for the scanned pages', () => {
    expect(eng).toMatchObject({
      client: 'w3.org',
      standard: 'WCAG 2.2 Level AA',
      currentStep: 1,
      reportDate: '2026-11-25',
      templatesTested: 3,
      source: 'scan',
      automatedOnly: true,
      siteKind: 'site',
      notApplicable: {},
      remediationTarget: '',
    })
    expect(eng.steps[0]).toMatchObject({ name: 'Accessibility assessment & audit', start: '2026-11-25' })
    expect(eng.steps).toHaveLength(4)
    expect(eng.pages).toEqual(pages.map((p) => p.finalUrl))
    expect(formatDate(eng.steps[3].start)).toBe('Not scheduled')
  })

  it('names the client from the home page title, else the host', () => {
    const root: ScanPageResult = { ...home, url: 'https://peradeo.com/', finalUrl: 'https://peradeo.com/', title: 'Peradeo - Web Accessibility Audit' }
    expect(clientName([root])).toBe('Peradeo')
    expect(clientName([home])).toBe('w3.org')
  })

  it('ACR: confirmed failures count, untested criteria are "not evaluated", nothing is "supports"', () => {
    const acr = buildAcr(issues, CRITERIA, eng.notApplicable, { automatedOnly: eng.automatedOnly })
    const row = (sc: string) => acr.rows.find((r) => r.criterion.sc === sc)!
    expect(row('1.1.1').conformance).toBe('does-not-support') // blocker
    expect(row('3.1.1').conformance).toBe('does-not-support') // serious and site-wide
    expect(row('2.5.8').conformance).toBe('partially-supports') // serious, page-specific
    expect(row('2.1.1').conformance).toBe('not-evaluated')
    expect(acr.counts.supports).toBe(0)
    expect(acr.counts['not-applicable']).toBe(0)
    expect(row('1.4.3').needsReview.length).toBe(3)
    expect(row('1.4.3').remarks).toMatch(/3 automated results need manual review/)
    // Best-practice findings never reach the ACR.
    expect(acr.rows.flatMap((r) => r.unresolved).some((i) => i.scan?.bestPractice)).toBe(false)
    const text = acrPlainText(acr, { client: eng.client, standard: eng.standard, date: eng.reportDate })
    expect(text).toContain('Not evaluated (automated testing only):')
  })

  it('ACR: a criterion with only needs-review results is not evaluated, not failed', () => {
    const reviewOnly = scanToIssues([home]).filter((i) => i.status === 'needs-review')
    const acr = buildAcr(reviewOnly, CRITERIA, {}, { automatedOnly: true })
    expect(acr.rows.find((r) => r.criterion.sc === '1.4.3')!.conformance).toBe('not-evaluated')
  })

  it('progress functions run on scanned issues', () => {
    const rollup = rollupByJourney(issues)
    expect(rollup.map((r) => r.journey)).toEqual(['browse', 'product', 'cart', 'checkout', 'other'])
    expect(rollup.find((r) => r.journey === 'other')!.total).toBe(issues.filter((i) => !isBestPractice(i)).length)
    const split = scannerSplit(issues)
    // Needs-review items and best-practice improvements are not barriers, so the split counts only confirmed ones.
    expect(split.automated).toBe(issues.filter(isBarrier).length)
    expect(split.byMethod.map((m) => m.method)).toEqual(['axe'])
    expect(remediationQueue(issues)[0].severity).toBe('blocker')
    expect(sortIssues(issues, 'sc', 'asc').at(-1)!.sc).toEqual([]) // best practice sorts last
    expect(filterIssues(issues, { ...DEFAULT_FILTERS, status: 'needs-review' })).toHaveLength(3)
  })

  it('the statement describes automated testing honestly', () => {
    const s = generateStatement(
      { organisation: '', jurisdiction: 'saskatchewan', email: 'access@example.org', phone: '', responseDays: 5, date: '2026-11-25' },
      issues,
      eng,
    )
    const text = statementPlainText(s)
    expect(text).toContain('Accessibility statement for w3.org')
    expect(text).toContain('our website')
    expect(text).toContain('partially conforms')
    expect(text).toContain('axe-core')
    expect(text).toContain('will add a date')
    expect(text).not.toContain('NVDA')
    expect(text).not.toContain('online store')
    expect(text).not.toContain('Check:')
  })

  it('the sample engagement keeps its four store journeys', () => {
    expect(journeysIn(SEED_ISSUES)).toEqual(['browse', 'product', 'cart', 'checkout'])
    expect(rollupByJourney(SEED_ISSUES)).toHaveLength(4)
  })
})
