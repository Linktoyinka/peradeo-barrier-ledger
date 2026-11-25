<script setup lang="ts">
import { usePageTitle } from '../lib/title'

usePageTitle(() => 'About this build')

// Only results that were actually run are listed here. Updated by hand after each verification pass.
const checks = [
  {
    name: 'axe-core 4.14',
    result: '0 violations',
    detail:
      'Run with the WCAG 2.0, 2.1 and 2.2 A and AA rule sets plus best practices, on every view (overview, issues with and without filters, an empty result, two issue pages, the report, the statement, this page and the not-found page) at 1440, 375 and 320 px wide. 30 page checks in total.',
  },
  {
    name: 'Keyboard-only pass (scripted)',
    result: 'All controls reachable',
    detail:
      'A headless browser pressed Tab through every view and checked that each stop shows a 3 px focus outline and is not covered by anything. It also checked the skip link, focus moving to the heading on each view change, and changing a status and recording a retest without a mouse.',
  },
  {
    name: 'Lighthouse 12, mobile',
    result: 'Accessibility 100',
    detail: 'Run against the production build on the overview, issues, issue detail and report views. Best Practices was also 100.',
  },
  {
    name: 'Reflow',
    result: 'No sideways scrolling at 320 px',
    detail: 'Checked on every view at 320 px wide. The issues table scrolls inside its own labelled region, which WCAG allows for data tables.',
  },
  {
    name: 'Unit tests (Vitest)',
    result: '29 passing',
    detail: 'Conformance calculation, filters, sorting, URL sync, progress rollups, the retest workflow, the code diff and the statement generator.',
  },
]
const notDone = [
  'No one has yet used this app with NVDA, JAWS, VoiceOver or TalkBack. The structure is built for them, but a real screen reader pass is the next step.',
  'Windows high contrast mode and 200% text-only zoom have not been checked by hand.',
]
</script>

<template>
  <div class="wrap max-w-3xl pt-8 md:pt-10">
    <h1 tabindex="-1" class="text-3xl font-bold tracking-tight text-brand">About this build</h1>
    <p class="mt-2 text-lg text-body">
      An accessibility workspace should pass the standard it reports on. Barrier Ledger targets WCAG 2.2 Level AA, and this page lists how that was checked.
    </p>

    <section aria-labelledby="tested-heading" class="mt-8">
      <h2 id="tested-heading" class="text-xl font-semibold">How this app was tested</h2>
      <ul class="mt-4 divide-y divide-line border-y border-line">
        <li v-for="c in checks" :key="c.name" class="py-4">
          <h3 class="font-semibold text-ink">{{ c.name }}: <span class="text-st-fixed">{{ c.result }}</span></h3>
          <p class="mt-1 text-[0.9375rem] text-body">{{ c.detail }}</p>
        </li>
      </ul>
    </section>

    <section aria-labelledby="notdone-heading" class="mt-8">
      <h2 id="notdone-heading" class="text-xl font-semibold">Not yet tested</h2>
      <ul class="mt-3 list-disc space-y-1 pl-5 text-body">
        <li v-for="n in notDone" :key="n">{{ n }}</li>
      </ul>
    </section>

    <section aria-labelledby="built-heading" class="mt-8">
      <h2 id="built-heading" class="text-xl font-semibold">How it is built</h2>
      <ul class="mt-3 list-disc space-y-1 pl-5 text-body">
        <li>Vue 3 with the Composition API, Pinia, TypeScript and Tailwind CSS, built with Vite.</li>
        <li>Native HTML first: real tables with captions, scoped headers and aria-sort; native selects, radios and buttons; one polite live region for result counts and status changes.</li>
        <li>Focus moves to the page heading on every view change. The focus ring is 3 px and nothing sticky can cover it.</li>
        <li>Status, severity and conformance each use a distinct shape as well as colour. Reduced-motion preferences are respected.</li>
        <li>The conformance report, progress and statement are calculated from the issue log, and covered by unit tests.</li>
      </ul>
    </section>
  </div>
</template>
