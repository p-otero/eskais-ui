"use client"

import { announce } from "@ui-sdk/core"
import { useEffect, useEffectEvent, useRef } from "react"

/**
 * Announces once each time `key` changes, and on mount when `onMount` says so; the message is read when it's said,
 * so it can come from the rendered text. A remount with the same key in Strict Mode says nothing twice.
 */
function useAnnounceChange(
  key: string,
  message: () => string | undefined,
  { onMount = false, assertive = false }: { onMount?: boolean; assertive?: boolean } = {},
) {
  const said = useRef<string | null>(null)
  const say = useEffectEvent(() => {
    const text = message()?.replace(/\s+/g, " ").trim()
    if (text) announce(text, assertive ? { priority: "assertive" } : undefined)
  })

  useEffect(() => {
    const previous = said.current
    said.current = key
    if (previous === key || (previous === null && !onMount)) return
    say()
  }, [key, onMount])
}

export { useAnnounceChange }
