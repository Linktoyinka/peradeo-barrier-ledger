// Browser client for /api/scan. VITE_SCAN_API_BASE points it at another deployment during local
// development; by default it calls the same origin.

import type { ScanPageResult } from './types'

export function scanApiBase(): string {
  const base = (import.meta.env?.VITE_SCAN_API_BASE as string | undefined) ?? ''
  return base.replace(/\/+$/, '')
}

export class ScanRequestError extends Error {
  readonly status: number
  readonly code: string
  /** True when later pages would fail the same way, so the run should stop. */
  readonly stopRun: boolean

  constructor(status: number, code: string, message: string, stopRun = false) {
    super(message)
    this.name = 'ScanRequestError'
    this.status = status
    this.code = code
    this.stopRun = stopRun
  }
}

interface ErrorBody {
  error?: string
  message?: string
}

/** Plain-language message for a failed scan request. */
export function describeScanError(status: number, body: ErrorBody, retryAfterSeconds?: number): ScanRequestError {
  const code = body.error ?? 'unknown'
  const server = body.message ?? ''
  switch (status) {
    case 400:
      return new ScanRequestError(status, code, server || 'The scanner could not read that address.')
    case 403:
      return new ScanRequestError(status, code, 'This address points to a private or local network, so it cannot be scanned.')
    case 429: {
      const minutes = retryAfterSeconds ? Math.max(1, Math.ceil(retryAfterSeconds / 60)) : 10
      return new ScanRequestError(
        status,
        code,
        `Too many scans from this connection. Wait about ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`,
        true,
      )
    }
    case 502:
      if (code === 'http_error' && /HTTP 403/.test(server)) {
        return new ScanRequestError(status, code, 'The site refused the scanner (HTTP 403). Some sites block automated browsers, so this page cannot be scanned from here.')
      }
      if (code === 'http_error') return new ScanRequestError(status, code, `${server.replace(/\.$/, '')}, so there was nothing to scan.`)
      if (code === 'dns_failed') return new ScanRequestError(status, code, 'That website could not be found. Check the address.')
      return new ScanRequestError(status, code, server ? `The page could not be loaded. ${server}` : 'The page could not be loaded.')
    case 504:
      return new ScanRequestError(status, code, 'The page took too long to load, so the scan was stopped. Try again, or choose a lighter page.')
    default:
      return new ScanRequestError(status, code, 'The scanner hit an unexpected error. Try again in a minute.')
  }
}

async function readError(res: Response): Promise<ScanRequestError> {
  let body: ErrorBody = {}
  try {
    body = (await res.json()) as ErrorBody
  } catch {
    // Not JSON (for example a platform error page).
  }
  const retry = Number(res.headers.get('retry-after')) || undefined
  return describeScanError(res.status, body, retry)
}

function networkError(err: unknown): never {
  if (err instanceof DOMException && err.name === 'AbortError') throw err
  throw new ScanRequestError(0, 'network', 'Could not reach the scanner. Check your connection and try again.')
}

export async function fetchSitemap(site: string, signal?: AbortSignal): Promise<string[]> {
  let res: Response
  try {
    res = await fetch(`${scanApiBase()}/api/scan?sitemap=${encodeURIComponent(site)}`, { signal })
  } catch (err) {
    networkError(err)
  }
  if (!res.ok) throw await readError(res)
  const data = (await res.json()) as { urls?: unknown }
  return Array.isArray(data.urls) ? data.urls.filter((u): u is string => typeof u === 'string') : []
}

export async function scanPage(url: string, signal?: AbortSignal): Promise<ScanPageResult> {
  let res: Response
  try {
    res = await fetch(`${scanApiBase()}/api/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    })
  } catch (err) {
    networkError(err)
  }
  if (!res.ok) throw await readError(res)
  return (await res.json()) as ScanPageResult
}
