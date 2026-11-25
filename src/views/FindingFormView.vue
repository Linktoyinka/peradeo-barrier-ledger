<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { route } from '../router'
import { useLedger } from '../stores/ledger'
import { CRITERIA, CRITERIA_BY_SC } from '../data/wcag'
import { JOURNEY_LABEL, MANUAL_METHODS, METHOD_LABEL, SEVERITIES, SEVERITY_LABEL, journeysIn } from '../lib/meta'
import { emptyFinding, findingToInput, validateFinding, type FindingErrors, type FindingField, type FindingInput } from '../lib/findings'
import { journeyForUrl, STORE_JOURNEYS } from '../lib/scan/journeys'
import { usePageTitle } from '../lib/title'
import type { CodeLang, Journey } from '../types'
import Glyph from '../components/Glyph.vue'

const ledger = useLedger()
const editing = computed(() => (route.name === 'finding-edit' ? ledger.byId.get(route.id ?? '') : undefined))
usePageTitle(() => (editing.value ? `Edit ${editing.value.id}` : 'Add a finding'))

const siteJourneys = !ledger.isSample && ledger.engagement.siteKind === 'site'
const defaultJourney: Journey = siteJourneys ? 'other' : 'browse'
const form = reactive<FindingInput>(editing.value ? findingToInput(editing.value) : emptyFinding(defaultJourney))
const errors = ref<FindingErrors>({})
const submitted = ref(false)

// Journeys offered: the store funnel, plus "Other pages" for scanned sites or when already in use.
const journeyOptions = computed<Journey[]>(() => {
  const list = journeysIn(ledger.issues)
  return siteJourneys && !list.includes('other') ? [...list, 'other'] : list
})

// Suggest a journey from the page URL until the person picks one themselves.
let journeyTouched = !!editing.value
watch(
  () => form.page,
  (page) => {
    if (journeyTouched || !/^(https?:\/\/|\/)/i.test(page.trim())) return
    const url = page.trim().startsWith('/') ? `https://example.com${page.trim()}` : page.trim()
    // Store pages (cart, checkout, product) keep their journey; anything else on a non-store site is "Other pages".
    const j = journeyForUrl(url, STORE_JOURNEYS)
    form.journey = siteJourneys && j === 'browse' ? 'other' : j
  },
)

// ── Searchable criterion list ──
const scFilter = ref('')
const scOptions = computed(() => {
  const words = scFilter.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const list = CRITERIA.filter((c) => {
    const hay = `${c.sc} ${c.name} level ${c.level}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  // Keep the chosen criterion in the list even when the filter hides it.
  if (form.sc && !list.some((c) => c.sc === form.sc) && CRITERIA_BY_SC[form.sc]) list.unshift(CRITERIA_BY_SC[form.sc])
  return list
})
watch(scOptions, (list) => {
  if (list.length === 1 && !form.sc) form.sc = list[0].sc
})

const LANGS: { id: CodeLang; label: string }[] = [
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'js', label: 'JavaScript' },
  { id: 'php', label: 'PHP' },
]

const FIELD_ID: Record<FindingField, string> = {
  page: 'fd-page',
  journey: 'fd-journey',
  sc: 'fd-sc',
  severity: 'fd-severity',
  method: 'fd-method',
  title: 'fd-title',
  whyItFails: 'fd-why',
  impact: 'fd-impact',
  lang: 'fd-lang',
  before: 'fd-before',
  after: 'fd-after',
  remediation: 'fd-remediation',
}
const ORDER = Object.keys(FIELD_ID) as FindingField[]
const errorList = computed(() => ORDER.filter((f) => errors.value[f]).map((f) => ({ field: f, id: FIELD_ID[f], message: errors.value[f]! })))

function describedBy(field: FindingField, hint?: string): string | undefined {
  const ids = [hint, errors.value[field] ? `${FIELD_ID[field]}-error` : undefined].filter(Boolean)
  return ids.length ? ids.join(' ') : undefined
}

function focusField(id: string) {
  document.getElementById(id)?.focus()
}

// Re-check as the person fixes things, once they have tried to submit.
watch(form, () => {
  if (submitted.value) errors.value = validateFinding(form)
})

async function submit() {
  submitted.value = true
  errors.value = validateFinding(form)
  if (errorList.value.length) {
    await nextTick()
    document.getElementById('error-summary')?.focus()
    return
  }
  if (editing.value) {
    const next = ledger.editFinding(editing.value.id, { ...form })
    if (!next) return
    ledger.announce(`Finding ${next.id} updated.`)
    window.location.hash = `#/issues/${next.id}`
  } else {
    const next = ledger.addFinding({ ...form })
    ledger.announce(`Finding ${next.id} added as an open barrier. Progress and the conformance report are updated.`)
    window.location.hash = `#/issues/${next.id}`
  }
}

const cancelHref = computed(() => (editing.value ? `#/issues/${editing.value.id}` : '#/issues'))
</script>

<template>
  <div class="wrap pt-6 md:pt-8">
    <nav aria-label="Breadcrumb" class="text-sm">
      <ol class="flex flex-wrap items-center gap-1.5 text-muted">
        <li><a href="#/issues">Issues</a></li>
        <li aria-hidden="true"><Glyph name="chevron-right" :size="12" /></li>
        <template v-if="editing">
          <li><a :href="`#/issues/${editing.id}`">{{ editing.id }}</a></li>
          <li aria-hidden="true"><Glyph name="chevron-right" :size="12" /></li>
        </template>
        <li><span aria-current="page" class="text-ink">{{ editing ? 'Edit' : 'Add a finding' }}</span></li>
      </ol>
    </nav>

    <div class="mt-4 max-w-3xl">
      <h1 tabindex="-1" class="text-3xl font-bold tracking-tight text-brand">{{ editing ? `Edit ${editing.id}` : 'Add a finding' }}</h1>
      <p class="mt-2 text-body">
        Log a barrier found by hand: keyboard, screen reader, manual review or a report from a user. It is saved as an open issue in
        {{ ledger.engagement.client }}{{ ledger.isSample ? ' (sample)' : '' }}, in this browser.
      </p>
    </div>

    <form class="mt-6 max-w-3xl" novalidate @submit.prevent="submit">
      <div v-if="errorList.length" id="error-summary" tabindex="-1" class="mb-6 rounded-lg border-2 border-sev-blocker bg-del-bg p-4">
        <h2 id="error-summary-heading" class="text-lg font-semibold text-del-ink">
          {{ errorList.length === 1 ? 'There is 1 problem with this finding' : `There are ${errorList.length} problems with this finding` }}
        </h2>
        <ul class="mt-2 list-disc space-y-1 pl-5">
          <li v-for="e in errorList" :key="e.field">
            <a :href="`#${e.id}`" class="font-medium text-del-ink" @click.prevent="focusField(e.id)">{{ e.message }}</a>
          </li>
        </ul>
      </div>

      <fieldset class="space-y-5">
        <legend class="text-xl font-semibold">Where</legend>
        <div class="grid gap-5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div>
            <label for="fd-page" class="label">Page URL or name</label>
            <p id="fd-page-hint" class="mb-1.5 text-sm text-muted">For example /checkout/ or "Product page template"</p>
            <input
              id="fd-page"
              v-model="form.page"
              type="text"
              class="field"
              autocomplete="off"
              :aria-invalid="errors.page ? 'true' : undefined"
              :aria-describedby="describedBy('page', 'fd-page-hint')"
            />
            <p v-if="errors.page" id="fd-page-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.page }}</p>
          </div>
          <div>
            <label for="fd-journey" class="label">Journey</label>
            <p id="fd-journey-hint" class="mb-1.5 text-sm text-muted">Suggested from the page URL</p>
            <select
              id="fd-journey"
              v-model="form.journey"
              class="field"
              :aria-invalid="errors.journey ? 'true' : undefined"
              :aria-describedby="describedBy('journey', 'fd-journey-hint')"
              @change="journeyTouched = true"
            >
              <option v-for="j in journeyOptions" :key="j" :value="j">{{ JOURNEY_LABEL[j] }}</option>
            </select>
            <p v-if="errors.journey" id="fd-journey-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.journey }}</p>
          </div>
        </div>
      </fieldset>

      <fieldset class="mt-8 space-y-5">
        <legend class="text-xl font-semibold">What fails</legend>

        <div>
          <label for="fd-sc" class="label">WCAG 2.2 success criterion</label>
          <div class="mb-2 grid gap-1.5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-3">
            <label for="fd-sc-filter" class="text-sm text-body">Search criteria</label>
            <input
              id="fd-sc-filter"
              v-model="scFilter"
              type="search"
              class="field"
              autocomplete="off"
              aria-controls="fd-sc"
              aria-describedby="fd-sc-count"
            />
          </div>
          <p id="fd-sc-count" class="mb-1.5 text-sm text-muted" aria-live="polite">
            {{ scOptions.length }} of {{ CRITERIA.length }} criteria listed<template v-if="scFilter.trim()"> for "{{ scFilter.trim() }}"</template>
          </p>
          <select
            id="fd-sc"
            v-model="form.sc"
            class="field"
            :aria-invalid="errors.sc ? 'true' : undefined"
            :aria-describedby="describedBy('sc', 'fd-sc-count')"
          >
            <option value="">Choose a criterion</option>
            <option v-for="c in scOptions" :key="c.sc" :value="c.sc">{{ c.sc }} {{ c.name }} (Level {{ c.level }})</option>
          </select>
          <p v-if="errors.sc" id="fd-sc-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.sc }}</p>
        </div>

        <div class="grid gap-5 sm:grid-cols-2">
          <div>
            <label for="fd-severity" class="label">Severity</label>
            <select id="fd-severity" v-model="form.severity" class="field" :aria-invalid="errors.severity ? 'true' : undefined" :aria-describedby="describedBy('severity')">
              <option v-for="s in SEVERITIES" :key="s" :value="s">{{ SEVERITY_LABEL[s] }}</option>
            </select>
            <p v-if="errors.severity" id="fd-severity-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.severity }}</p>
          </div>
          <div>
            <label for="fd-method" class="label">How it was found</label>
            <select id="fd-method" v-model="form.method" class="field" :aria-invalid="errors.method ? 'true' : undefined" :aria-describedby="describedBy('method')">
              <option v-for="m in MANUAL_METHODS" :key="m" :value="m">{{ METHOD_LABEL[m] }}</option>
            </select>
            <p v-if="errors.method" id="fd-method-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.method }}</p>
          </div>
        </div>

        <div>
          <label for="fd-title" class="label">Title</label>
          <p id="fd-title-hint" class="mb-1.5 text-sm text-muted">What is wrong, in a few words. It also appears in the public statement.</p>
          <input
            id="fd-title"
            v-model="form.title"
            type="text"
            class="field"
            maxlength="200"
            :aria-invalid="errors.title ? 'true' : undefined"
            :aria-describedby="describedBy('title', 'fd-title-hint')"
          />
          <p v-if="errors.title" id="fd-title-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.title }}</p>
        </div>

        <div>
          <label for="fd-why" class="label">What fails</label>
          <textarea id="fd-why" v-model="form.whyItFails" rows="3" class="field" :aria-invalid="errors.whyItFails ? 'true' : undefined" :aria-describedby="describedBy('whyItFails')"></textarea>
          <p v-if="errors.whyItFails" id="fd-why-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.whyItFails }}</p>
        </div>

        <div>
          <label for="fd-impact" class="label">Who it affects</label>
          <textarea id="fd-impact" v-model="form.impact" rows="2" class="field" :aria-invalid="errors.impact ? 'true' : undefined" :aria-describedby="describedBy('impact')"></textarea>
          <p v-if="errors.impact" id="fd-impact-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.impact }}</p>
        </div>
      </fieldset>

      <fieldset class="mt-8 space-y-5">
        <legend class="text-xl font-semibold">The fix</legend>
        <div class="max-w-xs">
          <label for="fd-lang" class="label">Code language</label>
          <select id="fd-lang" v-model="form.lang" class="field">
            <option v-for="l in LANGS" :key="l.id" :value="l.id">{{ l.label }}</option>
          </select>
        </div>
        <div>
          <label for="fd-before" class="label">Before code <span class="font-normal text-muted">(optional)</span></label>
          <textarea id="fd-before" v-model="form.before" rows="4" class="field font-mono text-[0.875rem]" spellcheck="false"></textarea>
        </div>
        <div>
          <label for="fd-after" class="label">Suggested fix code <span class="font-normal text-muted">(optional)</span></label>
          <textarea
            id="fd-after"
            v-model="form.after"
            rows="4"
            class="field font-mono text-[0.875rem]"
            spellcheck="false"
            :aria-invalid="errors.after ? 'true' : undefined"
            :aria-describedby="describedBy('after')"
          ></textarea>
          <p v-if="errors.after" id="fd-after-error" class="mt-1 text-sm font-medium text-sev-blocker">{{ errors.after }}</p>
        </div>
        <div>
          <label for="fd-remediation" class="label">Remediation notes <span class="font-normal text-muted">(optional)</span></label>
          <textarea id="fd-remediation" v-model="form.remediation" rows="3" class="field"></textarea>
        </div>
      </fieldset>

      <div class="mt-8 flex flex-wrap gap-3">
        <button type="submit" class="btn btn-primary">{{ editing ? 'Save changes' : 'Add finding' }}</button>
        <a :href="cancelHref" class="btn btn-secondary">Cancel</a>
      </div>
    </form>
  </div>
</template>
