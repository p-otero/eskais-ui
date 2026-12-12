"use client"

import { useEffect, useEffectEvent } from "react"

/** Tells `onPendingChange` whenever `busy` changes, and `false` once unmounted, which cancels what was being sent. */
function useUploadBusy(busy: boolean, onPendingChange: ((busy: boolean) => void) | undefined) {
  const report = useEffectEvent((next: boolean) => onPendingChange?.(next))
  useEffect(() => {
    report(busy)
    return () => report(false)
  }, [busy])
}

export { useUploadBusy }
