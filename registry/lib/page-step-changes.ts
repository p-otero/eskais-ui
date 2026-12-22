import { isElementOf } from "@/lib/narrow"
import { isOffLimits } from "@/lib/page-step-dom"

const quietTime = 80

const watchedAttributes = [
  "inert",
  "hidden",
  "open",
  "aria-checked",
  "aria-selected",
  "data-checked",
  "data-open",
  "aria-label",
  "disabled",
]

type WaitOptions = { timeout: number; every?: number; signal?: AbortSignal | undefined }

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", end)
      resolve()
    }
    const timer = setTimeout(end, ms)
    signal?.addEventListener("abort", end)
  })
}

/** Reads until `accept` takes the answer, and returns the last one either way. */
async function until<T>(
  read: () => T | Promise<T>,
  accept: (value: T) => boolean,
  { timeout, every = 50, signal }: WaitOptions,
): Promise<T> {
  const end = performance.now() + timeout
  for (;;) {
    signal?.throwIfAborted()
    // oxlint-disable-next-line no-await-in-loop -- each look at the page waits for the one before
    const value = await read()
    if (accept(value) || performance.now() >= end) return value
    // oxlint-disable-next-line no-await-in-loop -- the page needs the time between two looks
    await pause(every, signal)
  }
}

function isOfPage(target: EventTarget | null) {
  const element = isElementOf(target, "Element") ? target : target instanceof Node ? target.parentElement : null
  return element !== null && !isOffLimits(element)
}

type PageChangeOptions = {
  /** Whether a value typed into a field, with nothing else changed, calls back. */
  whenTyped?: boolean
}

type Listener = { call: () => void; whenTyped: boolean }

const listeners = new Set<Listener>()
let stopWatching: (() => void) | undefined

function startWatching() {
  let timer: ReturnType<typeof setTimeout> | undefined
  let hasPageChanged = false
  const settle = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const wasOnlyTyped = !hasPageChanged
      hasPageChanged = false
      for (const { call, whenTyped } of listeners) if (whenTyped || !wasOnlyTyped) call()
    }, quietTime)
  }
  const observer = new MutationObserver((records) => {
    if (!records.some(({ target }) => isOfPage(target))) return
    hasPageChanged = true
    settle()
  })
  const typed = ({ target }: Event) => {
    if (isOfPage(target)) settle()
  }
  document.addEventListener("input", typed, true)
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: watchedAttributes,
  })
  return () => {
    clearTimeout(timer)
    observer.disconnect()
    document.removeEventListener("input", typed, true)
  }
}

/** Calls back once the page has changed and settled, leaving out what changes inside an assistant. */
function onPageChange(listener: () => void, { whenTyped = true }: PageChangeOptions = {}) {
  const own: Listener = {
    call: () => {
      listener()
    },
    whenTyped,
  }
  listeners.add(own)
  stopWatching ??= startWatching()
  return () => {
    listeners.delete(own)
    if (listeners.size > 0) return
    stopWatching?.()
    stopWatching = undefined
  }
}

/** Something read from the page, as a store that changes only when what it says does. */
function pageReading<T>(read: () => T) {
  let last: { value: T; text: string } | null = null
  return {
    subscribe: (listener: () => void) => onPageChange(listener),
    get: (): T => {
      const value = read()
      const text = JSON.stringify(value)
      if (last?.text !== text) last = { value, text }
      return last.value
    },
  }
}

export { onPageChange, pageReading, pause, until }
export type { PageChangeOptions }
