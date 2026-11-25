// Saved scans in localStorage. Every read and write is wrapped, because storage can be missing
// (private mode, blocked site data) or full. The app keeps working in memory when it fails.

import type { Engagement, Issue } from '../../types'

export interface SavedScan {
  id: string
  /** ISO timestamp of when the scan finished. */
  createdAt: string
  engagement: Engagement
  issues: Issue[]
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const SCANS_KEY = 'barrier-ledger:scans:v1'
export const ACTIVE_KEY = 'barrier-ledger:active:v1'
export const SAMPLE_ID = 'sample'
export const MAX_SCANS = 5
/** Code snippets are cut to this length when the full scans do not fit in storage. */
export const TRIMMED_HTML = 400

export function getStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function isSavedScan(v: unknown): v is SavedScan {
  const s = v as SavedScan
  return (
    !!s &&
    typeof s.id === 'string' &&
    typeof s.createdAt === 'string' &&
    !!s.engagement &&
    typeof s.engagement.client === 'string' &&
    Array.isArray(s.engagement.steps) &&
    Array.isArray(s.issues)
  )
}

/** Saved scans, newest first. Anything unreadable is ignored. */
export function loadScans(storage: StorageLike | null): SavedScan[] {
  if (!storage) return []
  try {
    const raw = JSON.parse(storage.getItem(SCANS_KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter(isSavedScan).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_SCANS)
  } catch {
    return []
  }
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Copy of a scan with long code snippets shortened, to save space. */
export function trimScan(scan: SavedScan, max = TRIMMED_HTML): SavedScan {
  return {
    ...scan,
    issues: scan.issues.map((i) => ({ ...i, before: cut(i.before, max), after: cut(i.after, max) })),
  }
}

export interface SaveResult {
  /** False when nothing could be written; the scans then live only in memory. */
  ok: boolean
  /** True when code snippets had to be shortened to fit. */
  trimmed: boolean
  /** The scans that were written, newest first. Older ones may have been dropped to fit. */
  kept: SavedScan[]
}

/**
 * Writes up to MAX_SCANS scans, newest first. If storage is full it retries with shortened code
 * snippets, then drops the oldest scans one by one.
 */
export function saveScans(storage: StorageLike | null, scans: SavedScan[]): SaveResult {
  const list = [...scans].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_SCANS)
  if (!storage) return { ok: false, trimmed: false, kept: list }
  const tryWrite = (value: SavedScan[]) => {
    try {
      if (value.length === 0) storage.removeItem(SCANS_KEY)
      else storage.setItem(SCANS_KEY, JSON.stringify(value))
      return true
    } catch {
      return false
    }
  }
  if (tryWrite(list)) return { ok: true, trimmed: false, kept: list }
  const trimmed = list.map((s) => trimScan(s))
  for (let n = trimmed.length; n >= 1; n--) {
    if (tryWrite(trimmed.slice(0, n))) return { ok: true, trimmed: true, kept: list.slice(0, n) }
  }
  return { ok: false, trimmed: false, kept: list }
}

export function loadActiveId(storage: StorageLike | null): string {
  try {
    return storage?.getItem(ACTIVE_KEY) || SAMPLE_ID
  } catch {
    return SAMPLE_ID
  }
}

export function saveActiveId(storage: StorageLike | null, id: string): void {
  try {
    if (id === SAMPLE_ID) storage?.removeItem(ACTIVE_KEY)
    else storage?.setItem(ACTIVE_KEY, id)
  } catch {
    // Not critical: the next visit opens the sample.
  }
}
