<script setup lang="ts">
import { computed } from 'vue'
import type { Severity, Status } from '../types'
import { SEVERITY_LABEL, STATUS_LABEL } from '../lib/meta'
import Glyph from './Glyph.vue'

const props = defineProps<{ status?: Status; severity?: Severity }>()

const COLOR: Record<string, string> = {
  'needs-review': 'text-st-open',
  'not-a-barrier': 'text-st-wont',
  open: 'text-st-open',
  'in-remediation': 'text-st-progress',
  'fixed-retested': 'text-st-fixed',
  'wont-fix': 'text-st-wont',
  blocker: 'text-sev-blocker',
  serious: 'text-sev-serious',
  moderate: 'text-sev-moderate',
  minor: 'text-sev-minor',
}

const key = computed(() => (props.status ?? props.severity)!)
const label = computed(() => (props.status ? STATUS_LABEL[props.status] : SEVERITY_LABEL[props.severity!]))
</script>

<template>
  <span class="inline-flex items-center gap-1.5 whitespace-nowrap" :class="COLOR[key]">
    <Glyph :name="key" :size="14" />
    <span :class="severity === 'blocker' ? 'font-semibold' : ''">{{ label }}</span>
  </span>
</template>
