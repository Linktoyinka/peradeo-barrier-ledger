<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLedger } from '../stores/ledger'
import { CRITERIA } from '../data/wcag'
import { CONFORMANCE_LABEL, acrPlainText, automatedSummaryLine, buildAcr, type Conformance } from '../lib/acr'
import { CHECK_LABEL } from '../lib/steps'
import { formatDate, formatDateLong } from '../lib/meta'
import { usePageTitle } from '../lib/title'
import Glyph from '../components/Glyph.vue'
import type { Level } from '../types'

usePageTitle(() => 'Conformance report')

const ledger = useLedger()
const engagement = computed(() => ledger.engagement)
const automatedOnly = computed(() => engagement.value.automatedOnly === true)
// For scans, the manual checks recorded when the audit was completed decide which criteria can be "Supports".
const manual = computed(() => (engagement.value.source === 'scan' ? engagement.value.stepState?.manualChecks : undefined))
const closedAt = computed(() => (ledger.isClosed ? ledger.steps.closedAt : undefined))
const acr = computed(() =>
  buildAcr(ledger.issues, CRITERIA, engagement.value.notApplicable, {
    automatedOnly: automatedOnly.value,
    coverage: engagement.value.coverage,
    manual: manual.value,
  }),
)
const productName = computed(() => {
  const e = engagement.value
  if (ledger.isSample || e.siteKind === 'store') return `${e.client} online store`
  return `${e.client} website`
})
const scannedPages = computed(() => (engagement.value.pages ?? []).map((u) => {
  try {
    const x = new URL(u)
    return `${x.pathname}${x.search}`
  } catch {
    return u
  }
}))
const onlyGaps = ref(false)

const CONFORMANCES = computed<Conformance[]>(() =>
  automatedOnly.value || manual.value
    ? ['supports', 'partially-supports', 'does-not-support', 'not-applicable', 'not-evaluated']
    : ['supports', 'partially-supports', 'does-not-support', 'not-applicable'],
)
const COLOR: Record<Conformance, string> = {
  supports: 'text-st-fixed',
  'partially-supports': 'text-st-progress',
  'does-not-support': 'text-sev-blocker',
  'not-applicable': 'text-st-wont',
  'not-evaluated': 'text-st-open',
}

function rowsFor(level: Level) {
  return acr.value.rows.filter(
    (r) => r.criterion.level === level && (!onlyGaps.value || r.conformance === 'partially-supports' || r.conformance === 'does-not-support'),
  )
}

const tables: { level: Level; title: string }[] = [
  { level: 'A', title: 'Table 1: Success Criteria, Level A' },
  { level: 'AA', title: 'Table 2: Success Criteria, Level AA' },
]

async function copySummary() {
  const e = engagement.value
  const text = acrPlainText(acr.value, { client: e.client, standard: e.standard, date: formatDate(closedAt.value ?? e.reportDate), final: !!closedAt.value })
  try {
    await navigator.clipboard.writeText(text)
    ledger.announce('Conformance summary copied to the clipboard.')
  } catch {
    ledger.announce('Copy failed. Your browser blocked clipboard access.')
  }
}

function print() {
  window.print()
}
</script>

<template>
  <div class="wrap pt-8 md:pt-10">
    <div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <p class="font-medium" :class="closedAt ? 'text-st-fixed' : 'text-brand-700'">{{ closedAt ? `Final, ${formatDateLong(closedAt)}` : 'Draft for review' }}</p>
        <h1 tabindex="-1" class="mt-1 text-3xl font-bold tracking-tight text-brand">Accessibility Conformance Report</h1>
        <p class="mt-1 text-body">WCAG 2.2 edition, in the style of a VPAT. Calculated live from the issue log.</p>
      </div>
      <div class="no-print flex flex-wrap gap-2">
        <button type="button" class="btn btn-secondary" @click="copySummary"><Glyph name="copy" /> Copy summary</button>
        <button type="button" class="btn btn-primary" @click="print"><Glyph name="print" /> Print or save as PDF</button>
      </div>
    </div>

    <dl class="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-4 text-[0.9375rem] lg:grid-cols-3 lg:gap-x-10">
      <div class="col-span-2 lg:col-span-1">
        <dt class="text-muted">Product</dt>
        <dd class="font-semibold text-ink">{{ productName }}</dd>
      </div>
      <div>
        <dt class="text-muted">Report date</dt>
        <dd class="font-semibold text-ink">{{ formatDateLong(engagement.reportDate) }}</dd>
      </div>
      <div>
        <dt class="text-muted">Standard</dt>
        <dd class="font-semibold text-ink">{{ engagement.standard }}</dd>
      </div>
      <div class="col-span-2 lg:col-span-3">
        <dt class="text-muted">Evaluation methods</dt>
        <dd v-if="manual" class="text-ink">
          Automated axe-core scan of {{ scannedPages.length === 1 ? '1 page' : `${scannedPages.length} pages` }} ({{ scannedPages.join(', ') }}), then manual checks on
          {{ formatDateLong(manual.at) }}: {{ manual.checks.map((c) => CHECK_LABEL[c]).join(', ') }}.
          <template v-if="manual.note"> {{ manual.note }}</template>
          Only criteria a recorded check covers can be reported as Supports.
          <template v-for="note in engagement.coverageNotes ?? []" :key="note"> {{ note }}</template>
        </dd>
        <dd v-else-if="automatedOnly" class="text-ink">
          Automated axe-core scan of {{ scannedPages.length === 1 ? '1 page' : `${scannedPages.length} pages` }} ({{ scannedPages.join(', ') }}). No manual testing yet, so
          criteria without findings are reported as Not evaluated rather than Supports.
          <template v-for="note in engagement.coverageNotes ?? []" :key="note"> {{ note }}</template>
        </dd>
        <dd v-else class="text-ink">
          axe, WAVE and Lighthouse scans; manual testing with keyboard only, NVDA with Firefox, VoiceOver with Safari (macOS and iOS), TalkBack with Chrome, 200% and 400% zoom, and code inspection across
          {{ engagement.templatesTested }} templates in the browse, product page, cart and checkout journeys.
        </dd>
      </div>
    </dl>

    <section aria-labelledby="summary-heading" class="mt-8">
      <h2 id="summary-heading" class="text-xl font-semibold">Summary</h2>
      <div class="mt-3 max-w-xl overflow-x-auto">
        <table class="w-full border-collapse text-left text-[0.9375rem]">
          <caption class="sr-only">Number of success criteria by conformance level</caption>
          <thead>
            <tr class="border-b-2 border-body">
              <th scope="col" class="py-2 pr-4 font-semibold text-ink">Conformance</th>
              <th scope="col" class="py-2 pr-4 text-right font-semibold text-ink">Level A</th>
              <th scope="col" class="py-2 pr-4 text-right font-semibold text-ink">Level AA</th>
              <th scope="col" class="py-2 text-right font-semibold text-ink">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in CONFORMANCES" :key="c" class="border-b border-line">
              <th scope="row" class="py-2 pr-4 font-normal">
                <span class="inline-flex items-center gap-2" :class="COLOR[c]"><Glyph :name="c" /> <span class="text-ink">{{ CONFORMANCE_LABEL[c] }}</span></span>
              </th>
              <td class="py-2 pr-4 text-right tabular-nums">{{ acr.byLevel.A[c] }}</td>
              <td class="py-2 pr-4 text-right tabular-nums">{{ acr.byLevel.AA[c] }}</td>
              <td class="py-2 text-right font-semibold tabular-nums text-ink">{{ acr.counts[c] }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-if="acr.automated" class="mt-3 max-w-3xl text-[0.9375rem] text-body">{{ automatedSummaryLine(acr.automated) }}</p>
      <p v-else-if="automatedOnly" class="mt-3 max-w-3xl text-sm text-muted">This scan has no record of which automated checks passed, so the remarks use general wording.</p>

      <details class="no-print mt-4 max-w-3xl text-[0.9375rem]">
        <summary class="inline-flex min-h-10 cursor-pointer items-center font-semibold text-brand-700">How conformance is calculated</summary>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-body">
          <li><strong>Supports:</strong> every barrier mapped to the criterion is fixed and retested, or none was found.</li>
          <li><strong>Does not support:</strong> an unresolved blocker remains, or an unresolved serious barrier sits in a shared template and affects every page.</li>
          <li><strong>Partially supports:</strong> any other unresolved barrier, including ones marked won't fix.</li>
          <li><strong>Not applicable:</strong> the content type does not exist on the site (for example, no video) and nothing is mapped.</li>
          <li v-if="automatedOnly || manual"><strong>Not evaluated:</strong> automated testing found nothing, but only manual testing can show the criterion is met.</li>
          <li v-if="manual">
            <strong>Supports, for a scanned site:</strong> only when a recorded manual check covers the criterion and nothing is open or waiting for
            review. A keyboard pass covers 2.1.1, 2.1.2, 2.4.3 and 2.4.7. A screen reader pass (NVDA, VoiceOver, TalkBack or JAWS) covers 1.1.1,
            1.3.1, 4.1.2 and 2.4.4. Zoom and contrast spot-checks are recorded but cover no criterion on their own. Every other criterion stays Not
            evaluated.
          </li>
          <li v-if="automatedOnly"><strong>Needs manual review:</strong> items axe could not decide on. They are listed but do not change the result.</li>
        </ul>
        <p class="mt-2 text-muted">Change a barrier's status on its page and this report updates.</p>
      </details>
    </section>

    <div class="no-print mt-8 flex items-center gap-3">
      <input id="only-gaps" v-model="onlyGaps" type="checkbox" class="size-5 accent-brand" />
      <label for="only-gaps" class="text-[0.9375rem]">Show only criteria that are not fully supported</label>
    </div>

    <section v-for="t in tables" :key="t.level" :aria-labelledby="`acr-${t.level}`" class="mt-6">
      <h2 :id="`acr-${t.level}`" class="text-xl font-semibold">{{ t.title }}</h2>
      <div class="mt-3">
        <table class="w-full border-collapse text-left text-[0.9375rem]">
          <caption class="sr-only">{{ t.title }}. {{ rowsFor(t.level).length }} criteria shown.</caption>
          <thead>
            <tr class="border-b-2 border-body">
              <th scope="col" class="w-[42%] py-2 pr-4 font-semibold text-ink md:w-[30%]">Criteria<span class="md:hidden"> and conformance</span></th>
              <th scope="col" class="hidden w-[22%] py-2 pr-4 font-semibold text-ink md:table-cell">Conformance level</th>
              <th scope="col" class="py-2 font-semibold text-ink">Remarks and explanations</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rowsFor(t.level)" :key="row.criterion.sc" class="border-b border-line align-top">
              <th scope="row" class="py-3 pr-4 font-normal text-ink">
                <span class="tabular-nums font-semibold">{{ row.criterion.sc }}</span> {{ row.criterion.name }}
                <span class="mt-1 flex items-center gap-1.5 font-medium md:hidden" :class="COLOR[row.conformance]">
                  <Glyph :name="row.conformance" :size="14" />
                  <span class="text-ink">{{ CONFORMANCE_LABEL[row.conformance] }}</span>
                </span>
              </th>
              <td class="hidden py-3 pr-4 md:table-cell">
                <span class="inline-flex items-center gap-1.5 font-medium" :class="COLOR[row.conformance]">
                  <Glyph :name="row.conformance" :size="14" />
                  <span class="text-ink">{{ CONFORMANCE_LABEL[row.conformance] }}</span>
                </span>
              </td>
              <td class="py-3 text-sm text-body md:text-[0.9375rem]">
                <template v-if="row.unresolved.length || row.resolved.length">
                  <ul v-if="row.unresolved.length" class="space-y-1">
                    <li v-for="i in row.unresolved" :key="i.id">
                      <a :href="`#/issues/${i.id}`">{{ i.id }}</a>: {{ i.title }}<span v-if="i.status === 'wont-fix'" class="text-muted"> (won't fix: third-party)</span>
                    </li>
                  </ul>
                  <p v-if="row.needsReview.length" class="mt-1 text-sm text-muted">
                    Needs manual review:
                    <template v-for="(i, n) in row.needsReview" :key="i.id"><a :href="`#/issues/${i.id}`">{{ i.id }}</a><template v-if="n < row.needsReview.length - 1">, </template></template>
                  </p>
                  <p v-if="row.resolved.length" class="text-sm text-muted" :class="row.unresolved.length ? 'mt-1' : ''">
                    {{ row.resolved.length }} fixed and retested:
                    <template v-for="(i, n) in row.resolved" :key="i.id"><a :href="`#/issues/${i.id}`">{{ i.id }}</a><template v-if="n < row.resolved.length - 1">, </template></template>
                  </p>
                </template>
                <template v-else>{{ row.remarks }}</template>
              </td>
            </tr>
            <tr v-if="rowsFor(t.level).length === 0">
              <td colspan="3" class="py-4 text-body">
                {{ automatedOnly ? `No Level ${t.level} criterion has a confirmed failure.` : `Every Level ${t.level} criterion is supported or not applicable.` }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <p class="print-only mt-8 hidden text-sm text-muted">
      Concept by Abdullahi Afolabi. {{ ledger.isSample ? 'Sample data.' : 'Automated scan results.' }} Not affiliated with Peradeo Technologies Inc.
    </p>
  </div>
</template>
