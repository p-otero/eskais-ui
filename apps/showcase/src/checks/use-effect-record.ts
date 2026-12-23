import { useEffect } from "react"

declare global {
  interface Window {
    skeletonOfEffects?: string[]
  }
}

/** Writes down each record an Effect ran for, so the check sees whether a sample's effects ever ran. */
export function useEffectRecord(record: string) {
  useEffect(() => {
    window.skeletonOfEffects = [...(window.skeletonOfEffects ?? []), record]
  }, [record])
}
