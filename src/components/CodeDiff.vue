<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CodeLang } from '../types'
import { diffStats, lineDiff } from '../lib/diff'
import { tokenizeLine } from '../lib/highlight'
import { useLedger } from '../stores/ledger'
import Glyph from './Glyph.vue'

const props = defineProps<{ before: string; after: string; lang: CodeLang; file: string }>()
const ledger = useLedger()

type Mode = 'diff' | 'before' | 'after'
const mode = ref<Mode>('diff')
const MODES: { id: Mode; label: string }[] = [
  { id: 'diff', label: 'Diff' },
  { id: 'before', label: 'Before' },
  { id: 'after', label: 'After' },
]

/** Scanned issues without a fix template have no After code. */
const hasAfter = computed(() => props.after.trim() !== '')
const diff = computed(() => lineDiff(props.before, props.after))
const stats = computed(() => diffStats(diff.value))
const lines = computed(() => {
  if (mode.value === 'diff' && hasAfter.value) return diff.value
  const src = mode.value === 'after' && hasAfter.value ? props.after : props.before
  return src.split('\n').map((text, i) => ({ kind: 'same' as const, text, oldNo: i + 1, newNo: i + 1 }))
})

const LANG_LABEL: Record<CodeLang, string> = { html: 'HTML', css: 'CSS', php: 'PHP', js: 'JavaScript' }

async function copyAfter() {
  try {
    await navigator.clipboard.writeText(props.after)
    ledger.announce('Fixed code copied to the clipboard.')
  } catch {
    ledger.announce('Copy failed. Select the code and copy it manually.')
  }
}
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-line-strong">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line-strong bg-surface px-3 py-2">
      <p class="text-sm text-body">
        <span class="font-semibold text-ink">{{ LANG_LABEL[lang] }}</span>
        <span class="text-muted"> · {{ file }}</span>
        <span v-if="hasAfter" class="block text-muted sm:inline"><span class="hidden sm:inline"> · </span>{{ stats.added }} lines added, {{ stats.removed }} removed</span>
      </p>
      <div v-if="hasAfter" class="flex items-center gap-2">
        <div role="group" aria-label="Code view" class="inline-flex rounded-md border border-line-strong bg-white p-0.5">
          <button
            v-for="m in MODES"
            :key="m.id"
            type="button"
            :aria-pressed="mode === m.id"
            class="min-h-9 min-w-14 rounded px-2.5 text-sm font-medium"
            :class="mode === m.id ? 'bg-brand text-white' : 'text-body hover:bg-brand-50'"
            @click="mode = m.id"
          >
            {{ m.label }}
          </button>
        </div>
        <button type="button" class="btn btn-quiet min-h-10 text-sm" @click="copyAfter">
          <Glyph name="copy" :size="14" /> Copy fix
        </button>
      </div>
    </div>
    <p v-if="!hasAfter" class="border-b border-line bg-surface px-3 py-2 text-sm text-body">
      No automatic fix; see remediation notes. The code below is the flagged element as it is now.
    </p>
    <pre
      class="m-0 bg-white py-2 font-mono text-[0.8125rem] leading-6"
    ><code class="block"><span
        v-for="(line, i) in lines"
        :key="`${mode}-${i}`"
        class="grid grid-cols-[2.25rem_2.25rem_1.25rem_minmax(0,1fr)] pr-3"
        :class="{ 'bg-del-bg': line.kind === 'removed', 'bg-add-bg': line.kind === 'added' }"
      ><span class="select-none pr-2 text-right text-muted" aria-hidden="true">{{ mode === 'after' ? '' : line.oldNo ?? '' }}</span><span class="select-none pr-2 text-right text-muted" aria-hidden="true">{{ mode === 'before' ? '' : line.newNo ?? '' }}</span><span
          class="select-none text-center font-bold"
          :class="{ 'text-del-ink': line.kind === 'removed', 'text-add-ink': line.kind === 'added' }"
          aria-hidden="true"
        >{{ line.kind === 'removed' ? '−' : line.kind === 'added' ? '+' : '' }}</span><span class="code-line"><span v-if="line.kind !== 'same'" class="sr-only">{{ line.kind === 'removed' ? 'Removed: ' : 'Added: ' }}</span><span
            v-for="(tok, j) in tokenizeLine(line.text, lang)"
            :key="j"
            :class="tok.t ? `tok-${tok.t}` : ''"
          >{{ tok.text }}</span>{{ line.text === '' ? ' ' : '' }}</span></span></code></pre>
  </div>
</template>
