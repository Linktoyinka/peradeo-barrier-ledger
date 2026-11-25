import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { AssistiveTech, Issue, RetestResult, Status } from '../types'
import { SEED_ISSUES } from '../data/issues'
import { applyRetest, applyStatusChange } from '../lib/workflow'

const STORAGE_KEY = 'barrier-ledger:halcyon:v1'

type Saved = Record<string, Pick<Issue, 'status' | 'retests' | 'history'>>

function loadIssues(): Issue[] {
  let saved: Saved = {}
  try {
    saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Saved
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

export const useLedger = defineStore('ledger', () => {
  const issues = shallowRef<Issue[]>(loadIssues())
  const announcement = ref('')
  /** Query of the last issues list the user saw, so detail pages can link back to it. */
  const lastIssuesQuery = ref<Record<string, string>>({})
  /** IDs in the order of the last issues list, for previous and next links. */
  const lastIssuesOrder = ref<string[]>([])

  const byId = computed(() => new Map(issues.value.map((i) => [i.id, i])))
  const changedCount = computed(() => issues.value.filter((i, idx) => i !== SEED_ISSUES[idx]).length)

  function persist() {
    const saved: Saved = {}
    issues.value.forEach((issue, idx) => {
      if (issue !== SEED_ISSUES[idx]) saved[issue.id] = { status: issue.status, retests: issue.retests, history: issue.history }
    })
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
    } catch {
      // Storage can be unavailable (private mode); the session still works in memory.
    }
  }

  let announceTimer: number | undefined
  function announce(message: string) {
    // Clear first so repeating the same message is still announced.
    announcement.value = ''
    window.clearTimeout(announceTimer)
    announceTimer = window.setTimeout(() => {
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

  function reset() {
    issues.value = [...SEED_ISSUES]
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  return { issues, byId, changedCount, announcement, lastIssuesQuery, lastIssuesOrder, announce, setStatus, recordRetest, reset }
})
