"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { defineDraft, type Draft, type DraftOptions, type DraftSnapshot } from "../../draft/draft.ts"
import { useDataLayer } from "../data-layer.tsx"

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
