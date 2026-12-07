"use client"

import { useEffect, useEffectEvent } from "react"

/** Tells `onChange` when the browser goes offline or comes back, and on mount when it starts offline. */
function useNetworkStatus(onChange: (online: boolean) => void) {
  const report = useEffectEvent(onChange)

  useEffect(() => {
    const online = () => {
      report(true)
    }
    const offline = () => {
      report(false)
    }
    if (!navigator.onLine) report(false)
    window.addEventListener("online", online)
    window.addEventListener("offline", offline)
    return () => {
      window.removeEventListener("online", online)
      window.removeEventListener("offline", offline)
    }
  }, [])
}

export { useNetworkStatus }
