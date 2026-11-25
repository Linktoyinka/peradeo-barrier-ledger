import { describe, expect, it } from 'vitest'
import { ScanError } from './errors.js'
import {
  assertPublicAddresses,
  cachedResolver,
  checkPublicUrl,
  checkRedirectChain,
  expandIPv6,
  isBlockedHostname,
  isPrivateAddress,
  parseScanUrl,
  type Resolver,
} from './safety.js'

function statusOf(fn: () => unknown): number | null {
  try {
    fn()
    return null
  } catch (err) {
    return err instanceof ScanError ? err.status : -1
  }
}

async function statusOfAsync(p: Promise<unknown>): Promise<number | null> {
  try {
    await p
    return null
  } catch (err) {
    return err instanceof ScanError ? err.status : -1
  }
}

/** Fake DNS: names map to fixed addresses; unknown names fail like NXDOMAIN. */
function fakeDns(table: Record<string, string[]>): Resolver {
  return async (host) => {
    const hit = table[host]
    if (!hit) throw new Error('ENOTFOUND')
    return hit
  }
}

describe('isPrivateAddress (IPv4)', () => {
  it.each([
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '127.0.0.1',
    '127.8.9.10',
    '169.254.169.254',
    '169.254.0.1',
    '0.0.0.0',
    '100.100.100.200',
    '224.0.0.1',
    '255.255.255.255',
  ])('blocks %s', (ip) => expect(isPrivateAddress(ip)).toBe(true))

  it.each(['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '192.169.0.1', '11.0.0.1', '76.76.21.21'])('allows %s', (ip) =>
    expect(isPrivateAddress(ip)).toBe(false),
  )
})

describe('isPrivateAddress (IPv6)', () => {
  it.each([
    '::1',
    '::',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    'fc00::1',
    'fd12:3456:789a::1',
    'fd00:ec2::254',
    'fe80::1',
    'fe80::1%eth0',
    'febf::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.5',
    '::ffff:169.254.169.254',
    '64:ff9b::10.0.0.1',
  ])('blocks %s', (ip) => expect(isPrivateAddress(ip)).toBe(true))

  it.each(['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::8.8.8.8', '2a00::1'])(
    'allows %s',
    (ip) => expect(isPrivateAddress(ip)).toBe(false),
  )

  it('treats anything that is not an IP as private', () => {
    expect(isPrivateAddress('not-an-ip')).toBe(true)
    expect(isPrivateAddress('1.2.3')).toBe(true)
  })

  it('expands compressed addresses', () => {
    expect(expandIPv6('2001:db8::1')).toEqual([0x2001, 0xdb8, 0, 0, 0, 0, 0, 1])
    expect(expandIPv6('::ffff:1.2.3.4')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x0102, 0x0304])
    expect(expandIPv6('1::2::3')).toBeNull()
  })
})

describe('isBlockedHostname', () => {
  it.each(['localhost', 'LOCALHOST.', 'app.localhost', 'printer.local', 'metadata.google.internal', 'intranet', 'router.lan'])(
    'blocks %s',
    (h) => expect(isBlockedHostname(h)).toBe(true),
  )
  it.each(['peradeo.com', 'www.w3.org', 'shop.example.co.uk'])('allows %s', (h) => expect(isBlockedHostname(h)).toBe(false))
})

describe('parseScanUrl', () => {
  it('accepts http and https and adds https when the scheme is missing', () => {
    expect(parseScanUrl('https://peradeo.com/about#team').href).toBe('https://peradeo.com/about')
    expect(parseScanUrl('http://example.com').protocol).toBe('http:')
    expect(parseScanUrl('  www.w3.org/WAI/  ').href).toBe('https://www.w3.org/WAI/')
  })

  it.each(['', '   ', 'not a url at all', 'ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@example.com'])(
    'rejects %j with 400',
    (input) => expect(statusOf(() => parseScanUrl(input))).toBe(400),
  )

  it('rejects non-string input with 400', () => {
    expect(statusOf(() => parseScanUrl(undefined))).toBe(400)
    expect(statusOf(() => parseScanUrl({ url: 'x' }))).toBe(400)
  })

  it.each([
    'http://localhost:3000',
    'http://127.0.0.1',
    'http://2130706433', // 127.0.0.1 as a single number; the URL parser normalises it
    'http://0x7f.0.0.1',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1',
    'http://0.0.0.0',
    'http://intranet/',
    'https://example.com:22/',
  ])('rejects %s with 403', (input) => expect(statusOf(() => parseScanUrl(input))).toBe(403))
})

describe('checkPublicUrl with DNS', () => {
  const dns = fakeDns({
    'peradeo.com': ['76.76.21.21'],
    'sneaky.example.com': ['93.184.216.34', '10.1.2.3'],
    'rebind.example.com': ['127.0.0.1'],
    'v6-private.example.com': ['fd00::5'],
    'v6-public.example.com': ['2606:4700::6810:84e5'],
  })

  it('allows hosts that resolve to public addresses', async () => {
    expect(await statusOfAsync(checkPublicUrl(new URL('https://peradeo.com'), dns))).toBeNull()
    expect(await statusOfAsync(checkPublicUrl(new URL('https://v6-public.example.com'), dns))).toBeNull()
  })

  it('blocks a host when any resolved address is private', async () => {
    expect(await statusOfAsync(checkPublicUrl(new URL('https://sneaky.example.com'), dns))).toBe(403)
    expect(await statusOfAsync(checkPublicUrl(new URL('https://rebind.example.com'), dns))).toBe(403)
    expect(await statusOfAsync(checkPublicUrl(new URL('https://v6-private.example.com'), dns))).toBe(403)
  })

  it('reports unknown hosts as 502', async () => {
    expect(await statusOfAsync(checkPublicUrl(new URL('https://nope.example.com'), dns))).toBe(502)
  })

  it('refuses an empty answer', () => {
    expect(statusOf(() => assertPublicAddresses('x.example.com', []))).toBe(502)
  })
})

describe('checkRedirectChain', () => {
  const dns = fakeDns({ 'a.example.com': ['93.184.216.34'], 'b.example.com': ['93.184.216.35'], 'evil.example.com': ['192.168.0.10'] })

  it('passes a chain of public hops', async () => {
    expect(await statusOfAsync(checkRedirectChain(['http://a.example.com/', 'https://b.example.com/home'], dns))).toBeNull()
  })

  it('blocks a public URL that redirects to a private address', async () => {
    expect(await statusOfAsync(checkRedirectChain(['https://a.example.com/', 'http://169.254.169.254/'], dns))).toBe(403)
    expect(await statusOfAsync(checkRedirectChain(['https://a.example.com/', 'https://evil.example.com/'], dns))).toBe(403)
    expect(await statusOfAsync(checkRedirectChain(['https://a.example.com/', 'http://localhost/admin'], dns))).toBe(403)
    expect(await statusOfAsync(checkRedirectChain(['https://a.example.com/', 'http://[fe80::1]/'], dns))).toBe(403)
  })

  it('blocks a redirect to a non-web scheme', async () => {
    expect(await statusOfAsync(checkRedirectChain(['https://a.example.com/', 'file:///etc/passwd'], dns))).toBe(403)
  })
})

describe('cachedResolver', () => {
  it('resolves each host once', async () => {
    let calls = 0
    const r = cachedResolver(async () => {
      calls += 1
      return ['93.184.216.34']
    })
    await Promise.all([r('a.example.com'), r('a.example.com'), r('a.example.com')])
    expect(calls).toBe(1)
  })
})
