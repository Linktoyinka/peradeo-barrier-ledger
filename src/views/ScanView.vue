<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLedger } from '../stores/ledger'
import { usePageTitle } from '../lib/title'
import { fetchSitemap, scanPage, ScanRequestError } from '../lib/scan/api'
import { candidatePages, MAX_PAGES, validateSiteUrl, type CandidatePage } from '../lib/scan/pages'
import { buildScanEngagement, scanToIssues } from '../lib/scan/convert'
import type { ScanPageResult } from '../lib/scan/types'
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
let controller: AbortController | null = null

const ticked = computed(() => candidates.value.filter((c) => c.checked))
const doneRows = computed(() => rows.value.filter((r) => r.state === 'done'))
const failedRows = computed(() => rows.value.filter((r) => r.state === 'failed' || r.state === 'skipped'))
const current = computed(() => rows.value.findIndex((r) => r.state === 'scanning'))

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

function issueSummary(r: ScanPageResult): string {
  const v = r.violations.length
  const i = r.incomplete.length
  return `${v} issue${v === 1 ? '' : 's'}, ${i} to review`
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
      const home = await scanPage(start, controller.signal)
      results.set(start, home)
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
  phase.value = 'form'
  candidates.value = []
  rows.value = []
  cancelled.value = false
  savedCount.value = 0
  focus('site-url')
}

function startOver() {
  results.clear()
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
  focus('progress-heading')
  const total = rows.value.length

  for (let i = 0; i < total; i++) {
    const row = rows.value[i]
    if (cancelled.value) break
    const already = results.get(row.url)
    if (already) {
      row.state = 'done'
      row.detail = `Done: ${issueSummary(already)} (scanned while finding pages)`
      continue
    }
    row.state = 'scanning'
    row.detail = 'Scanning…'
    say(`Scanning page ${i + 1} of ${total}: ${pathOf(row.url)}`)
    try {
      const r = await scanPage(row.url, controller.signal)
      results.set(row.url, r)
      row.state = 'done'
      row.detail = `Done: ${issueSummary(r)}`
      say(`Page ${i + 1} of ${total} done: ${issueSummary(r)}.`)
    } catch (err) {
      if (isAbort(err)) break
      row.state = 'failed'
      row.detail = messageOf(err)
      say(`Page ${i + 1} of ${total} failed. ${row.detail}`)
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
  if (failedRows.value.length === 0) {
    window.location.hash = '#/'
    return
  }
  say(`Scan saved with ${done} page${done === 1 ? '' : 's'}. ${failedRows.value.length} could not be scanned.`)
  focus('finished-heading')
}

function save() {
  const pages = doneRows.value.map((r) => results.get(r.url)!).filter(Boolean)
  const issues = scanToIssues(pages)
  const engagement = buildScanEngagement(pages)
  ledger.addScan(engagement, issues)
  savedCount.value = pages.length
  ledger.announce(`Scan of ${engagement.client} saved with ${issues.length} issues. It is now the active engagement.`)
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
          :class="urlError ? 'border-sev-blocker' : ''"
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

    <!-- Step 3: progress and result -->
    <section v-else class="mt-8 max-w-3xl" aria-labelledby="progress-heading">
      <h2 id="progress-heading" tabindex="-1" class="text-xl font-semibold">
        {{ phase === 'scanning' ? `Scanning ${hostOf(urlInput)}` : `Scan of ${hostOf(urlInput)}` }}
      </h2>
      <p v-if="phase === 'scanning'" class="mt-1 text-[0.9375rem] text-body">
        Page {{ current + 1 }} of {{ rows.length }}. You can leave this tab open and come back; results are saved when the last page is done.
      </p>
      <ol class="mt-4 divide-y divide-line border-y border-line">
        <li v-for="r in rows" :key="r.url" class="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 py-3">
          <span class="pt-0.5" :class="STATE_CLASS[r.state]"><Glyph :name="STATE_GLYPH[r.state]" :size="16" /></span>
          <div>
            <p class="break-all font-medium text-ink">{{ pathOf(r.url) }}</p>
            <p class="mt-0.5 text-sm" :class="r.state === 'failed' ? 'text-sev-blocker' : 'text-muted'">{{ r.detail }}</p>
          </div>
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
        <p v-if="savedCount && failedRows.length" class="mt-1 text-[0.9375rem] text-body">
          {{ failedRows.length }} page{{ failedRows.length === 1 ? '' : 's' }} could not be scanned; the reasons are listed above.
        </p>
        <p v-else-if="cancelled && doneRows.length" class="mt-1 text-[0.9375rem] text-body">
          {{ doneRows.length }} page{{ doneRows.length === 1 ? ' was' : 's were' }} scanned before you cancelled. You can add {{ doneRows.length === 1 ? 'it' : 'them' }} to the
          ledger or start again.
        </p>
        <div class="mt-4 flex flex-wrap gap-3">
          <a v-if="savedCount" href="#/" class="btn btn-primary">Open the Overview</a>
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
