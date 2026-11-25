<script setup lang="ts">
import { computed, reactive } from 'vue'
import { useLedger } from '../stores/ledger'
import { JURISDICTION_LABEL, generateStatement, statementPlainText, type Jurisdiction, type StatementInput } from '../lib/statement'
import { usePageTitle } from '../lib/title'
import { formatDateLong } from '../lib/meta'
import Glyph from '../components/Glyph.vue'

usePageTitle(() => 'Accessibility statement')

const ledger = useLedger()
const engagement = computed(() => ledger.engagement)
// Sample contact details only for the sample; a scanned site starts blank.
const input = reactive<StatementInput>({
  organisation: engagement.value.client,
  jurisdiction: 'saskatchewan',
  email: ledger.isSample ? 'access@halcyonlug.example' : '',
  phone: ledger.isSample ? '1-306-555-0148' : '',
  responseDays: 5,
  date: engagement.value.reportDate,
})

const statement = computed(() => generateStatement(input, ledger.issues, engagement.value))
const JURISDICTIONS = Object.keys(JURISDICTION_LABEL) as Jurisdiction[]
const JURISDICTION_HINT: Record<Jurisdiction, string> = {
  saskatchewan: 'In force since December 3, 2023. No web standard set yet.',
  canada: 'Federally regulated organizations.',
  aoda: 'Ontario: WCAG 2.0 AA for 50+ employees.',
}

function printPage() {
  window.print()
}

async function copyStatement() {
  try {
    await navigator.clipboard.writeText(statementPlainText(statement.value))
    ledger.announce('Statement copied to the clipboard as plain text.')
  } catch {
    ledger.announce('Copy failed. Your browser blocked clipboard access.')
  }
}
</script>

<template>
  <div class="wrap pt-8 md:pt-10">
    <div class="no-print max-w-3xl">
      <p class="font-medium" :class="ledger.isClosed ? 'text-st-fixed' : 'text-brand-700'">
        {{ ledger.isClosed ? `Final, ${formatDateLong(ledger.steps.closedAt ?? '')}` : 'Draft for review' }}
      </p>
      <h1 tabindex="-1" class="mt-1 text-3xl font-bold tracking-tight text-brand">Accessibility statement</h1>
      <p class="mt-1 text-body">
        {{ ledger.isClosed ? 'The public statement for the closed engagement' : 'A draft public statement' }}, built from the issue log. Known limitations come from every barrier that is not yet fixed and retested.
      </p>
    </div>

    <div class="mt-8 grid gap-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-14">
      <form class="no-print space-y-5" @submit.prevent>
        <div>
          <label for="st-org" class="label">Organization name</label>
          <input id="st-org" v-model="input.organisation" type="text" class="field" autocomplete="organization" />
        </div>

        <fieldset>
          <legend class="label">Jurisdiction</legend>
          <div class="mt-1 space-y-1">
            <label v-for="j in JURISDICTIONS" :key="j" class="flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-brand-50">
              <input v-model="input.jurisdiction" type="radio" name="jurisdiction" :value="j" class="mt-1 size-[18px] shrink-0 accent-brand" />
              <span>
                <span class="block font-medium text-ink">{{ JURISDICTION_LABEL[j] }}</span>
                <span class="block text-sm text-muted">{{ JURISDICTION_HINT[j] }}</span>
              </span>
            </label>
          </div>
        </fieldset>

        <div>
          <label for="st-email" class="label">Contact email</label>
          <input id="st-email" v-model="input.email" type="email" class="field" autocomplete="email" />
        </div>
        <div>
          <label for="st-phone" class="label">Contact phone</label>
          <input id="st-phone" v-model="input.phone" type="tel" class="field" autocomplete="tel" />
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label for="st-days" class="label">Reply within</label>
            <select id="st-days" v-model.number="input.responseDays" class="field">
              <option :value="2">2 business days</option>
              <option :value="5">5 business days</option>
              <option :value="10">10 business days</option>
            </select>
          </div>
          <div>
            <label for="st-date" class="label">Statement date</label>
            <input id="st-date" v-model="input.date" type="date" class="field" required />
          </div>
        </div>
        <p class="text-sm text-muted">This draft is a starting point, not legal advice. Check which law applies to your organization.</p>
      </form>

      <div class="min-w-0">
        <div class="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-lg font-semibold">Preview</h2>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-secondary" @click="copyStatement"><Glyph name="copy" /> Copy as text</button>
            <button type="button" class="btn btn-secondary" @click="printPage"><Glyph name="print" /> Print</button>
          </div>
        </div>
        <article class="topline p-5 md:p-8" aria-labelledby="statement-title">
          <h2 id="statement-title" class="text-2xl font-bold tracking-tight text-ink">{{ statement.title }}</h2>
          <section v-for="sec in statement.sections" :key="sec.heading" class="mt-6">
            <h3 class="text-base font-semibold text-ink">{{ sec.heading }}</h3>
            <p v-for="(p, i) in sec.paragraphs" :key="i" class="mt-2 max-w-[68ch]">{{ p }}</p>
            <div v-for="g in sec.list ?? []" :key="g.group" class="mt-3">
              <h4 class="font-medium text-ink">{{ g.group }}</h4>
              <ul class="mt-1 list-disc space-y-1 pl-5 marker:text-muted">
                <li v-for="(item, i) in g.items" :key="i" class="max-w-[68ch]">{{ item }}</li>
              </ul>
            </div>
          </section>
        </article>
      </div>
    </div>
    <p class="print-only mt-8 hidden text-sm text-muted">Concept by Abdullahi Afolabi. Sample data. Not affiliated with Peradeo Technologies Inc.</p>
  </div>
</template>
