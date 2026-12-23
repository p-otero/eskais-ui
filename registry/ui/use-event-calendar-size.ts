import { useCallback, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"

const narrowRem = 40
const phoneQuery = "(width <= 47.5rem)"

function followPhone(listener: () => void) {
  if (typeof matchMedia !== "function") return () => {}
  const query = matchMedia(phoneQuery)
  query.addEventListener("change", listener)
  return () => {
    query.removeEventListener("change", listener)
  }
}
const isPhone = () => typeof matchMedia === "function" && matchMedia(phoneQuery).matches
const isPhoneOnServer = () => false

const rootFontPx = (el: Element) => Number.parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16

/**
 * Reads a size of an element with `read` each time the browser lays it out, before it paints; `guess` until then.
 * Perf: the browser's own layout gives the size, so nothing forces one, and React renders again only when what `read`
 * returns changes: not at all after a good guess.
 */
function useMeasured<Value extends number | boolean>(
  read: (el: HTMLElement, box: DOMRectReadOnly) => Value,
  guess: Value,
) {
  const [value, setValue] = useState<Value>(guess)
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el || typeof ResizeObserver !== "function") return undefined
      let last = guess
      const observer = new ResizeObserver(([entry]) => {
        if (!entry || entry.contentRect.width === 0) return
        const next = read(el, entry.contentRect)
        if (next === last) return
        last = next
        flushSync(() => {
          setValue(() => next)
        })
      })
      observer.observe(el)
      return () => {
        observer.disconnect()
      }
    },
    [read, guess],
  )
  return [value, ref] as const
}

const isNarrow = (el: HTMLElement, { width }: DOMRectReadOnly) => width < narrowRem * rootFontPx(el)

/** Whether the calendar has a phone's width, whatever the screen's: its views change their layout. */
function useNarrowCalendar() {
  const phone = useSyncExternalStore(followPhone, isPhone, isPhoneOnServer)
  const [narrow, ref] = useMeasured(isNarrow, phone)
  return { narrow, ref }
}

export { rootFontPx, useMeasured, useNarrowCalendar }
