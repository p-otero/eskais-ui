"use client"

import { useEffect, useRef } from "react"

const reachable =
  ':is(input:not([type="hidden"]), select, textarea, button, a[href], [tabindex]):not(:disabled, [tabindex="-1"], [aria-hidden="true"], [inert], [aria-hidden="true"] *, [inert] *)'

/**
 * Give the ref to what stands in for a form's fields while they load, with a key of its own. A dialog that opens
 * meanwhile focuses the first control it has, its Cancel; the focus moves to the first field as the fields arrive,
 * unless the person has pressed something, or the dialog itself has the focus, as after a touch.
 */
function useFirstFieldOnArrival(waiting: boolean) {
  const standIn = useRef<HTMLDivElement>(null)
  const isOpening = useRef<boolean>(null)
  useEffect(() => {
    const pending = standIn.current
    const dialog = pending?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]')
    if (!waiting || !pending || !dialog) return undefined
    if (isOpening.current === null) isOpening.current = !dialog.contains(document.activeElement)
    let isTouched = false
    const touch = () => {
      isTouched = true
    }
    dialog.addEventListener("keydown", touch)
    dialog.addEventListener("pointerdown", touch)
    return () => {
      dialog.removeEventListener("keydown", touch)
      dialog.removeEventListener("pointerdown", touch)
      if (pending.isConnected) return
      const wasOpening = isOpening.current
      isOpening.current = null
      const focused = document.activeElement
      if (!wasOpening || isTouched || focused === dialog || !dialog.contains(focused)) return
      const first = dialog.querySelector<HTMLElement>(reachable)
      if (first === null || first === focused) return
      first.focus()
      if (first instanceof HTMLInputElement) first.select()
    }
  }, [waiting])
  return standIn
}

export { useFirstFieldOnArrival }
