<script setup lang="ts">
// Shape-coded glyphs so status, severity and conformance never rely on colour alone.
export type GlyphName =
  | 'needs-review'
  | 'not-evaluated'
  | 'open'
  | 'in-remediation'
  | 'fixed-retested'
  | 'wont-fix'
  | 'blocker'
  | 'serious'
  | 'moderate'
  | 'minor'
  | 'supports'
  | 'partially-supports'
  | 'does-not-support'
  | 'not-applicable'
  | 'check'
  | 'arrow-up'
  | 'arrow-down'
  | 'sort'
  | 'chevron-right'
  | 'chevron-left'
  | 'copy'
  | 'print'
  | 'external'

defineProps<{ name: GlyphName; size?: number }>()
</script>

<template>
  <svg :width="size ?? 16" :height="size ?? 16" viewBox="0 0 16 16" aria-hidden="true" focusable="false" class="shrink-0">
    <template v-if="name === 'needs-review' || name === 'not-evaluated'">
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="2.6 2" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" />
    </template>
    <template v-else-if="name === 'open'">
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2" />
    </template>
    <template v-else-if="name === 'in-remediation'">
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
    </template>
    <template v-else-if="name === 'fixed-retested' || name === 'supports'">
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M4.8 8.2l2.2 2.2 4.2-4.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'wont-fix'">
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M4.2 11.8l7.6-7.6" stroke="currentColor" stroke-width="2" />
    </template>
    <template v-else-if="name === 'blocker'">
      <path d="M5.2 1.5h5.6l3.7 3.7v5.6l-3.7 3.7H5.2L1.5 10.8V5.2z" fill="currentColor" />
      <path d="M4.8 8h6.4" stroke="#fff" stroke-width="2" />
    </template>
    <template v-else-if="name === 'serious'">
      <path d="M8 1.8l6.6 12H1.4z" fill="currentColor" />
    </template>
    <template v-else-if="name === 'moderate'">
      <path d="M8 1.8L14.2 8 8 14.2 1.8 8z" fill="currentColor" />
    </template>
    <template v-else-if="name === 'minor'">
      <path d="M8 3.2L12.8 8 8 12.8 3.2 8z" fill="none" stroke="currentColor" stroke-width="1.8" />
    </template>
    <template v-else-if="name === 'partially-supports'">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" />
    </template>
    <template v-else-if="name === 'does-not-support'">
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" stroke="#fff" stroke-width="1.8" stroke-linecap="round" />
    </template>
    <template v-else-if="name === 'not-applicable'">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.8" />
      <path d="M5 8h6" stroke="currentColor" stroke-width="1.8" />
    </template>
    <template v-else-if="name === 'check'">
      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'arrow-up'">
      <path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'arrow-down'">
      <path d="M8 3v10M4 9l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'sort'">
      <path d="M5 6l3-3 3 3M5 10l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'chevron-right'">
      <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'chevron-left'">
      <path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>
    <template v-else-if="name === 'copy'">
      <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M3 10.5V3.5A1 1 0 0 1 4 2.5h6.5" fill="none" stroke="currentColor" stroke-width="1.5" />
    </template>
    <template v-else-if="name === 'print'">
      <path d="M4.5 6V2.5h7V6M4.5 11.5h-2v-5h11v5h-2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <path d="M4.5 9.5h7v4h-7z" fill="none" stroke="currentColor" stroke-width="1.5" />
    </template>
    <template v-else-if="name === 'external'">
      <path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5M11.5 9.5v4h-9v-9h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </template>
  </svg>
</template>
