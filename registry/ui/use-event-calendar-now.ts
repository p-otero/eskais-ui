import { useSyncExternalStore } from "react"

const minuteMs = 60_000
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined

const minuteNow = () => Math.floor(Date.now() / minuteMs) * minuteMs

function tick() {
  timer = setTimeout(tick, minuteMs - (Date.now() % minuteMs) + 20)
  for (const listener of listeners) listener()
}

// Perf: one timer for every calendar on the page, on the minute.
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (timer === undefined) timer = setTimeout(tick, minuteMs - (Date.now() % minuteMs) + 20)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    clearTimeout(timer)
    timer = undefined
  }
}

const neverChanges = () => () => {}
const unknown = () => null

/** The current minute, or `fixed`; `null` on the server and while hydrating, which can't know it. */
function useCalendarNow(fixed: number | undefined): number | null {
  const current = useSyncExternalStore(fixed === undefined ? subscribe : neverChanges, minuteNow, unknown)
  return fixed ?? current
}

export { useCalendarNow }
