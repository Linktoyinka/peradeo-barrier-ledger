import { reactive } from 'vue'
import { buildHash, parseHash, type Route } from './lib/route'

export const route = reactive<Route>(parseHash(window.location.hash))

window.addEventListener('hashchange', () => {
  const next = parseHash(window.location.hash)
  route.name = next.name
  route.id = next.id
  route.query = next.query
})

/** Updates the query of the current view without adding a history entry or moving focus. */
export function replaceQuery(path: string, query: Record<string, string>): void {
  const hash = buildHash(path, query)
  if (hash !== window.location.hash) window.history.replaceState(null, '', hash)
  route.query = query
}

export { buildHash }
