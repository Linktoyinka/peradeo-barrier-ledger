<script setup lang="ts">
import { computed } from 'vue'
import { useLedger } from '../stores/ledger'
import { CRITERIA_BY_SC } from '../data/wcag'
import { remediationQueue, rollupByJourney, scannerSplit } from '../lib/progress'
import { JOURNEY_LABEL, METHOD_LABEL, STATUSES, STATUS_LABEL, formatDate, isBarrier, isImprovement } from '../lib/meta'
import { findingsSentence, listJoin, plural, verb } from '../lib/text'
import { findingSplit } from '../lib/findings'
import { usePageTitle } from '../lib/title'
import Glyph from '../components/Glyph.vue'
import StatusText from '../components/StatusText.vue'
import type { Issue, Status } from '../types'
import { CHECK_LABEL, completedOn, STEP_NAMES } from '../lib/steps'
import StepActions from '../components/StepActions.vue'

const ledger = useLedger()
const engagement = computed(() => ledger.engagement)
usePageTitle(() => `Overview: ${engagement.value.client}`)

const scanned = computed(() => !ledger.isSample)
const pageCount = computed(() => engagement.value.pages?.length ?? engagement.value.templatesTested)
const host = computed(() => {
  try {
    return new URL(engagement.value.pages?.[0] ?? '').hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
})
const reviewCount = computed(() => ledger.issues.filter((i) => i.status === 'needs-review').length)
const barrierCount = computed(() => ledger.issues.filter(isBarrier).length)
const improvements = computed(() => ledger.issues.filter(isImprovement))
const findings = computed(() => findingsSentence({ barriers: barrierCount.value, improvements: improvements.value.length, review: reviewCount.value }))
const found = computed(() => findingSplit(ledger.issues))
// Scanned sites that are not stores only use some journeys; hide the empty ones.
const rollup = computed(() => rollupByJourney(ledger.issues).filter((r) => !scanned.value || r.total > 0))
const split = computed(() => scannerSplit(ledger.issues))
const queue = computed(() => remediationQueue(ledger.issues).slice(0, 6))
const totals = computed(() => {
  const t: Record<Status, number> = { 'needs-review': 0, 'not-a-barrier': 0, open: 0, 'in-remediation': 0, 'fixed-retested': 0, 'wont-fix': 0 }
  for (const r of rollup.value) for (const s of STATUSES) t[s] += r.counts[s]
  return t
})
const fixable = computed(() => totals.value.open + totals.value['in-remediation'] + totals.value['fixed-retested'])
const maxMethod = computed(() => Math.max(...split.value.byMethod.map((m) => m.count)))

type Activity =
  | { kind: 'issue'; key: string; date: string; actor: string; issue: Issue; h: Issue['history'][number]; order: number }
  | { kind: 'step'; key: string; date: string; actor: string; text: string; order: number }

// Issue history and step changes in one feed, newest first. Step changes sort before issue entries
// on the same day, because they are usually the result of those changes.
const recent = computed<Activity[]>(() => {
  const issueItems: Activity[] = ledger.issues.flatMap((issue) =>
    issue.history.map((h, idx) => ({ kind: 'issue' as const, key: `${issue.id}-${idx}`, date: h.date, actor: h.actor, issue, h, order: idx })),
  )
  const stepItems: Activity[] = ledger.steps.timeline.map((e, idx) => ({
    kind: 'step' as const,
    key: `step-${idx}`,
    date: e.at,
    actor: e.by,
    text: `Step ${e.step}, ${STEP_NAMES[e.step - 1] ?? ''}: ${e.note}`,
    order: 1000 + idx,
  }))
  return [...issueItems, ...stepItems].sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order).slice(0, 6)
})

const closed = computed(() => ledger.isClosed)
const manualChecks = computed(() => ledger.steps.manualChecks)
const manualList = computed(() => (manualChecks.value ? listJoin(manualChecks.value.checks.map((c) => CHECK_LABEL[c])) : ''))

/** For scans the card text follows the step state; the sample keeps its planned dates and wording. */
function scanStepLine(n: number): string {
  const state = stepState(n)
  if (state === 'done') return ''
  if (state === 'current') {
    if (n === 3 && engagement.value.remediationTarget) return `In progress · target ${formatDate(engagement.value.remediationTarget)}`
    return 'In progress'
  }
  return 'Not started'
}
function scanStepDetail(n: number, fallback: string): string {
  if (n === 1 && manualChecks.value) return `Automated axe-core scan of ${plural(pageCount.value, 'page')}, then manual checks: ${manualList.value}.`
  if (n === 2 && stepDate(2)) {
    return engagement.value.remediationTarget
      ? `Plan approved with a remediation target of ${formatDate(engagement.value.remediationTarget)}.`
      : 'No open barriers, so remediation was skipped.'
  }
  return fallback
}
const stepDate = (n: number) => completedOn(ledger.steps, n)

const BAR: Record<Status, string> = {
  'needs-review': 'bg-st-wont',
  'not-a-barrier': 'bg-line-strong',
  'fixed-retested': 'bg-st-fixed',
  'in-remediation': 'bg-bar-progress',
  open: 'bg-st-open',
  'wont-fix': 'hatch',
}
const BAR_ORDER = computed<Status[]>(() =>
  scanned.value ? ['fixed-retested', 'in-remediation', 'open', 'wont-fix', 'needs-review', 'not-a-barrier'] : ['fixed-retested', 'in-remediation', 'open', 'wont-fix'],
)

function stepState(n: number): 'done' | 'current' | 'upcoming' {
  const current = ledger.steps.current
  return n < current ? 'done' : n === current ? 'current' : 'upcoming'
}

function reset() {
  ledger.reset()
  ledger.announce('Sample data reset. All issues are back to their original status.')
}
</script>

<template>
  <div class="wrap pt-8 md:pt-10">
    <!-- Engagement header -->
    <div class="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <div class="max-w-3xl">
        <p class="text-[0.9375rem] font-medium text-brand-700">Accessibility audit and remediation</p>
        <h1 tabindex="-1" class="mt-1 text-3xl font-bold tracking-tight text-brand md:text-[2.5rem]">{{ engagement.client }}</h1>
        <p class="mt-2 text-lg text-body">{{ engagement.clientSummary }}.<template v-if="!scanned"> {{ engagement.platform }}.</template></p>
      </div>
      <p class="text-sm text-muted lg:text-right">
        <a href="#/scan" class="btn btn-secondary mb-2">Scan a site</a>
        <br />
        {{ scanned ? 'Scanned' : 'Last updated' }} {{ formatDate(engagement.reportDate) }}
        <template v-if="ledger.changedCount > 0">
          <br />
          {{ ledger.changedCount }} issue{{ ledger.changedCount === 1 ? '' : 's' }} changed in this browser.
          <button type="button" class="btn btn-quiet -mr-2 min-h-10 text-sm" @click="reset">Reset sample data</button>
        </template>
      </p>
    </div>

    <div v-if="scanned" class="topline mt-6 p-4 md:p-5">
      <p class="max-w-4xl text-[1.0625rem] text-ink">
        <template v-if="manualChecks">
          Automated scan of {{ plural(pageCount, 'page') }} with axe-core, plus manual checks ({{ manualList }}) on {{ formatDate(manualChecks.at) }}:
          {{ findingsSentence({ barriers: barrierCount, improvements: improvements.length, review: reviewCount }, 'short') }}.
        </template>
        <template v-else>
          Automated scan of {{ plural(pageCount, 'page') }} with axe-core found {{ findings }}. Automated tools catch only part of the barriers;
          manual keyboard and screen-reader testing comes next.
        </template>
      </p>
      <p v-if="ledger.storageNotice" class="mt-2 text-sm text-sev-serious">{{ ledger.storageNotice }}</p>
    </div>

    <dl class="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-4 text-[0.9375rem] lg:grid-cols-4 lg:gap-x-10">
      <div>
        <dt class="text-muted">Standard</dt>
        <dd class="font-semibold text-ink">{{ engagement.standard }}</dd>
      </div>
      <div>
        <dt class="text-muted">Scope</dt>
        <template v-if="scanned">
          <dd class="font-semibold text-ink">{{ plural(pageCount, 'page') }}<template v-if="host"> on {{ host }}</template></dd>
          <dd class="text-sm text-muted">Chosen on the scan screen</dd>
          <dd v-for="note in engagement.coverageNotes ?? []" :key="note" class="mt-1 text-sm text-sev-serious">{{ note }}</dd>
        </template>
        <template v-else>
          <dd class="font-semibold text-ink">Browse, product page, cart and checkout</dd>
          <dd class="text-sm text-muted">{{ engagement.templatesTested }} page templates</dd>
        </template>
      </div>
      <div>
        <dt class="text-muted">Dates</dt>
        <template v-if="scanned">
          <dd class="font-semibold text-ink">Scanned {{ formatDate(engagement.steps[0].start) }}</dd>
          <dd class="text-sm text-muted">
            {{ engagement.remediationTarget ? `Remediation target ${formatDate(engagement.remediationTarget)}` : 'Remediation not scheduled yet' }}
          </dd>
        </template>
        <template v-else>
          <dd class="font-semibold text-ink">{{ formatDate(engagement.steps[0].start) }} to {{ formatDate(engagement.remediationTarget) }}</dd>
          <dd class="text-sm text-muted">Retest and handover from {{ formatDate(engagement.steps[3].start) }}</dd>
        </template>
      </div>
      <div>
        <dt class="text-muted">Laws mapped</dt>
        <dd class="font-semibold text-ink">{{ engagement.laws.length ? engagement.laws.join(', ') : 'None recorded yet' }}</dd>
      </div>
    </dl>

    <!-- The four Peradeo steps -->
    <section aria-labelledby="steps-heading" class="mt-8">
      <h2 id="steps-heading" tabindex="-1" class="sr-only">Engagement steps</h2>
      <div v-if="ledger.stepNotice" class="topline mb-5 p-3 text-[0.9375rem] text-ink" role="note">{{ ledger.stepNotice }}</div>
      <div v-if="closed" class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-st-fixed bg-add-bg p-3 text-[0.9375rem] text-add-ink">
        <p>
          <strong>Engagement closed {{ formatDate(ledger.steps.closedAt ?? '') }}.</strong> The conformance report and statement are final.
        </p>
      </div>
      <ol class="grid gap-0 md:grid-cols-4">
        <li
          v-for="(step, i) in engagement.steps"
          :key="step.name"
          :aria-current="stepState(i + 1) === 'current' ? 'step' : undefined"
          class="relative flex gap-4 pb-6 md:block md:pb-0 md:pr-6"
        >
          <!-- connector -->
          <span
            v-if="i < engagement.steps.length - 1"
            aria-hidden="true"
            class="absolute left-[15px] top-8 h-[calc(100%-2rem)] w-0.5 md:left-8 md:top-[15px] md:h-0.5 md:w-[calc(100%-2rem)]"
            :class="stepState(i + 2) === 'upcoming' ? 'bg-line-strong' : 'bg-brand'"
          ></span>
          <span
            class="relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold"
            :class="{
              'bg-brand text-white': stepState(i + 1) === 'done',
              'bg-white text-brand-700 ring-[3px] ring-brand': stepState(i + 1) === 'current',
              'bg-white text-muted ring-2 ring-line-strong': stepState(i + 1) === 'upcoming',
            }"
          >
            <Glyph v-if="stepState(i + 1) === 'done'" name="check" :size="16" />
            <span v-else aria-hidden="true">{{ i + 1 }}</span>
          </span>
          <div class="md:mt-3">
            <p class="text-sm text-muted">
              <!-- The middle dot is CSS generated content with empty alt text: seen, not read or copied. -->
              Step {{ i + 1 }}<span class="sr-only">, </span>
              <span v-if="stepState(i + 1) === 'done'" class="dot-sep">Complete<template v-if="stepDate(i + 1)">, {{ formatDate(stepDate(i + 1)!, { year: false }) }}</template></span>
              <span v-else-if="stepState(i + 1) === 'current'" class="dot-sep font-semibold text-brand-700">Current step</span>
              <span v-else class="dot-sep">Upcoming</span>
            </p>
            <h3 class="mt-0.5 text-base font-semibold" :class="stepState(i + 1) === 'current' ? 'text-brand-800' : 'text-ink'">{{ step.name }}</h3>
            <p v-if="scanned && scanStepLine(i + 1)" class="mt-1 text-sm text-muted">{{ scanStepLine(i + 1) }}</p>
            <p v-else-if="!scanned" class="mt-1 text-sm text-muted">
              <template v-if="step.start">
                {{ formatDate(step.start, { year: false }) }}<template v-if="step.end"> to {{ formatDate(step.end, { year: false }) }}</template>
                <template v-else> onward</template>
                · {{ step.duration }}
              </template>
              <template v-else>{{ step.duration }}</template>
            </p>
            <p class="mt-1.5 text-sm text-body">{{ scanned ? scanStepDetail(i + 1, step.detail) : step.detail }}</p>
            <StepActions v-if="stepState(i + 1) === 'current' || (closed && i === 3)" id-prefix="overview-step" />
          </div>
        </li>
      </ol>
    </section>

    <div class="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-14">
      <!-- Progress by journey: the focal point -->
      <section aria-labelledby="progress-heading">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="progress-heading" class="text-xl font-semibold">Progress by journey</h2>
          <p v-if="fixable" class="text-[0.9375rem] text-body">
            <strong class="text-ink">{{ totals['fixed-retested'] }} of {{ fixable }}</strong> {{ fixable === 1 ? 'barrier' : 'barriers' }} fixed and retested
          </p>
          <p v-else class="text-[0.9375rem] text-body">No confirmed barriers yet</p>
        </div>

        <ul class="mt-4 divide-y divide-line border-y border-line">
          <li v-for="r in rollup" :key="r.journey" class="py-4">
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 class="text-base font-semibold">
                <a :href="`#/issues?journey=${r.journey}`" class="text-ink underline decoration-line-strong decoration-1 hover:decoration-brand">
                  {{ JOURNEY_LABEL[r.journey] }}
                </a>
              </h3>
              <p class="text-sm text-muted">
                <template v-if="r.counts.open + r.counts['in-remediation'] + r.counts['fixed-retested']">
                  <span class="font-semibold text-ink">{{ r.percentDone }}%</span> done
                </template>
                <template v-else>No confirmed barriers</template>
                <template v-if="r.blockersOpen"> · <span class="font-semibold text-sev-blocker">{{ plural(r.blockersOpen, 'blocker') }} unresolved</span></template>
              </p>
            </div>
            <div class="mt-2 flex h-3 overflow-hidden rounded-sm bg-line" aria-hidden="true">
              <span
                v-for="s in BAR_ORDER"
                v-show="r.counts[s] > 0"
                :key="s"
                :class="BAR[s]"
                class="h-full border-r-2 border-white last:border-r-0"
                :style="{ width: `${(r.counts[s] / r.total) * 100}%` }"
              ></span>
            </div>
            <dl class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <div v-for="s in BAR_ORDER" :key="s" class="flex items-center gap-1.5">
                <dt><StatusText :status="s" /></dt>
                <dd class="font-semibold tabular-nums text-ink">{{ r.counts[s] }}</dd>
              </div>
            </dl>
          </li>
        </ul>
      </section>

      <!-- Scanned engagements: where manual testing starts -->
      <section v-if="scanned" aria-labelledby="manual-heading" class="topline p-5 md:p-6">
        <h2 id="manual-heading" class="text-xl font-semibold">{{ manualChecks ? 'Automated and manual finds' : 'Manual testing comes next' }}</h2>
        <dl class="mt-3 grid grid-cols-2 gap-3 border-b border-line pb-4">
          <div>
            <dt class="text-sm text-muted">Found by automated scan</dt>
            <dd class="text-3xl font-bold tracking-tight text-brand-700">{{ found.automated }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">Found by manual testing</dt>
            <dd class="text-3xl font-bold tracking-tight text-brand">{{ found.manual }}</dd>
          </div>
        </dl>
        <p class="mt-4 text-body">
          <strong class="text-ink">{{ plural(reviewCount, 'item') }}</strong> axe could not decide on or marks as unconfirmed.
          {{ reviewCount === 1 ? 'It needs' : 'Each one needs' }} a person to check it.
        </p>
        <p class="mt-3 text-body">
          <template v-if="barrierCount">The {{ plural(barrierCount, 'barrier') }} axe confirmed {{ verb(barrierCount, 'is', 'are') }} a starting point.</template>
          <template v-else>axe confirmed no barriers on these pages, which is not the same as none.</template>
          Keyboard, screen reader and zoom testing usually finds
          barriers no scanner can see, such as focus order, unclear link text and broken announcements.
        </p>
        <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <a href="#/issues/new" class="btn btn-primary">Add a finding</a>
          <a v-if="reviewCount" href="#/issues?status=needs-review" class="font-semibold">
            {{ reviewCount === 1 ? 'See the item to review' : `See the ${reviewCount} items to review` }}
          </a>
        </div>
      </section>

      <!-- What scanners missed -->
      <section v-else aria-labelledby="scanners-heading" class="topline p-5 md:p-6">
        <h2 id="scanners-heading" class="text-xl font-semibold">What scanners missed</h2>
        <p class="mt-3 text-body">
          <span class="block text-4xl font-bold tracking-tight text-brand">{{ split.manualOnly }} of {{ split.total }}</span>
          barriers were found only by manual and assistive-technology testing. axe, WAVE and Lighthouse flagged {{ split.automated }} ({{ 100 - split.percentManualOnly }}%).
        </p>
        <div class="mt-4 flex h-3 overflow-hidden rounded-sm" aria-hidden="true">
          <span class="h-full border-r-2 border-white bg-brand-200" :style="{ width: `${100 - split.percentManualOnly}%` }"></span>
          <span class="h-full bg-brand" :style="{ width: `${split.percentManualOnly}%` }"></span>
        </div>
        <h3 class="mt-5 text-sm font-semibold">Barriers found, by method</h3>
        <ul class="mt-2 space-y-1.5 text-sm">
          <li v-for="m in split.byMethod" :key="m.method" class="grid grid-cols-[8.5rem_1fr_1.5rem] items-center gap-2">
            <span>{{ METHOD_LABEL[m.method] }}<span v-if="m.automated" class="text-muted"> (auto)</span></span>
            <span class="h-2 rounded-sm" :class="m.automated ? 'bg-brand-200' : 'bg-brand'" :style="{ width: `${(m.count / maxMethod) * 100}%` }" aria-hidden="true"></span>
            <span class="text-right font-semibold tabular-nums text-ink">{{ m.count }}</span>
          </li>
        </ul>
        <p class="mt-4 text-sm text-muted">Some barriers were confirmed by more than one method.</p>
        <p class="mt-4">
          <a href="#/issues?found=manual-only" class="font-semibold">See the {{ split.manualOnly }} manual-only finds</a>
        </p>
      </section>
    </div>

    <div class="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-14">
      <section aria-labelledby="queue-heading">
        <h2 id="queue-heading" class="text-xl font-semibold">Remediation order</h2>
        <p class="mt-1 text-[0.9375rem] text-muted">
          {{ scanned ? 'Suggested order from the scan: checkout and cart first where they exist, then by severity.' : 'As planned in step 2: checkout and login first, then by severity.' }}
        </p>
        <ol v-if="queue.length" class="mt-4 divide-y divide-line border-y border-line">
          <li v-for="(issue, n) in queue" :key="issue.id" class="grid grid-cols-[1.75rem_1fr] gap-x-2 py-3">
            <span class="pt-0.5 text-sm font-semibold tabular-nums text-muted" aria-hidden="true">{{ n + 1 }}</span>
            <div>
              <a :href="`#/issues/${issue.id}`" class="font-medium">{{ issue.title }}</a>
              <p class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                <span>{{ issue.id }}</span>
                <span>{{ JOURNEY_LABEL[issue.journey] }}</span>
                <span>{{ issue.sc[0] ? `${issue.sc[0]} ${CRITERIA_BY_SC[issue.sc[0]]?.name ?? ''}` : 'Best practice' }}</span>
                <StatusText :severity="issue.severity" />
                <StatusText :status="issue.status" />
              </p>
            </div>
          </li>
        </ol>
        <p v-if="!queue.length" class="mt-4 border-y border-line py-3 text-body">No open barriers.</p>
        <p class="mt-3"><a href="#/issues?status=open">All open barriers</a></p>

        <template v-if="improvements.length">
          <h3 id="improvements-heading" class="mt-8 text-lg font-semibold">Best-practice improvements</h3>
          <p class="mt-1 text-[0.9375rem] text-muted">
            Not WCAG failures, so not counted as barriers or in the conformance report. Worth doing once the barriers are fixed.
          </p>
          <ul class="mt-3 divide-y divide-line border-y border-line" aria-labelledby="improvements-heading">
            <li v-for="issue in improvements.slice(0, 6)" :key="issue.id" class="py-2.5">
              <a :href="`#/issues/${issue.id}`" class="font-medium">{{ issue.title }}</a>
              <span class="ml-2 text-sm text-muted">{{ issue.id }} · {{ issue.page }}</span>
            </li>
          </ul>
          <p v-if="improvements.length > 6" class="mt-2 text-sm text-muted">And {{ improvements.length - 6 }} more in the issue list.</p>
        </template>
      </section>

      <section aria-labelledby="activity-heading">
        <h2 id="activity-heading" class="text-xl font-semibold">Recent activity</h2>
        <ol class="mt-4 space-y-4">
          <li v-for="item in recent" :key="item.key" class="text-sm">
            <p class="text-muted">{{ formatDate(item.date) }} · {{ item.actor }}</p>
            <p v-if="item.kind === 'issue'" class="mt-0.5 text-body">
              <a :href="`#/issues/${item.issue.id}`" class="font-medium">{{ item.issue.id }}</a>
              <template v-if="item.h.status"> moved to {{ STATUS_LABEL[item.h.status].toLowerCase() }}.</template>
              {{ item.h.note }}
            </p>
            <p v-else class="mt-0.5 text-body">{{ item.text }}</p>
          </li>
        </ol>
      </section>
    </div>
  </div>
</template>
