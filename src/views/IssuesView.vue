<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { route, replaceQuery } from '../router'
import { useLedger } from '../stores/ledger'
import { CRITERIA_BY_SC, compareSc } from '../data/wcag'
import {
  DEFAULT_FILTERS,
  activeFilterCount,
  filterIssues,
  filtersToQuery,
  queryToFilters,
  sortIssues,
  type IssueFilters,
  type SortKey,
} from '../lib/filters'
import { JOURNEY_LABEL, METHODS, METHOD_LABEL, REVIEW_STATUSES, SAMPLE_METHODS, SEVERITIES, SEVERITY_LABEL, STATUSES, STATUS_LABEL, journeysIn } from '../lib/meta'
import { countCaption } from '../lib/findings'
import StepActions from '../components/StepActions.vue'
import { usePageTitle } from '../lib/title'
import Glyph from '../components/Glyph.vue'
import StatusText from '../components/StatusText.vue'

usePageTitle(() => 'Issues')

const ledger = useLedger()
const filters = computed<IssueFilters>(() => queryToFilters(route.query))

const results = computed(() => sortIssues(filterIssues(ledger.issues, filters.value), filters.value.sort, filters.value.dir))
const active = computed(() => activeFilterCount(filters.value))

// Scan-only values (Other pages, needs review) appear only when some issue uses them.
const journeyOptions = computed(() => journeysIn(ledger.issues))
const statusOptions = computed(() => STATUSES.filter((s) => !REVIEW_STATUSES.has(s) || ledger.issues.some((i) => i.status === s)))
const methodOptions = computed(() => METHODS.filter((m) => SAMPLE_METHODS.has(m) || ledger.issues.some((i) => i.foundBy.includes(m))))

const scOptions = computed(() =>
  [...new Set(ledger.issues.flatMap((i) => i.sc))].sort(compareSc).map((sc) => ({ sc, name: CRITERIA_BY_SC[sc].name })),
)

const SORT_LABEL: Record<SortKey, string> = {
  id: 'issue ID',
  sc: 'success criterion',
  severity: 'severity',
  journey: 'journey',
  status: 'status',
}
const DIR_WORDS: Record<SortKey, [string, string]> = {
  id: ['ascending', 'descending'],
  sc: ['ascending', 'descending'],
  severity: ['lowest first', 'highest first'],
  journey: ['browse to checkout', 'checkout to browse'],
  status: ['open first', "won't fix first"],
}
const sortDescription = computed(() => {
  const f = filters.value
  return `sorted by ${SORT_LABEL[f.sort]}, ${DIR_WORDS[f.sort][f.dir === 'asc' ? 0 : 1]}`
})

function update(patch: Partial<IssueFilters>) {
  const next = { ...filters.value, ...patch }
  replaceQuery('issues', filtersToQuery(next))
}

// Search: keep typing smooth, then sync to the URL.
const q = ref(filters.value.q)
let qTimer: number | undefined
function onSearch(value: string) {
  q.value = value
  window.clearTimeout(qTimer)
  qTimer = window.setTimeout(() => update({ q: value }), 250)
}
watch(
  () => filters.value.q,
  (v) => {
    if (v !== q.value) q.value = v
  },
)

function sortBy(key: SortKey) {
  const f = filters.value
  const dir = f.sort === key ? (f.dir === 'asc' ? 'desc' : 'asc') : key === 'severity' ? 'desc' : 'asc'
  update({ sort: key, dir })
  ledger.announce(`Table ${sortDescription.value}.`)
}

function ariaSort(key: SortKey): 'ascending' | 'descending' | undefined {
  return filters.value.sort === key ? (filters.value.dir === 'asc' ? 'ascending' : 'descending') : undefined
}

function clearAll() {
  q.value = ''
  replaceQuery('issues', filtersToQuery({ ...DEFAULT_FILTERS, sort: filters.value.sort, dir: filters.value.dir }))
  document.getElementById('issue-search')?.focus()
}

// Announce result counts after the filters settle, and remember the list for detail pages.
let countTimer: number | undefined
watch(
  () => filtersToQuery({ ...filters.value, sort: 'severity', dir: 'desc' }),
  () => {
    window.clearTimeout(countTimer)
    countTimer = window.setTimeout(() => {
      const n = results.value.length
      ledger.announce(n === 0 ? 'No barriers match these filters.' : `${n} of ${ledger.issues.length} barriers shown.`)
    }, 450)
  },
  { deep: true },
)
watch(
  results,
  (list) => {
    ledger.lastIssuesQuery = { ...route.query }
    ledger.lastIssuesOrder = list.map((i) => i.id)
  },
  { immediate: true },
)

// The table scrolls sideways inside its own region on narrow screens; make it focusable only then.
const scroller = ref<HTMLElement | null>(null)
const scrollable = ref(false)
let ro: ResizeObserver | undefined
onMounted(() => {
  const el = scroller.value
  if (!el) return
  const check = () => (scrollable.value = el.scrollWidth > el.clientWidth + 1)
  ro = new ResizeObserver(check)
  ro.observe(el)
  check()
})
onBeforeUnmount(() => ro?.disconnect())

// On small screens severity, journey, status and method move into the barrier cell, so the table fits without scrolling.
const WIDE = 'hidden md:table-cell'
const columns: { key: SortKey | null; label: string; cls?: string }[] = [
  { key: 'id', label: 'Barrier', cls: 'md:w-[34%]' },
  { key: 'sc', label: 'Success criterion' },
  { key: 'severity', label: 'Severity', cls: WIDE },
  { key: 'journey', label: 'Journey', cls: WIDE },
  { key: 'status', label: 'Status', cls: WIDE },
  { key: null, label: 'Found by', cls: WIDE },
]
const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: 'severity:desc', label: 'Severity, highest first' },
  { value: 'severity:asc', label: 'Severity, lowest first' },
  { value: 'sc:asc', label: 'Success criterion' },
  { value: 'journey:asc', label: 'Journey, browse to checkout' },
  { value: 'journey:desc', label: 'Journey, checkout to browse' },
  { value: 'status:asc', label: 'Status, open first' },
  { value: 'id:asc', label: 'Issue ID' },
]
function onSortSelect(value: string) {
  const [sort, dir] = value.split(':') as [SortKey, 'asc' | 'desc']
  update({ sort, dir })
}
</script>

<template>
  <div class="wrap pt-8 md:pt-10">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 tabindex="-1" class="text-3xl font-bold tracking-tight text-brand">Issues</h1>
        <p class="mt-1 text-body">Every barrier from the audit, mapped to a WCAG 2.2 success criterion.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <a href="#/issues/new" class="btn btn-primary">Add a finding</a>
        <a href="#/report" class="btn btn-secondary">View conformance report</a>
      </div>
    </div>

    <section v-if="ledger.steps.current === 1" aria-labelledby="audit-step-heading" class="topline mt-6 p-4 md:p-5">
      <h2 id="audit-step-heading" class="text-lg font-semibold">Step 1: accessibility assessment and audit</h2>
      <p class="mt-1 text-[0.9375rem] text-body">When every item is reviewed and the manual checks are done, mark the audit complete to start planning.</p>
      <StepActions id-prefix="issues-step" />
    </section>

    <form class="mt-6 rounded-xl bg-surface p-4 md:p-5" aria-labelledby="filters-heading" @submit.prevent>
      <h2 id="filters-heading" class="sr-only">Filter issues</h2>
      <div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
        <div class="col-span-2 lg:col-span-4 xl:col-span-1">
          <label for="issue-search" class="label">Search</label>
          <input
            id="issue-search"
            type="search"
            class="field"
            :value="q"
            autocomplete="off"
            aria-describedby="search-hint"
            @input="onSearch(($event.target as HTMLInputElement).value)"
          />
          <p id="search-hint" class="mt-1 text-sm text-muted">ID, title, criterion, page or selector</p>
        </div>
        <div>
          <label for="f-sc" class="label">Success criterion</label>
          <select id="f-sc" class="field" :value="filters.sc" @change="update({ sc: ($event.target as HTMLSelectElement).value })">
            <option value="">All criteria</option>
            <option v-for="o in scOptions" :key="o.sc" :value="o.sc">{{ o.sc }} {{ o.name }}</option>
          </select>
        </div>
        <div>
          <label for="f-level" class="label">Level</label>
          <select id="f-level" class="field" :value="filters.level" @change="update({ level: ($event.target as HTMLSelectElement).value as IssueFilters['level'] })">
            <option value="">A and AA</option>
            <option value="A">Level A</option>
            <option value="AA">Level AA</option>
          </select>
        </div>
        <div>
          <label for="f-sev" class="label">Severity</label>
          <select id="f-sev" class="field" :value="filters.severity" @change="update({ severity: ($event.target as HTMLSelectElement).value as IssueFilters['severity'] })">
            <option value="">All severities</option>
            <option v-for="s in SEVERITIES" :key="s" :value="s">{{ SEVERITY_LABEL[s] }}</option>
          </select>
        </div>
        <div>
          <label for="f-journey" class="label">Journey</label>
          <select id="f-journey" class="field" :value="filters.journey" @change="update({ journey: ($event.target as HTMLSelectElement).value as IssueFilters['journey'] })">
            <option value="">All journeys</option>
            <option v-for="j in journeyOptions" :key="j" :value="j">{{ JOURNEY_LABEL[j] }}</option>
          </select>
        </div>
        <div>
          <label for="f-status" class="label">Status</label>
          <select id="f-status" class="field" :value="filters.status" @change="update({ status: ($event.target as HTMLSelectElement).value as IssueFilters['status'] })">
            <option value="">All statuses</option>
            <option v-for="s in statusOptions" :key="s" :value="s">{{ STATUS_LABEL[s] }}</option>
          </select>
        </div>
        <div>
          <label for="f-found" class="label">Found by</label>
          <select id="f-found" class="field" :value="filters.found" @change="update({ found: ($event.target as HTMLSelectElement).value as IssueFilters['found'] })">
            <option value="">Any method</option>
            <option value="manual-only">Manual testing only</option>
            <option value="automated">Any automated tool</option>
            <optgroup label="Method">
              <option v-for="m in methodOptions" :key="m" :value="m">{{ METHOD_LABEL[m] }}</option>
            </optgroup>
          </select>
        </div>
        <div class="col-span-2 md:hidden">
          <label for="f-sort" class="label">Sort by</label>
          <select id="f-sort" class="field" :value="`${filters.sort}:${filters.dir}`" @change="onSortSelect(($event.target as HTMLSelectElement).value)">
            <option v-for="o in SORT_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            <option v-if="!SORT_OPTIONS.some((o) => o.value === `${filters.sort}:${filters.dir}`)" :value="`${filters.sort}:${filters.dir}`">Current table sort</option>
          </select>
        </div>
        <div class="flex items-end">
          <button v-if="active > 0" type="button" class="btn btn-secondary w-full sm:w-auto" @click="clearAll">
            Clear {{ active }} filter{{ active === 1 ? '' : 's' }}
          </button>
        </div>
      </div>
    </form>

    <div
      ref="scroller"
      class="mt-6 overflow-x-auto"
      role="region"
      aria-labelledby="issues-caption"
      :tabindex="scrollable ? 0 : undefined"
    >
      <table class="w-full md:min-w-[820px] border-collapse text-left text-[0.9375rem]">
        <caption id="issues-caption" class="pb-3 text-left text-body">
          <span class="font-semibold text-ink">{{ countCaption(results, ledger.issues) }}</span>,
          {{ sortDescription }}
        </caption>
        <thead>
          <tr class="border-b-2 border-body">
            <th
              v-for="col in columns"
              :key="col.label"
              scope="col"
              :aria-sort="col.key ? ariaSort(col.key) : undefined"
              class="whitespace-nowrap py-2 pr-4 align-bottom text-sm font-semibold text-ink"
              :class="col.cls"
            >
              <button
                v-if="col.key"
                type="button"
                class="-ml-2 inline-flex min-h-10 items-center gap-1 rounded px-2 font-semibold hover:bg-brand-50"
                @click="sortBy(col.key)"
              >
                {{ col.label }}
                <Glyph
                  :name="filters.sort === col.key ? (filters.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'sort'"
                  :size="14"
                  :class="filters.sort === col.key ? 'text-brand-700' : 'text-muted'"
                />
              </button>
              <span v-else class="inline-flex min-h-10 items-center">{{ col.label }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="issue in results" :key="issue.id" class="border-b border-line align-top hover:bg-surface">
            <td class="py-3 pr-4">
              <a :href="`#/issues/${issue.id}`" class="font-medium">{{ issue.title }}</a>
              <p class="mt-0.5 break-words text-sm text-muted">
                {{ issue.id }} · {{ issue.page }}<template v-if="issue.manual"> · Manual</template
                ><template v-else-if="issue.status !== 'needs-review' && issue.scan?.bestPractice"> · Best-practice improvement</template>
              </p>
              <p v-if="issue.status === 'needs-review' && issue.scan?.reasons?.length" class="mt-0.5 break-words text-sm text-body">
                Why axe couldn't decide: {{ issue.scan.reasons[0].reason }}<template v-if="issue.scan.reasons.length > 1">
                  (and {{ issue.scan.reasons.length - 1 }} more)</template
                >
              </p>
              <p class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm md:hidden">
                <StatusText :severity="issue.severity" />
                <StatusText :status="issue.status" />
                <span class="text-muted">{{ JOURNEY_LABEL[issue.journey] }}</span>
              </p>
            </td>
            <td class="py-3 md:pr-4">
              <p v-for="sc in issue.sc" :key="sc" class="text-ink">
                <span class="tabular-nums">{{ sc }}</span> {{ CRITERIA_BY_SC[sc].name }}
              </p>
              <template v-if="issue.sc.length">
                <p class="text-sm text-muted">Level {{ [...new Set(issue.sc.map((sc) => CRITERIA_BY_SC[sc].level))].join(', ') }}</p>
              </template>
              <template v-else>
                <p class="text-ink">Best practice</p>
                <p class="text-sm text-muted">No WCAG criterion<template v-if="issue.scan?.relatedSc">; related to {{ issue.scan.relatedSc }}</template></p>
              </template>
            </td>
            <td class="hidden py-3 pr-4 md:table-cell"><StatusText :severity="issue.severity" /></td>
            <td class="hidden whitespace-nowrap py-3 pr-4 md:table-cell">{{ JOURNEY_LABEL[issue.journey] }}</td>
            <td class="hidden py-3 pr-4 md:table-cell"><StatusText :status="issue.status" /></td>
            <td class="hidden py-3 text-sm md:table-cell">{{ issue.foundBy.map((m) => METHOD_LABEL[m]).join(', ') }}</td>
          </tr>
          <tr v-if="results.length === 0">
            <td colspan="6" class="py-10 text-center text-body">
              No barriers match these filters.
              <button type="button" class="btn btn-quiet" @click="clearAll">Clear filters</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
