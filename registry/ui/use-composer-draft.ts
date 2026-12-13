"use client"

import { useEffect, useEffectEvent, useLayoutEffect } from "react"

/**
 * Reports the field's text once more when the page hides and when the composer unmounts, if it differs from what
 * `report` last saw: a dictation or autocorrection that lands without an input event still reaches the draft.
 */
function useComposerDraft(read: () => string | undefined, reported: () => string, report: (text: string) => void) {
  const flush = useEffectEvent(() => {
    const text = read()
    if (text !== undefined && text !== reported()) report(text)
  })

  useEffect(() => {
    const onHide = () => {
      flush()
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("pagehide", onHide)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", onHide)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [])

  useLayoutEffect(
    () => () => {
      flush()
    },
    [],
  )
}

export { useComposerDraft }
