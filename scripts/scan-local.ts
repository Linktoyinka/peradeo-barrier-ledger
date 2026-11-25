// Local test runner for the scan core. Uses installed Chrome on Windows (or CHROME_PATH).
//   npm run scan -- https://example.com
//   npm run scan -- --sitemap https://example.com
//   npm run scan -- --json https://example.com      (prints the full API response)

import { ScanError } from '../api/_lib/errors.js'
import { discoverFromSitemap, scanPage } from '../api/_lib/scan-core.js'

const args = process.argv.slice(2)
const asJson = args.includes('--json')
const sitemap = args.includes('--sitemap')
const target = args.find((a) => !a.startsWith('--'))

if (!target) {
  console.error('Usage: npm run scan -- [--json] [--sitemap] <url>')
  process.exit(1)
}

try {
  const started = Date.now()
  if (sitemap) {
    const result = await discoverFromSitemap(target)
    if (asJson) console.log(JSON.stringify(result, null, 2))
    else {
      console.log(`Sitemap: ${result.sitemapUrl ?? 'none found'}  (${result.urls.length} page URLs)`)
      for (const u of result.urls) console.log(`  ${u}`)
    }
  } else {
    const r = await scanPage(target)
    if (asJson) console.log(JSON.stringify(r, null, 2))
    else {
      const seconds = ((Date.now() - started) / 1000).toFixed(1)
      console.log(`${r.title || '(no title)'}\n${r.finalUrl}`)
      console.log(`axe ${r.axeVersion}, ${seconds}s, ${r.passesCount} rules passed, ${r.blockedRequests} requests blocked\n`)
      const row = (rule: (typeof r.violations)[number]) =>
        `  ${rule.id.padEnd(32)} ${String(rule.impact ?? '-').padEnd(9)} ${String(rule.nodeCount).padStart(4)}  ${rule.help}`
      console.log(`Violations: ${r.violations.length} rules, ${r.violations.reduce((n, v) => n + v.nodeCount, 0)} elements`)
      r.violations.forEach((v) => console.log(row(v)))
      console.log(`\nNeeds review (incomplete): ${r.incomplete.length} rules, ${r.incomplete.reduce((n, v) => n + v.nodeCount, 0)} elements`)
      r.incomplete.forEach((v) => console.log(row(v)))
      console.log(`\nSame-origin links: ${r.links.length}`)
    }
  }
} catch (err) {
  if (err instanceof ScanError) {
    console.error(`HTTP ${err.status} ${err.code}: ${err.message}`)
    process.exit(2)
  }
  throw err
}
