import type { Issue, Journey, Level, Method, Severity, Status } from '../types'
import { CRITERIA_BY_SC, compareSc } from '../data/wcag'
import { AUTOMATED, JOURNEYS, JOURNEY_RANK, METHODS, SEVERITIES, SEVERITY_RANK, STATUSES, STATUS_RANK } from './meta'

export type FoundFilter = Method | 'automated' | 'manual-only'
export type SortKey = 'id' | 'sc' | 'severity' | 'journey' | 'status'
export type SortDir = 'asc' | 'desc'

export interface IssueFilters {
  q: string
  sc: string
  level: Level | ''
  severity: Severity | ''
  journey: Journey | ''
  status: Status | ''
  found: FoundFilter | ''
  sort: SortKey
  dir: SortDir
}

export const DEFAULT_FILTERS: IssueFilters = {
  q: '',
  sc: '',
  level: '',
  severity: '',
  journey: '',
  status: '',
  found: '',
  sort: 'severity',
  dir: 'desc',
}

const SORT_KEYS: SortKey[] = ['id', 'sc', 'severity', 'journey', 'status']

export function isAutomatedFind(issue: Issue): boolean {
  return issue.foundBy.some((m) => AUTOMATED.has(m))
}

export function issueLevel(issue: Issue): Level {
  // An issue counts as Level A if any of its criteria is Level A.
  return issue.sc.some((sc) => CRITERIA_BY_SC[sc]?.level === 'A') ? 'A' : 'AA'
}

function matchesFound(issue: Issue, found: FoundFilter): boolean {
  if (found === 'automated') return isAutomatedFind(issue)
  if (found === 'manual-only') return !isAutomatedFind(issue)
  return issue.foundBy.includes(found)
}

function matchesQuery(issue: Issue, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  const hay = [
    issue.id,
    issue.title,
    issue.page,
    issue.template,
    issue.selector,
    issue.whyItFails,
    ...issue.sc,
    ...issue.sc.map((sc) => CRITERIA_BY_SC[sc]?.name ?? ''),
  ]
    .join(' ')
    .toLowerCase()
  return needle.split(/\s+/).every((word) => hay.includes(word))
}

export function filterIssues(issues: Issue[], f: IssueFilters): Issue[] {
  return issues.filter(
    (i) =>
      (!f.sc || i.sc.includes(f.sc)) &&
      (!f.level || i.sc.some((sc) => CRITERIA_BY_SC[sc]?.level === f.level)) &&
      (!f.severity || i.severity === f.severity) &&
      (!f.journey || i.journey === f.journey) &&
      (!f.status || i.status === f.status) &&
      (!f.found || matchesFound(i, f.found)) &&
      matchesQuery(i, f.q),
  )
}

function compareBy(key: SortKey, a: Issue, b: Issue): number {
  switch (key) {
    case 'id':
      return a.id.localeCompare(b.id)
    case 'sc':
      // Best-practice findings have no criterion and sort after every criterion.
      return compareSc(a.sc[0] ?? '9', b.sc[0] ?? '9')
    case 'severity':
      return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    case 'journey':
      return JOURNEY_RANK[a.journey] - JOURNEY_RANK[b.journey]
    case 'status':
      return STATUS_RANK[a.status] - STATUS_RANK[b.status]
  }
}

/** Stable sort; ties fall back to issue ID ascending so the order never jumps. */
export function sortIssues(issues: Issue[], key: SortKey, dir: SortDir): Issue[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...issues].sort((a, b) => compareBy(key, a, b) * sign || a.id.localeCompare(b.id))
}

export function activeFilterCount(f: IssueFilters): number {
  return (['q', 'sc', 'level', 'severity', 'journey', 'status', 'found'] as const).filter((k) => f[k] !== '').length
}

// ── URL sync ──

export function filtersToQuery(f: IssueFilters): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of Object.keys(DEFAULT_FILTERS) as (keyof IssueFilters)[]) {
    if (f[key] !== DEFAULT_FILTERS[key]) out[key] = String(f[key])
  }
  return out
}

function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | '' {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : ''
}

/** Parses query parameters, dropping anything unknown or invalid. */
export function queryToFilters(query: Record<string, string>): IssueFilters {
  const sort = pick(query.sort, SORT_KEYS)
  const dir = pick(query.dir, ['asc', 'desc'] as const)
  return {
    q: (query.q ?? '').slice(0, 80),
    sc: query.sc && CRITERIA_BY_SC[query.sc] ? query.sc : '',
    level: pick(query.level, ['A', 'AA'] as const),
    severity: pick(query.severity, SEVERITIES),
    journey: pick(query.journey, JOURNEYS),
    status: pick(query.status, STATUSES),
    found: pick<FoundFilter>(query.found, [...METHODS, 'automated', 'manual-only']),
    sort: sort || DEFAULT_FILTERS.sort,
    dir: dir || (sort ? 'asc' : DEFAULT_FILTERS.dir),
  }
}
