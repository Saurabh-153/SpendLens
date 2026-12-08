// The address bar is the source of truth for where you are (?page=…&tab=…&view=…&tool=…&card=…). Every move is a
// history entry, so the browser's Back and Forward buttons walk through pages and tabs.

type Changes = Record<string, string | number | null | undefined>

/** Set or clear query parameters. `push` adds a history entry; `replace` rewrites the current one. */
export function setParams(changes: Changes, mode: 'push' | 'replace' = 'push') {
  const u = new URL(location.href)
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === undefined || v === '') u.searchParams.delete(k)
    else u.searchParams.set(k, String(v))
  }
  if (u.href === location.href) return
  if (mode === 'push') history.pushState(null, '', u)
  else history.replaceState(null, '', u)
}

export const param = (k: string) => new URLSearchParams(location.search).get(k)

export const NAVIGATE = 'spendlens:navigate'

/** Go to a page from anywhere in the app: App listens for this and shows the page the address now names. */
export function navigate(page: string, rest: Changes = {}) {
  setParams({ page, tab: null, view: null, tool: null, card: null, ...rest })
  window.dispatchEvent(new Event(NAVIGATE))
}
