import { configure } from "@testing-library/react"
import { afterEach, vi } from "vitest"

// oxlint-disable-next-line import/no-unassigned-import -- the repository's own test setup: jest-dom matchers and cleanup
import "../../../test/setup.ts"

// Spec: every state of every app runs in one Vitest run, so a first load can wait over the default second for a worker.
configure({ asyncUtilTimeout: 5000 })

// Workaround: jsdom has no `matchMedia`; a browser always answers it, here with a light, wide screen.
window.matchMedia ??= (query: string) =>
  Object.assign(new EventTarget(), {
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
  }) as unknown as MediaQueryList

// Spec: each test starts at the app's root path with empty browser storage and the real `fetch`, as a new tab would.
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.localStorage.clear()
  window.history.replaceState(null, "", "/")
  document.documentElement.className = ""
  for (const name of document.documentElement.getAttributeNames())
    if (name.startsWith("data-")) document.documentElement.removeAttribute(name)
})
