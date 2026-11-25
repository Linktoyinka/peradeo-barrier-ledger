<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { route } from '../router'
import { useLedger } from '../stores/ledger'
import { CRITERIA_BY_SC, understandingUrl } from '../data/wcag'
import { ATS, AT_LABEL, JOURNEY_LABEL, MANUAL_METHODS, METHOD_LABEL, RETEST_LABEL, REVIEW_STATUSES, STATUSES, STATUS_LABEL, formatDate } from '../lib/meta'
import { usePageTitle } from '../lib/title'
import type { AssistiveTech, Method, RetestResult, Status } from '../types'
import CodeDiff from '../components/CodeDiff.vue'
import Glyph from '../components/Glyph.vue'
import StatusText from '../components/StatusText.vue'

const ledger = useLedger()
const issue = computed(() => ledger.byId.get(route.id ?? '')!)
usePageTitle(() => `${issue.value.id} ${issue.value.title}`)

const backHref = computed(() => {
  const qs = new URLSearchParams(ledger.lastIssuesQuery).toString()
  return `#/issues${qs ? `?${qs}` : ''}`
})
const order = computed(() => (ledger.lastIssuesOrder.length ? ledger.lastIssuesOrder : ledger.issues.map((i) => i.id)))
const position = computed(() => order.value.indexOf(issue.value.id))
const prevId = computed(() => (position.value > 0 ? order.value[position.value - 1] : null))
const nextId = computed(() => (position.value >= 0 && position.value < order.value.length - 1 ? order.value[position.value + 1] : null))

// ── Status form ──
// "Needs manual review" only makes sense for automated results, so hand-logged issues do not offer it.
const statusOptions = computed(() => STATUSES.filter((s) => !REVIEW_STATUSES.has(s) || issue.value.scan))
const newStatus = ref<Status>(issue.value.status)
const note = ref('')
const statusError = ref('')
watch(
  () => issue.value.status,
  (s) => (newStatus.value = s),
)

function submitStatus() {
  statusError.value = ''
  if (newStatus.value === 'wont-fix' && !note.value.trim()) {
    statusError.value = "Add a note explaining why this barrier won't be fixed. It appears in the report."
    document.getElementById('status-note')?.focus()
    return
  }
  if (newStatus.value === issue.value.status && !note.value.trim()) {
    statusError.value = 'Choose a different status or add a note.'
    document.getElementById('new-status')?.focus()
    return
  }
  const before = issue.value.status
  const next = ledger.setStatus(issue.value.id, newStatus.value, note.value)
  note.value = ''
  if (next) {
    ledger.announce(
      next.status === before
        ? `Note added to ${next.id}.`
        : `${next.id} is now ${STATUS_LABEL[next.status].toLowerCase()}. Progress and the conformance report are updated.`,
    )
  }
}

// ── Retest form ──
const retest = reactive<Record<AssistiveTech, RetestResult>>({
  'nvda-firefox': 'not-run',
  'voiceover-safari': 'not-run',
  keyboard: 'not-run',
})
function loadRetest() {
  for (const at of ATS) retest[at] = issue.value.retests[at].result
}
loadRetest()
watch(() => issue.value.retests, loadRetest)

function submitRetest() {
  const before = issue.value.status
  const next = ledger.recordRetest(issue.value.id, { ...retest })
  if (!next) return
  const last = next.history[next.history.length - 1]
  ledger.announce(
    next.status !== before ? `${last.note} ${next.id} is now ${STATUS_LABEL[next.status].toLowerCase()}.` : `${last.note}`,
  )
}

const RESULT_CLASS: Record<RetestResult, string> = {
  pass: 'text-st-fixed',
  fail: 'text-sev-blocker',
  'not-run': 'text-muted',
  na: 'text-muted',
}
const RESULT_GLYPH: Record<RetestResult, 'supports' | 'does-not-support' | 'open' | 'not-applicable'> = {
  pass: 'supports',
  fail: 'does-not-support',
  'not-run': 'open',
  na: 'not-applicable',
}
const history = computed(() => [...issue.value.history].reverse())

// ── Manual review of a needs-review item ──
const reviewMethod = ref<Method>('keyboard')
const reviewNote = ref('')
const reviewError = ref('')

function focusReview() {
  const h = document.getElementById('review-heading')
  h?.scrollIntoView()
  h?.focus()
}

function confirmBarrier() {
  reviewError.value = ''
  const next = ledger.confirmItem(issue.value.id, reviewMethod.value, reviewNote.value)
  if (!next) return
  reviewNote.value = ''
  ledger.announce(`${next.id} confirmed as a barrier with ${METHOD_LABEL[reviewMethod.value]}. Progress, the report and the statement are updated.`)
  document.getElementById('status-heading')?.focus()
}

function notABarrier() {
  reviewError.value = ''
  if (!reviewNote.value.trim()) {
    reviewError.value = 'Add a note saying how you checked it and why it passes. It stays in the status history.'
    document.getElementById('review-note')?.focus()
    return
  }
  const next = ledger.dismissItem(issue.value.id, reviewNote.value)
  if (!next) return
  reviewNote.value = ''
  ledger.announce(`${next.id} marked as not a barrier. It no longer counts in the report.`)
  document.getElementById('status-heading')?.focus()
}

// ── Manual findings: delete ──
function deleteFinding() {
  const id = issue.value.id
  if (!window.confirm(`Delete finding ${id}, "${issue.value.title}"? This cannot be undone.`)) return
  if (ledger.deleteFinding(id)) {
    ledger.announce(`Finding ${id} deleted.`)
    window.location.hash = '#/issues'
  }
}
</script>

<template>
  <div class="wrap pt-6 md:pt-8">
    <nav aria-label="Breadcrumb" class="text-sm">
      <ol class="flex flex-wrap items-center gap-1.5 text-muted">
        <li><a :href="backHref">Issues</a></li>
        <li aria-hidden="true"><Glyph name="chevron-right" :size="12" /></li>
        <li><span aria-current="page" class="text-ink">{{ issue.id }}</span></li>
      </ol>
    </nav>

    <div class="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div class="max-w-3xl">
        <p class="font-medium text-muted">{{ issue.id }} · {{ JOURNEY_LABEL[issue.journey] }}<template v-if="issue.manual"> · Manual finding</template></p>
        <h1 tabindex="-1" class="mt-1 text-2xl font-bold tracking-tight text-brand md:text-[2rem]">{{ issue.title }}</h1>
        <p v-if="issue.status === 'needs-review'" class="mt-2 lg:hidden">
          <a href="#review-heading" class="font-semibold" @click.prevent="focusReview">Go to manual review</a>
        </p>
        <p class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.9375rem]">
          <StatusText :severity="issue.severity" />
          <StatusText :status="issue.status" />
          <span v-if="!issue.sc.length" class="text-ink">
            Best practice, no WCAG criterion<template v-if="issue.scan?.relatedSc">
              (related:
              <a :href="understandingUrl(issue.scan.relatedSc)">{{ issue.scan.relatedSc }} {{ CRITERIA_BY_SC[issue.scan.relatedSc]?.name }}</a>)</template
            >
          </span>
          <span v-for="sc in issue.sc" :key="sc">
            <a :href="understandingUrl(sc)" class="inline-flex items-center gap-1">
              {{ sc }} {{ CRITERIA_BY_SC[sc].name }}<span class="text-muted">&nbsp;(Level {{ CRITERIA_BY_SC[sc].level }})</span>
              <Glyph name="external" :size="12" />
              <span class="sr-only">(W3C Understanding page, opens in this tab)</span>
            </a>
          </span>
        </p>
      </div>
      <div class="flex shrink-0 flex-wrap gap-2">
      <template v-if="issue.manual">
        <a :href="`#/issues/${issue.id}/edit`" class="btn btn-secondary">Edit finding</a>
        <button type="button" class="btn btn-quiet text-sev-blocker" @click="deleteFinding">Delete finding</button>
      </template>
      <nav aria-label="Previous and next issue" class="flex shrink-0 gap-2">
        <a v-if="prevId" :href="`#/issues/${prevId}`" class="btn btn-secondary">
          <Glyph name="chevron-left" :size="14" /> Previous<span class="sr-only">: {{ prevId }}</span>
        </a>
        <a v-if="nextId" :href="`#/issues/${nextId}`" class="btn btn-secondary">
          Next<span class="sr-only">: {{ nextId }}</span> <Glyph name="chevron-right" :size="14" />
        </a>
      </nav>
      </div>
    </div>

    <div class="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-12">
      <div class="min-w-0 space-y-8">
        <section aria-labelledby="where-heading">
          <h2 id="where-heading" class="text-lg font-semibold">Failing element</h2>
          <dl class="mt-3 grid gap-x-6 gap-y-2 text-[0.9375rem] sm:grid-cols-[8rem_minmax(0,1fr)]">
            <dt class="text-muted">Page</dt>
            <dd class="break-words text-ink">{{ issue.page }}<span v-if="issue.siteWide" class="text-muted"> (shared template)</span></dd>
            <dt class="text-muted">Source</dt>
            <dd class="break-words text-ink">{{ issue.template }}</dd>
            <dt class="text-muted">Selector</dt>
            <dd><code class="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[0.875rem] text-ink">{{ issue.selector }}</code></dd>
            <dt class="text-muted">Found by</dt>
            <dd class="text-ink">{{ issue.foundBy.map((m) => METHOD_LABEL[m]).join(', ') }}</dd>
            <template v-if="issue.scan">
              <dt class="text-muted">Elements</dt>
              <dd class="text-ink">
                {{ issue.scan.nodeCount }} flagged<template v-if="issue.scan.nodeCount > issue.scan.selectors.length">, first {{ issue.scan.selectors.length }} listed</template>
                <ul class="mt-1 space-y-0.5">
                  <li v-for="sel in issue.scan.selectors" :key="sel">
                    <code class="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[0.8125rem] text-ink">{{ sel }}</code>
                  </li>
                </ul>
              </dd>
              <dt class="text-muted">axe rule</dt>
              <dd class="text-ink">
                <a :href="issue.scan.helpUrl" class="inline-flex items-center gap-1">{{ issue.scan.ruleId }} <Glyph name="external" :size="12" /><span class="sr-only">(Deque rule page)</span></a>
              </dd>
              <dt class="text-muted">Page URL</dt>
              <dd class="break-all text-ink"><a :href="issue.scan.pageUrl">{{ issue.scan.pageUrl }}</a></dd>
            </template>
          </dl>
        </section>

        <section v-if="issue.scan?.reasons?.length && (issue.status === 'needs-review' || issue.scan.reviewNote)" aria-labelledby="reasons-heading">
          <h2 id="reasons-heading" class="text-lg font-semibold">{{ issue.scan.reviewNote ? 'Why this needs a person' : "Why axe couldn't decide" }}</h2>
          <p v-if="!issue.scan.reviewNote && issue.scan.nodeCount > 25" class="mt-1 text-sm text-muted">
            Counted across the first 25 of the {{ issue.scan.nodeCount }} flagged elements.
          </p>
          <ul class="mt-3 space-y-3">
            <li v-for="r in issue.scan.reasons" :key="r.reason" class="border-l-2 border-line-strong pl-3">
              <p class="text-ink">{{ r.reason }}</p>
              <p class="mt-0.5 text-sm text-muted">
                {{ r.count === 1 ? '1 element' : `${r.count} elements` }}<template v-if="r.selectors.length">, for example</template>
              </p>
              <ul v-if="r.selectors.length" class="mt-1 space-y-0.5">
                <li v-for="sel in r.selectors" :key="sel">
                  <code class="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[0.8125rem] text-ink">{{ sel }}</code>
                </li>
              </ul>
            </li>
          </ul>
        </section>

        <section aria-labelledby="why-heading">
          <h2 id="why-heading" class="text-lg font-semibold">Why it fails</h2>
          <p class="mt-2 max-w-[68ch] [overflow-wrap:anywhere]">{{ issue.whyItFails }}</p>
        </section>

        <section aria-labelledby="impact-heading" class="border-l-0">
          <h2 id="impact-heading" class="text-lg font-semibold">Who it affects</h2>
          <p class="mt-2 max-w-[68ch] text-[1.0625rem] text-ink">{{ issue.impact }}</p>
        </section>

        <section aria-labelledby="fix-heading">
          <h2 id="fix-heading" class="text-lg font-semibold">The fix</h2>
          <p class="mt-1 text-[0.9375rem] text-muted">
            {{ issue.scan ? 'Before is the first flagged element as axe saw it. After is a suggested fix from a template: review it before shipping.' : "Before and after, in the client's code." }}
          </p>
          <div class="mt-3">
            <CodeDiff v-if="issue.before || issue.after" :before="issue.before" :after="issue.after" :lang="issue.lang" :file="issue.scan ? issue.page : issue.template" />
            <p v-else class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-[0.9375rem] text-body">No code recorded for this finding; see remediation notes.</p>
          </div>
        </section>

        <section aria-labelledby="notes-heading">
          <h2 id="notes-heading" class="text-lg font-semibold">Remediation notes</h2>
          <p class="mt-2 max-w-[68ch] [overflow-wrap:anywhere]">{{ issue.remediation }}</p>
        </section>
      </div>

      <aside class="min-w-0 space-y-8" aria-label="Status and retest">
        <section v-if="issue.status === 'needs-review'" aria-labelledby="review-heading" class="topline p-5">
          <h2 id="review-heading" tabindex="-1" class="text-lg font-semibold">Manual review</h2>
          <p class="mt-2 text-[0.9375rem] text-body">axe could not decide on this. Check it by hand, then record the result.</p>
          <form class="mt-4 space-y-3" novalidate @submit.prevent="confirmBarrier">
            <div>
              <label for="review-method" class="label">Checked with</label>
              <select id="review-method" v-model="reviewMethod" class="field">
                <option v-for="m in MANUAL_METHODS" :key="m" :value="m">{{ METHOD_LABEL[m] }}</option>
              </select>
            </div>
            <div>
              <label for="review-note" class="label">Tester note <span class="font-normal text-muted">(required for not a barrier)</span></label>
              <textarea
                id="review-note"
                v-model="reviewNote"
                rows="3"
                class="field"
                :aria-invalid="reviewError ? 'true' : undefined"
                :aria-describedby="reviewError ? 'review-error' : undefined"
              ></textarea>
              <p v-if="reviewError" id="review-error" class="mt-1 flex items-start gap-1.5 text-sm font-medium text-sev-blocker">
                <Glyph name="does-not-support" :size="14" class="mt-0.5" /> {{ reviewError }}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="submit" class="btn btn-primary">Confirm as barrier</button>
              <button type="button" class="btn btn-secondary" @click="notABarrier">Not a barrier</button>
            </div>
          </form>
        </section>

        <section aria-labelledby="status-heading" class="topline p-5">
          <h2 id="status-heading" tabindex="-1" class="text-lg font-semibold">Status</h2>
          <p class="mt-2 text-[0.9375rem]">Currently <StatusText :status="issue.status" class="font-semibold" /></p>
          <form class="mt-4 space-y-3" novalidate @submit.prevent="submitStatus">
            <div>
              <label for="new-status" class="label">Change status to</label>
              <select id="new-status" v-model="newStatus" class="field">
                <option v-for="s in statusOptions" :key="s" :value="s">{{ STATUS_LABEL[s] }}</option>
              </select>
            </div>
            <div>
              <label for="status-note" class="label">Note <span class="font-normal text-muted">(required for won't fix)</span></label>
              <textarea
                id="status-note"
                v-model="note"
                rows="2"
                class="field"
                :aria-invalid="statusError ? 'true' : undefined"
                :aria-describedby="statusError ? 'status-error' : undefined"
              ></textarea>
              <p v-if="statusError" id="status-error" class="mt-1 flex items-start gap-1.5 text-sm font-medium text-sev-blocker">
                <Glyph name="does-not-support" :size="14" class="mt-0.5" /> {{ statusError }}
              </p>
            </div>
            <button type="submit" class="btn btn-primary w-full">Update status</button>
          </form>
        </section>

        <section aria-labelledby="retest-heading">
          <h2 id="retest-heading" class="text-lg font-semibold">Retest results</h2>
          <table class="mt-3 w-full text-left text-[0.9375rem]">
            <caption class="sr-only">Latest retest result for each assistive technology</caption>
            <thead>
              <tr class="border-b border-line-strong text-sm">
                <th scope="col" class="py-2 pr-3 font-semibold text-ink">Technology</th>
                <th scope="col" class="py-2 font-semibold text-ink">Result</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="at in ATS" :key="at" class="border-b border-line align-top">
                <th scope="row" class="py-2.5 pr-3 font-normal text-ink">{{ AT_LABEL[at] }}</th>
                <td class="py-2.5">
                  <span class="inline-flex items-center gap-1.5" :class="RESULT_CLASS[issue.retests[at].result]">
                    <Glyph :name="RESULT_GLYPH[issue.retests[at].result]" :size="14" />
                    <span class="font-medium">{{ RETEST_LABEL[issue.retests[at].result] }}</span>
                  </span>
                  <span v-if="issue.retests[at].date" class="text-sm text-muted"> · {{ formatDate(issue.retests[at].date!, { year: false }) }}</span>
                  <p v-if="issue.retests[at].note" class="mt-1 text-sm text-body">{{ issue.retests[at].note }}</p>
                </td>
              </tr>
            </tbody>
          </table>

          <form class="mt-5 space-y-4" @submit.prevent="submitRetest">
            <h3 class="text-base font-semibold">Record a retest</h3>
            <fieldset v-for="at in ATS" :key="at">
              <legend class="text-sm font-semibold text-ink">{{ AT_LABEL[at] }}</legend>
              <div class="mt-1.5 flex flex-wrap gap-x-1 gap-y-1">
                <label
                  v-for="r in (['pass', 'fail', 'not-run', 'na'] as RetestResult[])"
                  :key="r"
                  class="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-brand-50"
                >
                  <input v-model="retest[at]" type="radio" :name="`rt-${at}`" :value="r" class="size-[18px] accent-brand" />
                  {{ r === 'na' ? 'N/A' : RETEST_LABEL[r] }}
                </label>
              </div>
            </fieldset>
            <button type="submit" class="btn btn-secondary w-full">Save retest</button>
            <p class="text-sm text-muted">All applicable passes mark the barrier fixed and retested. Any fail sends it back to remediation.</p>
          </form>
        </section>

        <section aria-labelledby="history-heading">
          <h2 id="history-heading" class="text-lg font-semibold">Status history</h2>
          <ol class="mt-3 space-y-4 border-l-2 border-line pl-4">
            <li v-for="(h, i) in history" :key="i" class="text-sm">
              <p class="text-muted">{{ formatDate(h.date) }} · {{ h.actor }}</p>
              <p v-if="h.status" class="mt-0.5"><StatusText :status="h.status" class="font-semibold" /></p>
              <p class="mt-0.5 text-body">{{ h.note }}</p>
            </li>
          </ol>
        </section>
      </aside>
    </div>
  </div>
</template>
