<script setup lang="ts">
import { usePageTitle } from '../lib/title'
usePageTitle(() => 'Page not found')
</script>

<template>
  <div class="wrap pt-10">
    <h1 tabindex="-1" class="text-3xl font-bold tracking-tight text-brand">Page not found</h1>
    <p class="mt-2 text-body">That view or issue does not exist in this engagement.</p>
    <p class="mt-4 flex flex-wrap gap-3">
      <a href="#/" class="btn btn-primary">Go to the overview</a>
      <a href="#/issues" class="btn btn-secondary">See all issues</a>
    </p>
  </div>
</template>
