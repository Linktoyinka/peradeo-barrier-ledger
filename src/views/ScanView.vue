<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useLedger } from '../stores/ledger'
import { usePageTitle } from '../lib/title'
import { fetchSitemap, scanPage, ScanRequestError } from '../lib/scan/api'
import { candidatePages, MAX_PAGES, validateSiteUrl, type CandidatePage } from '../lib/scan/pages'
import { buildScanEngagement, scanToIssues } from '../lib/scan/convert'
import {
  estimateRemainingMs,
  formatDuration,
  formatDurationLong,
  formatEstimate,
  percentDone,
  runningTotals,
  scanSummary,
} from '../lib/scan/progress'
import type { ScanPageResult } from '../lib/scan/types'
import { SEVERITIES, SEVERITY_LABEL } from '../lib/meta'
import { findingsSentence, plural } from '../lib/text'
import type { GlyphName } from '../components/Glyph.vue'
import Glyph from '../components/Glyph.vue'

usePageTitle(() => 'Scan a site')

const ledger = useLedger()

type Phase = 'form' | 'discovering' | 'choose' | 'scanning' | 'finished'
type RowState = 'queued' | 'scanning' | 'done' | 'failed' | 'cancelled' | 'skipped'
interface Row {
  url: string
  state: RowState
  detail: string
  /** Request start and end, in ms since the epoch. */
  startedAt?: number
  endedAt?: number
  /** Scanned while finding pages, so it took no time in this run. */
  reused?: boolean
}

const phase = ref<Phase>('form')
const urlInput = ref('')
const urlError = ref('')
const formError = ref('')
const discoveryNote = ref('')
const candidates = ref<CandidatePage[]>([])
const chooseError = ref('')
const rows = ref<Row[]>([])
const live = ref('')
const cancelled = ref(false)
const savedCount = ref(0)

/** Results by URL, including the home page when it was scanned during discovery. */
const results = new Map<string, ScanPageResult>()
/** How long each page took on the scanner, including the start page scanned during discovery. */
const durations = reactive(new Map<string, number>())
let controller: AbortController | null = null

const ticked = computed(() => candidates.value.filter((c) => c.checked))
const doneRows = computed(() => rows.value.filter((r) => r.state === 'done'))
const failedRows = computed(() => rows.value.filter((r) => r.state === 'failed' || r.state === 'skipped'))
const current = computed(() => rows.value.findIndex((r) => r.state === 'scanning'))

// ── Live progress ──
// One clock for every timer on screen, ticking once a second while a scan runs. The timers are
// aria-hidden; screen readers get page events through the live region instead.
const now = ref(Date.now())
const scanStartedAt = ref(0)
const scanEndedAt = ref(0)
/** Number of results being mapped, from the moment a response arrives until they are counted. */
const mapping = ref(0)
let ticker: ReturnType<typeof setInterval> | undefined

function startClock() {
  stopClock()
  now.value = Date.now()
  ticker = setInterval(() => (now.value = Date.now()), 1000)
}
function stopClock() {
  if (ticker) clearInterval(ticker)
  ticker = undefined
}
onBeforeUnmount(() => {
  stopClock()
  controller?.abort()
})

const total = computed(() => rows.value.length)
const finishedCount = computed(() => rows.value.filter((r) => r.state === 'done' || r.state === 'failed' || r.state === 'skipped').length)
const percent = computed(() => percentDone(finishedCount.value, total.value))
const elapsedMs = computed(() => (scanEndedAt.value || now.value) - scanStartedAt.value)
const currentRow = computed(() => (current.value >= 0 ? rows.value[current.value] : undefined))
const currentElapsedMs = computed(() => (currentRow.value?.startedAt ? Math.max(0, now.value - currentRow.value.startedAt) : 0))
const remainingMs = computed(() =>
  estimateRemainingMs({
    durations: [...durations.values()],
    queued: rows.value.filter((r) => r.state === 'queued').length,
    currentElapsedMs: currentRow.value ? currentElapsedMs.value : undefined,
  }),
)
const totals = computed(() => runningTotals(doneRows.value.map((r) => results.get(r.url)!).filter(Boolean)))
const currentStage = computed(() => {
  if (mapping.value) return `Mapping ${mapping.value} results to WCAG 2.2`
  return currentElapsedMs.value < 3000 ? 'Waiting for the scanner' : 'Scanner running (usually 5 to 20 seconds)'
})
const summary = computed(() =>
  scanSummary({
    pages: doneRows.value.length,
    elapsedMs: elapsedMs.value,
    barriers: totals.value.barriers,
    improvements: totals.value.improvements,
    review: totals.value.review,
    frames: totals.value.frames,
    failed: failedRows.value.length,
  }),
)
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Keep the current row visible without moving focus: scroll only when it is off screen.
watch(current, async (i) => {
  if (i < 0) return
  await nextTick()
  const el = document.getElementById(`scan-row-${i}`)
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.top < 0 || rect.bottom > window.innerHeight) el.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' })
})

function say(message: string) {
  live.value = ''
  setTimeout(() => (live.value = message), 80)
}

function pathOf(url: string): string {
  try {
    const u = new URL(url)
    return `${u.pathname}${u.search}`
  } catch {
    return url
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

async function focus(id: string) {
  await nextTick()
  document.getElementById(id)?.focus()
}

function isAbort(err: unknown) {
  return err instanceof DOMException && err.name === 'AbortError'
}

function messageOf(err: unknown): string {
  return err instanceof ScanRequestError ? err.message : 'Something went wrong. Try again.'
}

/** "8 barriers, 1 best-practice improvement and 2 items to review", classified as the ledger will file them. */
function issueSummary(r: ScanPageResult): string {
  return findingsSentence(runningTotals([r]), 'short')
}

// ── Step 1: address and page discovery ──
async function findPages() {
  urlError.value = ''
  formError.value = ''
  const checked = validateSiteUrl(urlInput.value)
  if ('error' in checked) {
    urlError.value = checked.error
    focus('site-url')
    return
  }
  const start = checked.url
  urlInput.value = start
  results.clear()
  durations.clear()
  controller = new AbortController()
  phase.value = 'discovering'
  say(`Looking for pages on ${hostOf(start)}.`)

  let discovered: string[] = []
  try {
    discovered = await fetchSitemap(start, controller.signal)
    discoveryNote.value = discovered.length ? `Found ${discovered.length} pages in the sitemap.` : ''
  } catch (err) {
    if (isAbort(err)) return resetToForm()
    if (err instanceof ScanRequestError && (err.status === 403 || err.status === 429 || err.status === 400)) {
      return failDiscovery(err.message)
    }
    discovered = [] // Sitemap trouble is not fatal: fall back to the home page links.
  }

  if (discovered.length === 0) {
    try {
      const t0 = Date.now()
      const home = await scanPage(start, controller.signal)
      results.set(start, home)
      durations.set(start, Date.now() - t0)
      discovered = home.links
      discoveryNote.value = `No sitemap found, so the start page was scanned first and its ${home.links.length} links were used.`
    } catch (err) {
      if (isAbort(err)) return resetToForm()
      return failDiscovery(messageOf(err))
    }
  }

  candidates.value = candidatePages(start, discovered)
  phase.value = 'choose'
  const extra = candidates.value.filter((c) => c.checked).length - 1
  say(`${discoveryNote.value} ${candidates.value.length} pages offered; the start page${extra ? ` and ${extra} more are` : ' is'} ticked.`)
  focus('choose-heading')
}

function failDiscovery(message: string) {
  phase.value = 'form'
  formError.value = message
  say(message)
  focus('form-error')
}

function resetToForm() {
  stopClock()
  phase.value = 'form'
  candidates.value = []
  rows.value = []
  cancelled.value = false
  savedCount.value = 0
  focus('site-url')
}

function startOver() {
  results.clear()
  durations.clear()
  resetToForm()
}

// ── Step 2: scan the ticked pages, one by one ──
async function runScan() {
  chooseError.value = ''
  if (ticked.value.length === 0) {
    chooseError.value = 'Tick at least one page to scan.'
    focus('choose-heading')
    return
  }
  cancelled.value = false
  rows.value = ticked.value.map((c) => ({ url: c.url, state: 'queued', detail: 'Queued' }))
  controller = new AbortController()
  phase.value = 'scanning'
  scanStartedAt.value = Date.now()
  scanEndedAt.value = 0
  startClock()
  focus('progress-heading')
  const count = rows.value.length

  for (let i = 0; i < count; i++) {
    const row = rows.value[i]
    if (cancelled.value) break
    const already = results.get(row.url)
    if (already) {
      row.state = 'done'
      row.reused = true
      const took = durations.get(row.url)
      row.detail = `${issueSummary(already)}${took ? ` · ${formatDuration(took)}` : ''} · scanned while finding pages`
      continue
    }
    row.state = 'scanning'
    row.startedAt = Date.now()
    now.value = row.startedAt
    row.detail = 'Scanning'
    say(`Scanning page ${i + 1} of ${count}: ${pathOf(row.url)}`)
    try {
      const r = await scanPage(row.url, controller.signal)
      row.endedAt = Date.now()
      // Show the mapping step while the results are counted against WCAG 2.2 for the totals.
      mapping.value = r.violations.length + r.incomplete.length
      await nextTick()
      results.set(row.url, r)
      durations.set(row.url, row.endedAt - row.startedAt)
      row.state = 'done'
      row.detail = `${issueSummary(r)} · ${formatDuration(row.endedAt - row.startedAt)}`
      mapping.value = 0
      say(`Page ${i + 1} of ${count} done: ${issueSummary(r)}. ${plural(totals.value.barriers, 'barrier')} so far.`)
    } catch (err) {
      mapping.value = 0
      if (isAbort(err)) break
      row.endedAt = Date.now()
      row.state = 'failed'
      row.detail = messageOf(err)
      say(`Page ${i + 1} of ${count} failed. ${row.detail}`)
      if (err instanceof ScanRequestError && err.stopRun) {
        for (const later of rows.value.slice(i + 1)) {
          later.state = 'skipped'
          later.detail = 'Not scanned: the scanner asked us to slow down.'
        }
        break
      }
    }
  }
  finish()
}

function cancel() {
  cancelled.value = true
  controller?.abort()
  for (const r of rows.value) {
    if (r.state === 'queued' || r.state === 'scanning') {
      r.state = 'cancelled'
      r.detail = 'Cancelled'
    }
  }
  if (phase.value === 'discovering') resetToForm()
}

function finish() {
  scanEndedAt.value = Date.now()
  stopClock()
  phase.value = 'finished'
  const done = doneRows.value.length
  if (cancelled.value) {
    say(`Scan cancelled. ${done} page${done === 1 ? ' was' : 's were'} scanned.`)
    focus('finished-heading')
    return
  }
  if (done === 0) {
    say('No page could be scanned.')
    focus('finished-heading')
    return
  }
  save()
  say(`${summary.value.replace(/ in [^:]+:/, ` in ${formatDurationLong(elapsedMs.value)}:`)} Saved to the ledger.`)
  focus('finished-heading')
}

function save() {
  const pages = doneRows.value.map((r) => results.get(r.url)!).filter(Boolean)
  const issues = scanToIssues(pages)
  const engagement = buildScanEngagement(pages)
  ledger.addScan(engagement, issues)
  savedCount.value = pages.length
}

function saveCancelled() {
  save()
  window.location.hash = '#/'
}

const STATE_GLYPH: Record<RowState, GlyphName> = {
  queued: 'open',
  scanning: 'in-remediation',
  done: 'fixed-retested',
  failed: 'does-not-support',
  cancelled: 'not-applicable',
  skipped: 'not-applicable',
}
const STATE_CLASS: Record<RowState, string> = {
  queued: 'text-st-open',
  scanning: 'text-st-progress',
  done: 'text-st-fixed',
  failed: 'text-sev-blocker',
  cancelled: 'text-st-wont',
  skipped: 'text-st-wont',
}
const STATE_LABEL: Record<RowState, string> = {
  queued: 'Queued',
  scanning: 'Scanning',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
  skipped: 'Skipped',
}
const SEV_CLASS = { blocker: 'text-sev-blocker', serious: 'text-sev-serious', moderate: 'text-sev-moderate', minor: 'text-sev-minor' } as const
</script>

<template>
  <div class="wrap pt-8 md:pt-10">
    <div class="max-w-3xl">
      <h1 tabindex="-1" class="text-3xl font-bold tracking-tight text-brand">Scan a site</h1>
      <p class="mt-2 text-lg text-body">
        Run axe-core on up to {{ MAX_PAGES }} pages of a public website. Each finding becomes an issue in the ledger, mapped to WCAG 2.2, with a suggested fix where one
        can be written from the code alone.
      </p>
      <p class="mt-2 text-sm text-muted">Scans public pages only. Results stay in this browser.</p>
    </div>

    <!-- Step 1: address -->
    <form v-if="phase === 'form' || phase === 'discovering'" class="mt-8 max-w-xl" novalidate @submit.prevent="findPages">
      <p v-if="formError" id="form-error" tabindex="-1" class="mb-4 rounded-md border border-sev-blocker bg-del-bg p-3 text-[0.9375rem] text-del-ink">
        {{ formError }}
      </p>
      <label for="site-url" class="label">Website address</label>
      <p id="site-url-hint" class="mb-2 text-sm text-muted">For example peradeo.com or https://www.example.ca/shop/</p>
      <div class="flex flex-col gap-2 sm:flex-row">
        <input
          id="site-url"
          v-model="urlInput"
          type="text"
          inputmode="url"
          autocomplete="url"
          spellcheck="false"
          autocapitalize="off"
          class="field sm:flex-1"
          :aria-invalid="urlError ? 'true' : undefined"
          :aria-describedby="urlError ? 'site-url-hint site-url-error' : 'site-url-hint'"
          :disabled="phase === 'discovering'"
        />
        <button type="submit" class="btn btn-primary" :disabled="phase === 'discovering'">Find pages</button>
      </div>
      <p v-if="urlError" id="site-url-error" class="mt-2 flex items-start gap-1.5 text-[0.9375rem] font-medium text-sev-blocker">
        <Glyph name="does-not-support" :size="16" class="mt-0.5" /> {{ urlError }}
      </p>

      <div v-if="phase === 'discovering'" class="mt-4 flex flex-wrap items-center gap-3 text-[0.9375rem] text-body">
        <p>Looking for pages on {{ hostOf(urlInput) }}. If the site has no sitemap the start page is scanned first, which can take up to a minute.</p>
        <button type="button" class="btn btn-secondary" @click="cancel">Cancel</button>
      </div>
    </form>

    <!-- Step 2: choose pages -->
    <form v-else-if="phase === 'choose'" class="mt-8 max-w-3xl" novalidate @submit.prevent="runScan">
      <h2 id="choose-heading" tabindex="-1" class="text-xl font-semibold">Pages to scan</h2>
      <p class="mt-1 text-[0.9375rem] text-body">
        {{ discoveryNote }} The start page and one page for each journey found are ticked. Tick up to {{ MAX_PAGES }}; each page takes about 10 to 20 seconds.
      </p>
      <p v-if="chooseError" id="choose-error" class="mt-3 text-[0.9375rem] font-medium text-sev-blocker">{{ chooseError }}</p>
      <fieldset class="mt-4" :aria-describedby="chooseError ? 'choose-error' : undefined">
        <legend class="sr-only">Pages to scan on {{ hostOf(urlInput) }}</legend>
        <ul class="divide-y divide-line border-y border-line">
          <li v-for="(c, i) in candidates" :key="c.url" class="flex items-start gap-3 py-2.5">
            <input :id="`page-${i}`" v-model="c.checked" type="checkbox" class="mt-0.5 size-5 shrink-0 accent-brand" />
            <label :for="`page-${i}`" class="min-w-0 flex-1 cursor-pointer">
              <span class="block break-all font-medium text-ink">{{ pathOf(c.url) }}</span>
              <span v-if="c.reason" class="block text-sm text-muted">{{ i === 0 && pathOf(c.url) !== '/' ? 'Address you entered' : c.reason }}</span>
            </label>
          </li>
        </ul>
      </fieldset>
      <div class="mt-5 flex flex-wrap items-center gap-3">
        <button type="submit" class="btn btn-primary">Scan {{ ticked.length }} page{{ ticked.length === 1 ? '' : 's' }}</button>
        <button type="button" class="btn btn-secondary" @click="startOver">Change address</button>
      </div>
    </form>

    <!-- Step 3: live progress, then the result -->
    <section v-else class="mt-8 max-w-3xl" aria-labelledby="progress-heading">
      <h2 id="progress-heading" tabindex="-1" class="text-xl font-semibold">
        {{ phase === 'scanning' ? `Scanning ${hostOf(urlInput)}` : `Scan of ${hostOf(urlInput)}` }}
      </h2>

      <!-- Overall progress -->
      <div class="topline mt-4 p-4 md:p-5">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p class="text-lg font-semibold text-ink">
            <template v-if="phase === 'scanning' && currentRow">Scanning page {{ current + 1 }} of {{ total }}</template>
            <template v-else-if="phase === 'scanning'">Starting</template>
            <template v-else-if="cancelled">Cancelled</template>
            <template v-else>Finished</template>
          </p>
          <p class="text-[0.9375rem] text-body tabular-nums">
            <strong class="text-ink">{{ finishedCount }} of {{ total }}</strong> pages done · {{ percent }}%
          </p>
        </div>
        <progress
          class="scan-progress mt-3"
          aria-label="Overall scan progress"
          :max="total"
          :value="finishedCount"
          :aria-valuetext="`${finishedCount} of ${total} pages done, ${percent}%`"
        >
          {{ percent }}%
        </progress>
        <dl class="mt-3 flex flex-wrap gap-x-8 gap-y-1 text-[0.9375rem]" aria-hidden="true">
          <div class="flex gap-1.5">
            <dt class="text-muted">Elapsed</dt>
            <dd class="font-semibold tabular-nums text-ink">{{ formatDuration(elapsedMs) }}</dd>
          </div>
          <div v-if="phase === 'scanning'" class="flex gap-1.5">
            <dt class="text-muted">Estimate</dt>
            <dd class="font-semibold tabular-nums text-ink">{{ formatEstimate(remainingMs) }}</dd>
          </div>
        </dl>

        <!-- The page in flight: the focal point while scanning -->
        <div v-if="phase === 'scanning' && currentRow" class="mt-4 rounded-lg border border-brand-200 bg-brand-50 p-3 md:p-4">
          <p class="text-sm font-medium text-brand-800">Now scanning</p>
          <p class="mt-0.5 break-all text-lg font-semibold text-ink">{{ pathOf(currentRow.url) }}</p>
          <p class="mt-1.5 flex items-center gap-2 text-[0.9375rem] text-body">
            <svg class="size-4 shrink-0 text-brand motion-safe:animate-spin" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity="0.25" stroke-width="2.2" />
              <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
            </svg>
            <span>{{ currentStage }}</span>
            <span class="ml-auto whitespace-nowrap font-semibold tabular-nums text-ink" aria-hidden="true">{{ formatDuration(currentElapsedMs) }}</span>
          </p>
        </div>
      </div>

      <!-- Running totals -->
      <section aria-labelledby="totals-heading" class="mt-6">
        <h3 id="totals-heading" class="text-base font-semibold">{{ phase === 'scanning' ? 'Found so far' : 'Found' }}</h3>
        <dl class="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-3 sm:grid-cols-5">
          <div>
            <dt class="text-sm text-muted">Barriers</dt>
            <dd class="text-2xl font-bold tabular-nums text-ink">{{ totals.barriers }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">Best practice</dt>
            <dd class="text-2xl font-bold tabular-nums text-ink">{{ totals.improvements }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">To review</dt>
            <dd class="text-2xl font-bold tabular-nums text-ink">{{ totals.review }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">Pages done</dt>
            <dd class="text-2xl font-bold tabular-nums text-ink">{{ doneRows.length }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">Pages failed</dt>
            <dd class="text-2xl font-bold tabular-nums" :class="failedRows.length ? 'text-sev-blocker' : 'text-ink'">{{ failedRows.length }}</dd>
          </div>
        </dl>
        <p class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span class="text-muted">Barriers by severity:</span>
          <span v-for="s in SEVERITIES" :key="s" class="inline-flex items-center gap-1.5">
            <span :class="SEV_CLASS[s]"><Glyph :name="s" :size="13" /></span>
            <span class="text-body">{{ SEVERITY_LABEL[s] }}</span>
            <span class="font-semibold tabular-nums text-ink">{{ totals.bySeverity[s] }}</span>
          </span>
        </p>
      </section>

      <!-- Per page -->
      <h3 class="mt-6 text-base font-semibold">Pages</h3>
      <ol class="mt-2 divide-y divide-line border-y border-line">
        <li
          v-for="(r, i) in rows"
          :id="`scan-row-${i}`"
          :key="r.url"
          class="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-3 px-2 py-3"
          :class="r.state === 'scanning' ? 'bg-brand-50' : ''"
          :aria-current="r.state === 'scanning' ? 'step' : undefined"
        >
          <span class="pt-0.5" :class="STATE_CLASS[r.state]">
            <svg v-if="r.state === 'scanning'" class="size-4 text-brand motion-safe:animate-spin" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity="0.25" stroke-width="2.2" />
              <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
            </svg>
            <Glyph v-else :name="STATE_GLYPH[r.state]" :size="16" />
          </span>
          <div class="min-w-0">
            <p class="break-all font-medium text-ink">{{ pathOf(r.url) }}</p>
            <p class="mt-0.5 text-sm" :class="r.state === 'failed' ? 'text-sev-blocker' : 'text-muted'">
              <span class="font-medium" :class="r.state === 'failed' ? '' : 'text-body'">{{ STATE_LABEL[r.state] }}</span
              ><template v-if="r.state !== 'queued' && r.state !== 'scanning' && r.detail !== STATE_LABEL[r.state]">: {{ r.detail }}</template>
            </p>
          </div>
          <span v-if="r.state === 'scanning'" class="whitespace-nowrap pt-0.5 text-sm font-semibold tabular-nums text-ink" aria-hidden="true">{{ formatDuration(currentElapsedMs) }}</span>
        </li>
      </ol>
      <div v-if="phase === 'scanning'" class="mt-4">
        <button type="button" class="btn btn-secondary" @click="cancel">Cancel scan</button>
      </div>

      <div v-if="phase === 'finished'" class="mt-6">
        <h3 id="finished-heading" tabindex="-1" class="text-lg font-semibold">
          <template v-if="savedCount">Saved {{ savedCount }} page{{ savedCount === 1 ? '' : 's' }} to the ledger</template>
          <template v-else-if="cancelled">Scan cancelled</template>
          <template v-else>No page could be scanned</template>
        </h3>
        <p v-if="savedCount" class="mt-1 text-[0.9375rem] text-body">{{ summary }}</p>
        <p v-if="savedCount && failedRows.length" class="mt-1 text-[0.9375rem] text-body">The reasons the other pages failed are listed above.</p>
        <p v-else-if="cancelled && doneRows.length" class="mt-1 text-[0.9375rem] text-body">
          {{ doneRows.length }} page{{ doneRows.length === 1 ? ' was' : 's were' }} scanned before you cancelled. You can add {{ doneRows.length === 1 ? 'it' : 'them' }} to the
          ledger or start again.
        </p>
        <div class="mt-4 flex flex-wrap gap-3">
          <a v-if="savedCount" href="#/" class="btn btn-primary">View results</a>
          <button v-else-if="cancelled && doneRows.length" type="button" class="btn btn-primary" @click="saveCancelled">
            Add {{ doneRows.length }} page{{ doneRows.length === 1 ? '' : 's' }} to the ledger
          </button>
          <button type="button" class="btn btn-secondary" @click="startOver">Scan another site</button>
        </div>
      </div>
    </section>

    <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ live }}</p>
  </div>
</template>
