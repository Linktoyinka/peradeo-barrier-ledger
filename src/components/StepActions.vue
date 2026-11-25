<script setup lang="ts">
// The action (or the blocker) for the engagement's current step, with the two dialogs that record a
// step change. Used on the Overview step card and, during the audit, on the Issues page.
import { computed, nextTick, ref } from 'vue'
import { useLedger } from '../stores/ledger'
import { blockers, DONE, MANUAL_CHECKS, openBarriers, reviewItems } from '../lib/steps'
import { formatDate } from '../lib/meta'
import { plural } from '../lib/text'
import type { ManualCheck } from '../types'

const props = defineProps<{ idPrefix: string }>()
const ledger = useLedger()
const state = computed(() => ledger.steps)
const blocked = computed(() => blockers(state.value, ledger.issues))
const open = computed(() => openBarriers(ledger.issues).length)
const review = computed(() => reviewItems(ledger.issues).length)
const id = (s: string) => `${props.idPrefix}-${s}`

/** Moves focus to a stable place after the step changes, since the button that was pressed is gone. */
async function focusSteps(message: string) {
  ledger.announce(message)
  await nextTick()
  document.getElementById('steps-heading')?.focus()
}

function explainBlocked() {
  document.getElementById(id('blocker'))?.focus()
}

// ── Mark audit complete ──
const auditDialog = ref<HTMLDialogElement | null>(null)
const checks = ref<ManualCheck[]>([])
const auditNote = ref('')
const auditError = ref('')
function openAudit() {
  if (blocked.value.length) return explainBlocked()
  auditError.value = ''
  auditDialog.value?.showModal()
}
function submitAudit() {
  auditError.value = ''
  const result = ledger.completeAudit(checks.value, auditNote.value)
  if (!result.ok) {
    auditError.value = result.error
    nextTick(() => document.getElementById(id('check-0'))?.focus())
    return
  }
  auditDialog.value?.close()
  checks.value = []
  auditNote.value = ''
  focusSteps('Audit marked complete. Step 2, compliance strategy and planning, is now current.')
}

// ── Approve remediation plan ──
const planDialog = ref<HTMLDialogElement | null>(null)
const target = ref('')
const planNote = ref('')
const planError = ref('')
const tomorrow = computed(() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})
function openPlan() {
  planError.value = ''
  planDialog.value?.showModal()
}
function submitPlan() {
  planError.value = ''
  const result = ledger.approvePlan(target.value, planNote.value)
  if (!result.ok) {
    planError.value = result.error
    nextTick(() => document.getElementById(id('target'))?.focus())
    return
  }
  planDialog.value?.close()
  focusSteps(`Remediation plan approved with a target of ${formatDate(target.value)}. Step 3, remediation, is now current.`)
}

function skip() {
  const result = ledger.skipToTesting()
  if (result.ok) focusSteps('No open barriers, so remediation was skipped. Step 4, testing, is now current.')
}

function close() {
  if (blocked.value.length) return explainBlocked()
  const result = ledger.closeEngagement()
  if (result.ok) focusSteps('Engagement closed. The conformance report and statement are now final.')
}

function reopen() {
  const result = ledger.reopenEngagement()
  if (result.ok) focusSteps('Engagement reopened. Step 4, testing, is current again.')
}
</script>

<template>
  <div class="text-sm">
    <!-- Blockers, with a way to the items that cause them -->
    <p v-if="blocked.length" :id="id('blocker')" tabindex="-1" class="mt-2 text-sev-serious">
      <span class="font-semibold">{{ state.current === 3 ? 'Waiting on:' : 'Blocked:' }}</span> {{ blocked.join('; ') }}.
      <a v-if="review && state.current !== 3" :href="'#/issues?status=needs-review'" class="font-medium">Review them</a>
      <a v-else-if="open" :href="'#/issues?status=open'" class="font-medium">See open barriers</a>
    </p>

    <div v-if="state.current === 1" class="mt-2">
      <button
        type="button"
        class="btn btn-primary min-h-10 px-3 text-sm"
        :aria-disabled="blocked.length ? 'true' : undefined"
        :class="blocked.length ? 'cursor-not-allowed opacity-60' : ''"
        :aria-describedby="blocked.length ? id('blocker') : undefined"
        @click="openAudit"
      >
        Mark audit complete
      </button>
    </div>

    <div v-else-if="state.current === 2" class="mt-2">
      <button v-if="open" type="button" class="btn btn-primary min-h-10 px-3 text-sm" @click="openPlan">Approve remediation plan</button>
      <template v-else>
        <p class="text-body">No open barriers to plan for.</p>
        <button type="button" class="btn btn-primary mt-2 min-h-10 px-3 text-sm" @click="skip">Skip to final testing</button>
      </template>
    </div>

    <p v-else-if="state.current === 3" class="mt-2 text-body">Moves to testing by itself when every barrier is fixed and retested, or marked won't fix.</p>

    <div v-else-if="state.current === 4" class="mt-2">
      <button
        type="button"
        class="btn btn-primary min-h-10 px-3 text-sm"
        :aria-disabled="blocked.length ? 'true' : undefined"
        :class="blocked.length ? 'cursor-not-allowed opacity-60' : ''"
        :aria-describedby="blocked.length ? id('blocker') : undefined"
        @click="close"
      >
        Close engagement
      </button>
    </div>

    <div v-else-if="state.current === DONE" class="mt-2">
      <p class="text-body">Closed {{ formatDate(state.closedAt ?? '') }}.</p>
      <button type="button" class="btn btn-secondary mt-2 min-h-10 px-3 text-sm" @click="reopen">Reopen</button>
    </div>

    <!-- Dialog: mark audit complete -->
    <dialog
      ref="auditDialog"
      :aria-labelledby="id('audit-title')"
      class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line-strong p-0 text-left text-[0.9375rem] shadow-xl backdrop:bg-ink/40"
    >
      <form class="p-5" novalidate @submit.prevent="submitAudit">
        <h2 :id="id('audit-title')" class="text-lg font-semibold text-ink">Mark audit complete</h2>
        <p class="mt-1 text-body">Record which manual checks were done. They appear in the conformance report as evaluation methods.</p>
        <fieldset class="mt-4" :aria-describedby="auditError ? id('audit-error') : undefined">
          <legend class="label">Manual checks done</legend>
          <ul class="mt-1 grid gap-1 sm:grid-cols-2">
            <li v-for="(c, i) in MANUAL_CHECKS" :key="c.id" class="flex items-center gap-2">
              <input :id="id(`check-${i}`)" v-model="checks" type="checkbox" :value="c.id" class="size-5 shrink-0 accent-brand" />
              <label :for="id(`check-${i}`)" class="py-1.5">{{ c.label }}</label>
            </li>
          </ul>
        </fieldset>
        <p v-if="auditError" :id="id('audit-error')" class="mt-2 text-sm font-medium text-sev-blocker">{{ auditError }}</p>
        <label :for="id('audit-note')" class="label mt-4">Note <span class="font-normal text-muted">(optional)</span></label>
        <textarea :id="id('audit-note')" v-model="auditNote" rows="2" class="field"></textarea>
        <div class="mt-5 flex flex-wrap gap-2">
          <button type="submit" class="btn btn-primary">Mark audit complete</button>
          <button type="button" class="btn btn-secondary" @click="auditDialog?.close()">Cancel</button>
        </div>
      </form>
    </dialog>

    <!-- Dialog: approve remediation plan -->
    <dialog
      ref="planDialog"
      :aria-labelledby="id('plan-title')"
      class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line-strong p-0 text-left text-[0.9375rem] shadow-xl backdrop:bg-ink/40"
    >
      <form class="p-5" novalidate @submit.prevent="submitPlan">
        <h2 :id="id('plan-title')" class="text-lg font-semibold text-ink">Approve remediation plan</h2>
        <p class="mt-1 text-body">
          The plan is the remediation order on the Overview: {{ plural(open, 'open barrier') }}, checkout and cart first, then by severity.
        </p>
        <label :for="id('target')" class="label mt-4">Target date for remediation</label>
        <input
          :id="id('target')"
          v-model="target"
          type="date"
          class="field max-w-xs"
          :min="tomorrow"
          required
          :aria-invalid="planError ? 'true' : undefined"
          :aria-describedby="planError ? id('plan-error') : undefined"
        />
        <p v-if="planError" :id="id('plan-error')" class="mt-1 text-sm font-medium text-sev-blocker">{{ planError }}</p>
        <label :for="id('plan-note')" class="label mt-4">Note <span class="font-normal text-muted">(optional)</span></label>
        <textarea :id="id('plan-note')" v-model="planNote" rows="2" class="field"></textarea>
        <div class="mt-5 flex flex-wrap gap-2">
          <button type="submit" class="btn btn-primary">Approve plan</button>
          <button type="button" class="btn btn-secondary" @click="planDialog?.close()">Cancel</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
