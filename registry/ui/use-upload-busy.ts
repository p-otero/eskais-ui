"use client"

import { useEffect, useEffectEvent } from "react"

/** Tells `onBusyChange` whenever `busy` changes, and `false` once unmounted, which cancels what was being sent. */
function useUploadBusy(busy: boolean, onBusyChange: ((busy: boolean) => void) | undefined) {
  const report = useEffectEvent((next: boolean) => onBusyChange?.(next))
  useEffect(() => {
    report(busy)
    return () => report(false)
  }, [busy])
}

export { useUploadBusy }
