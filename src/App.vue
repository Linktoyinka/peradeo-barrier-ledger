<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, watch } from 'vue'
import { route } from './router'
import { useLedger } from './stores/ledger'
import OverviewView from './views/OverviewView.vue'
import IssuesView from './views/IssuesView.vue'
const IssueDetailView = defineAsyncComponent(() => import('./views/IssueDetailView.vue'))
const ReportView = defineAsyncComponent(() => import('./views/ReportView.vue'))
const StatementView = defineAsyncComponent(() => import('./views/StatementView.vue'))
const AboutBuildView = defineAsyncComponent(() => import('./views/AboutBuildView.vue'))
const ScanView = defineAsyncComponent(() => import('./views/ScanView.vue'))
const FindingFormView = defineAsyncComponent(() => import('./views/FindingFormView.vue'))
import NotFoundView from './views/NotFoundView.vue'

const ledger = useLedger()

const view = computed(() => {
  switch (route.name) {
    case 'overview':
      return OverviewView
    case 'issues':
      return IssuesView
    case 'issue':
      return ledger.byId.get(route.id ?? '') ? IssueDetailView : NotFoundView
    case 'report':
      return ReportView
    case 'statement':
      return StatementView
    case 'scan':
      return ScanView
    case 'finding-new':
      return FindingFormView
    case 'finding-edit':
      return ledger.byId.get(route.id ?? '')?.manual ? FindingFormView : NotFoundView
    case 'about':
      return AboutBuildView
    default:
      return NotFoundView
  }
})

const nav = [
  { name: 'overview', href: '#/', label: 'Overview' },
  { name: 'issues', href: '#/issues', label: 'Issues' },
  { name: 'report', href: '#/report', label: 'Conformance report' },
  { name: 'statement', href: '#/statement', label: 'Statement' },
] as const

function isCurrent(name: string) {
  return route.name === name || (name === 'issues' && (route.name === 'issue' || route.name === 'finding-new' || route.name === 'finding-edit'))
}

function issuesHref() {
  const qs = new URLSearchParams(ledger.lastIssuesQuery).toString()
  return `#/issues${qs ? `?${qs}` : ''}`
}

function onSwitch(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  if (!ledger.switchTo(id)) return
  ledger.announce(`Now showing ${ledger.engagement.client}.`)
  if (window.location.hash === '#/' || window.location.hash === '') focusMain()
  else window.location.hash = '#/'
}

function deleteActiveScan() {
  const name = ledger.engagement.client
  if (!window.confirm(`Delete the scan of ${name}? It is stored only in this browser, so this cannot be undone.`)) return
  ledger.deleteScan(ledger.activeId)
  ledger.announce(`Scan of ${name} deleted. Showing the sample engagement.`)
  if (window.location.hash === '#/' || window.location.hash === '') focusMain()
  else window.location.hash = '#/'
}

function focusMain() {
  const h1 = document.querySelector<HTMLElement>('main h1')
  const target = h1 ?? document.getElementById('main')
  target?.focus()
}

// On every view change: move focus to the new heading so screen reader and keyboard users start at the top.
watch(
  () => `${route.name}/${route.id ?? ''}`,
  async () => {
    await nextTick()
    window.scrollTo(0, 0)
    // Lazy views may need a moment to load; wait for their heading, up to about a second.
    for (let i = 0; i < 30 && !document.querySelector('main h1'); i++) {
      await new Promise((r) => setTimeout(r, 30))
    }
    focusMain()
  },
)
</script>

<template>
  <a href="#main" class="skip-link" @click.prevent="focusMain">Skip to main content</a>

  <header class="border-b border-line bg-white no-print">
    <div class="wrap flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div class="flex min-w-0 items-center gap-3">
        <a href="https://peradeo.com" class="text-[1.4rem] font-bold tracking-tight text-brand no-underline hover:text-brand-700">
          Peradeo<span class="sr-only"> (opens peradeo.com)</span>
        </a>
        <span class="h-6 w-px bg-line-strong" aria-hidden="true"></span>
        <span class="whitespace-nowrap font-semibold text-ink">Barrier Ledger</span>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <a href="#/scan" class="btn btn-secondary" :aria-current="route.name === 'scan' ? 'page' : undefined">Scan a site</a>
        <a href="https://peradeo.com/contact" class="btn btn-primary">Contact<span class="sr-only sm:not-sr-only">&nbsp;Peradeo</span></a>
      </div>
    </div>
    <div class="wrap flex flex-wrap items-center gap-x-2 gap-y-1 pb-2 text-sm">
      <label for="engagement-switch" class="text-muted">Engagement</label>
      <select id="engagement-switch" class="field w-auto min-w-0 max-w-full flex-1 basis-56 py-1.5 sm:max-w-sm sm:flex-none sm:basis-auto" :value="ledger.activeId" @change="onSwitch">
        <option v-for="o in ledger.engagementOptions" :key="o.id" :value="o.id">{{ o.label }}</option>
      </select>
      <button v-if="!ledger.isSample" type="button" class="btn btn-quiet min-h-10 text-sm" @click="deleteActiveScan">Delete scan</button>
    </div>
    <nav aria-label="Engagement" class="wrap">
      <ul class="-mb-px flex flex-wrap gap-x-1">
        <li v-for="item in nav" :key="item.name">
          <a
            :href="item.name === 'issues' ? issuesHref() : item.href"
            :aria-current="isCurrent(item.name) ? 'page' : undefined"
            class="inline-flex min-h-11 items-center border-b-[3px] px-3 text-[0.9375rem] font-medium no-underline"
            :class="isCurrent(item.name) ? 'border-brand text-brand-700' : 'border-transparent text-body hover:border-line-strong hover:text-ink'"
          >
            {{ item.label }}
            <span v-if="item.name === 'issues'" class="ml-1.5 text-muted">{{ ledger.issues.length }}</span>
          </a>
        </li>
      </ul>
    </nav>
  </header>

  <main id="main" tabindex="-1" class="pb-16">
    <component :is="view" :key="`${route.name}/${route.id ?? ''}`" />
  </main>

  <footer class="border-t border-line bg-surface no-print">
    <div class="wrap flex flex-col gap-2 py-6 text-sm text-muted md:flex-row md:items-center md:justify-between">
      <p>Concept by Abdullahi Afolabi. {{ ledger.isSample ? 'Sample data.' : 'Automated scan results.' }} Not affiliated with Peradeo Technologies Inc.</p>
      <p><a href="#/about-this-build">Built to WCAG 2.2 AA</a></p>
    </div>
  </footer>

  <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ ledger.announcement }}</div>
</template>
