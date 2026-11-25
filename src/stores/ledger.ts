import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { AssistiveTech, Engagement, Issue, Method, RetestResult, Status } from '../types'
import { SEED_ISSUES } from '../data/issues'
import { engagement as SAMPLE_ENGAGEMENT } from '../data/engagement'
import { applyRetest, applyStatusChange } from '../lib/workflow'
import { confirmReview, createFinding, dismissReview, updateFinding, type FindingInput } from '../lib/findings'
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
/** Manual findings added to the sample engagement. Scans keep theirs inside the saved scan. */
const SAMPLE_FINDINGS_KEY = 'barrier-ledger:halcyon:findings:v1'

type Saved = Record<string, Pick<Issue, 'status' | 'retests' | 'history'>>
const SEED_BY_ID = new Map(SEED_ISSUES.map((i) => [i.id, i]))

function loadSampleIssues(storage: StorageLike | null): Issue[] {
  let saved: Saved = {}
  let findings: Issue[] = []
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}') as Saved
  } catch {
    saved = {}
  }
  try {
    const raw = JSON.parse(storage?.getItem(SAMPLE_FINDINGS_KEY) ?? '[]') as unknown
    findings = Array.isArray(raw) ? raw.filter((i: Issue) => i && typeof i.id === 'string' && i.manual) : []
  } catch {
    findings = []
  }
  return [...SEED_ISSUES.map((seed) => (saved[seed.id] ? { ...seed, ...saved[seed.id] } : seed)), ...findings]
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
  const changedCount = computed(() => (isSample.value ? issues.value.filter((i) => i !== SEED_BY_ID.get(i.id)).length : 0))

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
    const findings: Issue[] = []
    for (const issue of issues.value) {
      const seed = SEED_BY_ID.get(issue.id)
      if (!seed) findings.push(issue)
      else if (issue !== seed) saved[issue.id] = { status: issue.status, retests: issue.retests, history: issue.history }
    }
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(saved))
      if (findings.length) storage?.setItem(SAMPLE_FINDINGS_KEY, JSON.stringify(findings))
      else storage?.removeItem(SAMPLE_FINDINGS_KEY)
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

  // ── Manual findings and review of automated items ──

  /** Adds a hand-logged finding to the active engagement and returns it. */
  function addFinding(input: FindingInput): Issue {
    const issue = createFinding(input, issues.value, today())
    issues.value = [...issues.value, issue]
    persist()
    return issue
  }

  function editFinding(id: string, input: FindingInput): Issue | undefined {
    const issue = byId.value.get(id)
    if (!issue?.manual) return undefined
    const next = updateFinding(issue, input, today())
    replace(next)
    return next
  }

  /** Only hand-logged findings can be deleted; scanned issues can only change status. */
  function deleteFinding(id: string): boolean {
    const issue = byId.value.get(id)
    if (!issue?.manual) return false
    issues.value = issues.value.filter((i) => i.id !== id)
    persist()
    return true
  }

  function confirmItem(id: string, method: Method, note: string): Issue | undefined {
    const issue = byId.value.get(id)
    if (!issue || issue.status !== 'needs-review') return undefined
    const next = confirmReview(issue, method, note, today())
    replace(next)
    return next
  }

  function dismissItem(id: string, note: string): Issue | undefined {
    const issue = byId.value.get(id)
    if (!issue || issue.status !== 'needs-review' || !note.trim()) return undefined
    const next = dismissReview(issue, note, today())
    replace(next)
    return next
  }

  /** Resets the sample engagement to its seed data, removing findings added by hand. */
  function reset() {
    if (!isSample.value) return
    issues.value = [...SEED_ISSUES]
    try {
      storage?.removeItem(STORAGE_KEY)
      storage?.removeItem(SAMPLE_FINDINGS_KEY)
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
    addFinding,
    editFinding,
    deleteFinding,
    confirmItem,
    dismissItem,
  }
})
