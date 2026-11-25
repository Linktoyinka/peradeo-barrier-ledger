import { watchEffect } from 'vue'

export function usePageTitle(get: () => string): void {
  watchEffect(() => {
    document.title = `${get()} | Barrier Ledger | Peradeo`
  })
}
