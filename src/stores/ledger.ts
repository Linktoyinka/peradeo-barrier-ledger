import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { AssistiveTech, Engagement, Issue, RetestResult, Status } from '../types'
import { SEED_ISSUES } from '../data/issues'
import { engagement as SAMPLE_ENGAGEMENT } from '../data/engagement'
import { applyRetest, applyStatusChange } from '../lib/workflow'
import { formatDate } from '../lib/meta'
import {
  getStorage,
  loadActiveId,
  loadScans,
  MAX_SCANS,
  SAMPLE_ID,
  saveActiveId,
  saveScans,
  type SavedScan,
  type StorageLike,
} from '../lib/scan/persist'

const STORAGE_KEY = 'barrier-ledger:halcyon:v1'

type Saved = Record<string, Pick<Issue, 'status' | 'retests' | 'history'>>

function loadSampleIssues(storage: StorageLike | null): Issue[] {
  let saved: Saved = {}
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}') as Saved
  } catch {
    saved = {}
  }
  return SEED_ISSUES.map((seed) => (saved[seed.id] ? { ...seed, ...saved[seed.id] } : seed))
}

function today(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export interface EngagementOption {
  id: string
  label: string
  isSample: boolean
}

export const useLedger = defineStore('ledger', () => {
  const storage = getStorage()

  /** Saved scans, newest first. The sample is not in this list; it is always available. */
  const scans = shallowRef<SavedScan[]>(loadScans(storage))
  const initialId = loadActiveId(storage)
  const activeId = ref<string>(scans.value.some((s) => s.id === initialId) ? initialId : SAMPLE_ID)

  const activeScan = computed(() => scans.value.find((s) => s.id === activeId.value))
  const isSample = computed(() => !activeScan.value)
  const engagement = computed<Engagement>(() => activeScan.value?.engagement ?? SAMPLE_ENGAGEMENT)

  const issues = shallowRef<Issue[]>(activeScan.value ? activeScan.value.issues : loadSampleIssues(storage))
  const announcement = ref('')
  /** Set when a save had to shorten or drop data, or failed; shown on the Overview. */
  const storageNotice = ref('')
  /** Query of the last issues list the user saw, so detail pages can link back to it. */
  const lastIssuesQuery = ref<Record<string, string>>({})
  /** IDs in the order of the last issues list, for previous and next links. */
  const lastIssuesOrder = ref<string[]>([])

  const byId = computed(() => new Map(issues.value.map((i) => [i.id, i])))
  const changedCount = computed(() => (isSample.value ? issues.value.filter((i, idx) => i !== SEED_ISSUES[idx]).length : 0))

  const engagementOptions = computed<EngagementOption[]>(() => [
    { id: SAMPLE_ID, label: `${SAMPLE_ENGAGEMENT.client} (sample)`, isSample: true },
    ...scans.value.map((s) => ({
      id: s.id,
      label: `${s.engagement.client}, scanned ${formatDate(s.createdAt.slice(0, 10))}`,
      isSample: false,
    })),
  ])

  function writeScans(next: SavedScan[]) {
    const list = next.slice(0, MAX_SCANS)
    const result = saveScans(storage, list)
    const dropped = list.length - result.kept.length
    scans.value = result.kept
    if (!storage) return
    if (!result.ok) storageNotice.value = 'This scan could not be saved in the browser, so it will be gone when you close the page.'
    else if (dropped > 0) storageNotice.value = `Browser storage is full, so the ${dropped === 1 ? 'oldest scan was' : `${dropped} oldest scans were`} removed.`
    else if (result.trimmed) storageNotice.value = 'Browser storage is nearly full, so long code snippets were shortened when saving.'
  }

  function persist() {
    if (!isSample.value) {
      const id = activeId.value
      writeScans(scans.value.map((s) => (s.id === id ? { ...s, issues: issues.value } : s)))
      return
    }
    const saved: Saved = {}
    issues.value.forEach((issue, idx) => {
      if (issue !== SEED_ISSUES[idx]) saved[issue.id] = { status: issue.status, retests: issue.retests, history: issue.history }
    })
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(saved))
    } catch {
      // Storage can be unavailable (private mode); the session still works in memory.
    }
  }

  function switchTo(id: string): boolean {
    const scan = scans.value.find((s) => s.id === id)
    if (id !== SAMPLE_ID && !scan) return false
    activeId.value = scan ? id : SAMPLE_ID
    issues.value = scan ? scan.issues : loadSampleIssues(storage)
    lastIssuesQuery.value = {}
    lastIssuesOrder.value = []
    saveActiveId(storage, activeId.value)
    return true
  }

  /** Saves a new scan (dropping the oldest beyond MAX_SCANS) and makes it the active engagement. */
  function addScan(scanEngagement: Engagement, scanIssues: Issue[], now = new Date()): string {
    const id = `scan-${now.getTime().toString(36)}`
    const entry: SavedScan = { id, createdAt: now.toISOString(), engagement: scanEngagement, issues: scanIssues }
    writeScans([entry, ...scans.value])
    // If storage failed outright the scan still lives in memory for this visit.
    if (!scans.value.some((s) => s.id === id)) scans.value = [entry, ...scans.value].slice(0, MAX_SCANS)
    switchTo(id)
    return id
  }

  function deleteScan(id: string) {
    if (id === SAMPLE_ID) return
    const wasActive = activeId.value === id
    writeScans(scans.value.filter((s) => s.id !== id))
    if (wasActive) switchTo(SAMPLE_ID)
  }

  let announceTimer: ReturnType<typeof setTimeout> | undefined
  function announce(message: string) {
    // Clear first so repeating the same message is still announced.
    announcement.value = ''
    clearTimeout(announceTimer)
    announceTimer = setTimeout(() => {
      announcement.value = message
    }, 120)
  }

  function replace(next: Issue) {
    issues.value = issues.value.map((i) => (i.id === next.id ? next : i))
    persist()
  }

  function setStatus(id: string, status: Status, note: string): Issue | undefined {
    const issue = byId.value.get(id)
    if (!issue) return undefined
    const next = applyStatusChange(issue, status, note, today())
    replace(next)
    return next
  }

  function recordRetest(id: string, results: Record<AssistiveTech, RetestResult>): Issue | undefined {
    const issue = byId.value.get(id)
    if (!issue) return undefined
    const next = applyRetest(issue, results, today())
    replace(next)
    return next
  }

  /** Resets the sample engagement to its seed data. */
  function reset() {
    if (!isSample.value) return
    issues.value = [...SEED_ISSUES]
    try {
      storage?.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  return {
    issues,
    byId,
    changedCount,
    announcement,
    storageNotice,
    lastIssuesQuery,
    lastIssuesOrder,
    scans,
    activeId,
    isSample,
    engagement,
    engagementOptions,
    announce,
    setStatus,
    recordRetest,
    reset,
    switchTo,
    addScan,
    deleteScan,
  }
})
