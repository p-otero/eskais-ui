"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { DataLabels } from "../../core/data-labels.ts"
import type { Dialogs } from "../../dialogs/dialogs.ts"
import { defineDraft, DraftStatus, type Draft, type DraftOptions, type DraftSnapshot } from "../../draft/draft.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * The question before unsaved changes are lost, through `useDialogs` in the `DataLayer`'s words: true leaves. Without
 * a dialog host it asks the browser's `confirm` with the same words.
 */
export function leaveConfirm(dialogs: Dialogs, labels: DataLabels): () => Promise<boolean> {
  return () =>
    dialogs
      .confirm({
        title: labels.unsavedChanges,
        confirmLabel: labels.discard,
        cancelLabel: labels.keepEditing,
        destructive: true,
      })
      .catch(() => globalThis.confirm(labels.unsavedChanges))
}

/**
 * A draft for a form: it loads what a previous visit kept, guards the tab (and, with `guard`, in-app navigation
 * through the `DataLayer`'s router with its confirm dialog) and saves at once on each `flushOn` event.
 */
export function useDraft<V>(options: DraftOptions | undefined): {
  draft: Draft<V> | undefined
  snapshot: DraftSnapshot
} {
  const { router, session, dialogs, labels } = useDataLayer()
  const [own] = useState(() => (options ? { draft: defineDraft<V>(options), options } : undefined))
  const draft = own?.draft
  const snapshot = useSyncExternalStore(
    (listener) => draft?.subscribe(listener) ?? (() => {}),
    () => draft?.getSnapshot() ?? idle,
    () => draft?.getSnapshot() ?? idle,
  )
  const ask = useMemo(
    () => own?.options.ask ?? (own?.options.guard === true ? leaveConfirm(dialogs, labels) : undefined),
    [own, dialogs, labels],
  )
  useEffect(() => {
    if (!draft) return undefined
    void draft.load()
    return undefined
  }, [draft])
  useEffect(() => draft?.guard(router, ask), [draft, router, ask])
  useEffect(() => draft?.watch({ router, session }), [draft, router, session])
  return { draft, snapshot }
}

const idle: DraftSnapshot = { dirty: false, stored: undefined, status: DraftStatus.idle, error: undefined }
