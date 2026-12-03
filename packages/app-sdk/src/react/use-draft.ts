"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { defineDraft, type Draft, type DraftOptions, type DraftSnapshot } from "../draft.ts"
import { useDataLayer } from "./data-layer.tsx"

/**
 * A draft for the component's life: it looks for a stored one on mount, and while it has unsaved changes asks before
 * the router leaves (with `ask`) and before the tab closes.
 */
export function useDraft<V>(options: DraftOptions | undefined): {
  draft: Draft<V> | undefined
  snapshot: DraftSnapshot
} {
  const { router } = useDataLayer()
  const [draft] = useState(() => (options ? defineDraft<V>(options) : undefined))
  const snapshot = useSyncExternalStore(
    (listener) => draft?.subscribe(listener) ?? (() => {}),
    () => draft?.getSnapshot() ?? idle,
    () => draft?.getSnapshot() ?? idle,
  )
  useEffect(() => {
    if (!draft) return undefined
    void draft.load()
    return draft.guard(router)
  }, [draft, router])
  return { draft, snapshot }
}

const idle: DraftSnapshot = { dirty: false, stored: undefined }
