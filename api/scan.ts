// POST /api/scan  {"url": "https://example.com/page"}  -> axe results for that one page
// GET  /api/scan?sitemap=https://example.com           -> up to 50 page URLs from /sitemap.xml
//
// Vercel Node.js function using Web-standard Request and Response. The scan logic lives in _lib so the
// local runner and the tests use the same code.

import { ScanError } from './_lib/errors.js'
import { clientIp, createRateLimiter } from './_lib/rate-limit.js'
import { discoverFromSitemap, scanPage } from './_lib/scan-core.js'

// Best-effort, per warm instance; see rate-limit.ts.
const scanLimiter = createRateLimiter(30, 10 * 60 * 1000)
const sitemapLimiter = createRateLimiter(60, 10 * 60 * 1000)

const MAX_BODY_BYTES = 8 * 1024

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })
}

function errorResponse(err: unknown): Response {
  if (err instanceof ScanError) return json(err.status, { error: err.code, message: err.message })
  console.error('scan failed', err)
  return json(500, { error: 'internal', message: 'The scanner hit an unexpected error.' })
}

function limited(retryAfter: number): Response {
  return json(
    429,
    { error: 'rate_limited', message: `Too many scans from this address. Try again in ${retryAfter} seconds.` },
    { 'retry-after': String(retryAfter) },
  )
}

export async function POST(request: Request): Promise<Response> {
  const retryAfter = scanLimiter.hit(clientIp(request.headers))
  if (retryAfter) return limited(retryAfter)

  let body: unknown
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return json(400, { error: 'bad_request', message: 'Request body is too large.' })
    body = JSON.parse(text)
  } catch {
    return json(400, { error: 'bad_request', message: 'Send a JSON body like {"url": "https://example.com"}.' })
  }
  const url = body && typeof body === 'object' ? (body as { url?: unknown }).url : undefined

  try {
    return json(200, await scanPage(url as string))
  } catch (err) {
    return errorResponse(err)
  }
}

export async function GET(request: Request): Promise<Response> {
  const origin = new URL(request.url).searchParams.get('sitemap')
  if (!origin) {
    return json(400, { error: 'bad_request', message: 'Use POST with {"url"} to scan a page, or GET ?sitemap=<origin> to list pages.' })
  }
  const retryAfter = sitemapLimiter.hit(clientIp(request.headers))
  if (retryAfter) return limited(retryAfter)
  try {
    return json(200, await discoverFromSitemap(origin))
  } catch (err) {
    return errorResponse(err)
  }
}
