"use client"

import type { createCommandController } from "@ui-sdk/react/command"
import { useLayoutEffect, useRef } from "react"

/**
 * Hands a palette what was typed before its list had loaded: the text, and the focus the field that held it had. Give
 * the input the returned ref; `typed` is `undefined` when the palette didn't wait.
 */
function useTypedAhead(controller: ReturnType<typeof createCommandController>, typed: string | undefined) {
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef(typed)
  useLayoutEffect(() => {
    const text = pending.current
    pending.current = undefined
    if (text === undefined || !input.current) return
    const { activeElement, body } = input.current.ownerDocument
    if (activeElement === null || activeElement === body) input.current.focus()
    if (text !== controller.getQuery()) controller.setQuery(text)
  }, [controller])
  return input
}

export { useTypedAhead }
