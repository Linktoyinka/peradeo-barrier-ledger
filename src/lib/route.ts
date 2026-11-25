export type RouteName =
  | 'overview'
  | 'issues'
  | 'issue'
  | 'finding-new'
  | 'finding-edit'
  | 'report'
  | 'statement'
  | 'scan'
  | 'about'
  | 'not-found'

export interface Route {
  name: RouteName
  id?: string
  query: Record<string, string>
}

/** Parses "#/issues/HL-014?x=y" style hashes. */
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '')
  const [path, qs = ''] = raw.split('?')
  const query: Record<string, string> = {}
  new URLSearchParams(qs).forEach((v, k) => {
    query[k] = v
  })
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0 || parts[0] === 'overview') return { name: 'overview', query }
  if (parts[0] === 'issues' && parts[1] === 'new') return { name: 'finding-new', query }
  if (parts[0] === 'issues' && parts[1] && parts[2] === 'edit') return { name: 'finding-edit', id: decodeURIComponent(parts[1]).toUpperCase(), query }
  if (parts[0] === 'issues' && parts[1]) return { name: 'issue', id: decodeURIComponent(parts[1]).toUpperCase(), query }
  if (parts[0] === 'issues') return { name: 'issues', query }
  if (parts[0] === 'report') return { name: 'report', query }
  if (parts[0] === 'statement') return { name: 'statement', query }
  if (parts[0] === 'scan') return { name: 'scan', query }
  if (parts[0] === 'about-this-build') return { name: 'about', query }
  return { name: 'not-found', query }
}

export function buildHash(path: string, query: Record<string, string> = {}): string {
  const qs = new URLSearchParams(query).toString()
  return `#/${path}${qs ? `?${qs}` : ''}`
}
