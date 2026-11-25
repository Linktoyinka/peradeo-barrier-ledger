// URL and address checks for the scanner. Everything here is pure except checkPublicUrl,
// which takes the DNS resolver as a parameter so tests can pass a fake one.

import { isIP } from 'node:net'
import { ScanError } from './errors.js'

/** Ports a scan may target. Public sites live on these; anything else is refused. */
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443'])

const BLOCKED_NAME_SUFFIXES = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home.arpa', '.localdomain']
const BLOCKED_NAMES = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback', 'metadata', 'metadata.google.internal'])

export type Resolver = (hostname: string) => Promise<string[]>

/** Strips IPv6 brackets and a trailing root dot, and lower-cases. */
export function normaliseHost(hostname: string): string {
  let h = hostname.trim().toLowerCase()
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1)
  while (h.endsWith('.')) h = h.slice(0, -1)
  return h
}

/** True for names that only make sense inside a private network. IP literals are not judged here. */
export function isBlockedHostname(hostname: string): boolean {
  const h = normaliseHost(hostname)
  if (!h) return true
  if (isIP(h)) return false
  if (BLOCKED_NAMES.has(h)) return true
  if (BLOCKED_NAME_SUFFIXES.some((s) => h.endsWith(s))) return true
  // Single-label names ("intranet", "router") resolve through local search domains.
  if (!h.includes('.')) return true
  return false
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let n = 0
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const v = Number(p)
    if (v > 255) return null
    n = n * 256 + v
  }
  return n
}

// [network, prefix length]
const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8], // "this network", includes 0.0.0.0
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT; also some cloud metadata (100.100.100.200)
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, includes 169.254.169.254 metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
]

const BLOCKED_V4_INT = BLOCKED_V4.map(([net, bits]) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return { base: (ipv4ToInt(net)! & mask) >>> 0, mask }
})

export function isPrivateIPv4(ip: string): boolean {
  const n = ipv4ToInt(ip)
  if (n === null) return true // unparseable: refuse
  return BLOCKED_V4_INT.some(({ base, mask }) => ((n & mask) >>> 0) === base)
}

/** Expands an IPv6 address into eight 16-bit numbers, or null when it is not valid. */
export function expandIPv6(ip: string): number[] | null {
  let s = normaliseHost(ip)
  const zone = s.indexOf('%')
  if (zone !== -1) s = s.slice(0, zone)
  // Embedded IPv4 tail (::ffff:1.2.3.4)
  const lastColon = s.lastIndexOf(':')
  const tail = s.slice(lastColon + 1)
  if (tail.includes('.')) {
    const n = ipv4ToInt(tail)
    if (n === null) return null
    s = `${s.slice(0, lastColon + 1)}${((n >>> 16) & 0xffff).toString(16)}:${(n & 0xffff).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const parse = (part: string) => (part === '' ? [] : part.split(':'))
  const head = parse(halves[0])
  const rest = halves.length === 2 ? parse(halves[1]) : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 && missing !== 0) return null
  if (halves.length === 2 && missing < 1) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest]
  const out: number[] = []
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    out.push(parseInt(g, 16))
  }
  return out.length === 8 ? out : null
}

export function isPrivateIPv6(ip: string): boolean {
  const g = expandIPv6(ip)
  if (!g) return true
  const allZeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0)
  // :: (unspecified) and ::1 (loopback)
  if (allZeroUpTo(7) && (g[7] === 0 || g[7] === 1)) return true
  // IPv4-mapped ::ffff:a.b.c.d and the deprecated IPv4-compatible ::a.b.c.d
  if (allZeroUpTo(5) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateIPv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`)
  }
  // NAT64 64:ff9b::/96 carries an IPv4 address in the last 32 bits
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPrivateIPv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`)
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 unique local (includes fd00:ec2::254 metadata)
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true // fec0::/10 old site-local
  if ((g[0] & 0xff00) === 0xff00) return true // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true // documentation
  return false
}

/** True when an address must never be contacted. Anything that is not a valid IP counts as private. */
export function isPrivateAddress(ip: string): boolean {
  const h = normaliseHost(ip)
  const v = isIP(h.split('%')[0])
  if (v === 4) return isPrivateIPv4(h)
  if (v === 6) return isPrivateIPv6(h)
  return true
}

/**
 * Parses user input into a URL a scan may open. Adds https:// when the scheme is missing.
 * Throws ScanError 400 for malformed input and 403 for local names, private IP literals or odd ports.
 */
export function parseScanUrl(input: unknown): URL {
  if (typeof input !== 'string' || !input.trim()) throw new ScanError(400, 'bad_url', 'Send a JSON body like {"url": "https://example.com"}.')
  const raw = input.trim()
  if (raw.length > 2048) throw new ScanError(400, 'bad_url', 'That URL is longer than 2,048 characters.')
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new ScanError(400, 'bad_url', 'That is not a valid URL.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ScanError(400, 'bad_url', 'Only http and https URLs can be scanned.')
  if (url.username || url.password) throw new ScanError(400, 'bad_url', 'URLs with a username or password cannot be scanned.')
  assertPublicTarget(url)
  url.hash = ''
  return url
}

/**
 * Checks a URL without DNS: scheme, port, local names and private IP literals.
 * Used for the requested URL, every redirect hop and every in-page request.
 */
export function assertPublicTarget(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ScanError(403, 'blocked_scheme', `Requests to ${url.protocol} URLs are not allowed.`)
  if (!ALLOWED_PORTS.has(url.port)) throw new ScanError(403, 'blocked_port', `Port ${url.port} is not allowed. Use 80, 443, 8080 or 8443.`)
  const host = normaliseHost(url.hostname)
  if (isBlockedHostname(host)) throw new ScanError(403, 'blocked_host', `${host || 'That host'} is a local or private name and cannot be scanned.`)
  if (isIP(host) && isPrivateAddress(host)) throw new ScanError(403, 'blocked_address', `${host} is a private or reserved address and cannot be scanned.`)
}

/** Throws 403 when any resolved address is private. One bad address is enough to refuse the host. */
export function assertPublicAddresses(host: string, addresses: string[]): void {
  if (addresses.length === 0) throw new ScanError(502, 'dns_failed', `${host} did not resolve to any address.`)
  const bad = addresses.find((a) => isPrivateAddress(a))
  if (bad) throw new ScanError(403, 'blocked_address', `${host} resolves to ${bad}, a private or reserved address.`)
}

/** Full check for one URL: static checks, then DNS through the given resolver. */
export async function checkPublicUrl(url: URL, resolve: Resolver): Promise<void> {
  assertPublicTarget(url)
  const host = normaliseHost(url.hostname)
  if (isIP(host)) return
  let addresses: string[]
  try {
    addresses = await resolve(host)
  } catch {
    throw new ScanError(502, 'dns_failed', `${host} could not be found. Check the address.`)
  }
  assertPublicAddresses(host, addresses)
}

/**
 * Re-checks every hop of a redirect chain, ending with the final URL.
 * A public URL that redirects to a private one is refused.
 */
export async function checkRedirectChain(chain: string[], resolve: Resolver): Promise<void> {
  for (const hop of chain) {
    let url: URL
    try {
      url = new URL(hop)
    } catch {
      throw new ScanError(502, 'bad_redirect', 'The page redirected to an invalid URL.')
    }
    await checkPublicUrl(url, resolve)
  }
}

/** Resolver backed by the operating system, the same one Chrome uses. */
export async function systemResolver(hostname: string): Promise<string[]> {
  const { lookup } = await import('node:dns/promises')
  const results = await lookup(hostname, { all: true, verbatim: true })
  return results.map((r) => r.address)
}

/** Caches lookups for the life of one scan so in-page requests to the same host resolve once. */
export function cachedResolver(resolve: Resolver): Resolver {
  const cache = new Map<string, Promise<string[]>>()
  return (hostname) => {
    let hit = cache.get(hostname)
    if (!hit) {
      hit = resolve(hostname)
      cache.set(hostname, hit)
    }
    return hit
  }
}
