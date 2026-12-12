"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { DataLabels } from "../../core/data-labels.ts"
import type { Dialogs } from "../../dialogs/dialogs.ts"
import { defineDraft, DraftStatus, type Draft, type DraftOptions, type DraftSnapshot } from "../../draft/draft.ts"
import { isString } from "../../core/guards.ts"
import { tenantOf } from "../../session/scope.ts"
import { tenantKey } from "../../tenant/tenant.ts"
import { useDataLayer } from "../data-layer.tsx"

/** Resolves true to leave. Asks through `useDialogs`, or the browser's `confirm` without a dialog host. */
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

export type DraftState<V> = DraftSnapshot & {
  draft: Draft<V> | undefined
  /** @deprecated Read the fields beside it. */
  snapshot: DraftSnapshot
}

/**
 * Loads what a previous visit stored, guards the tab (and, with `guard`, in-app navigation through the `DataLayer`'s
 * router) and saves at once on each `flushOn` event.
 */
export function useDraft<V>(options: DraftOptions | undefined): DraftState<V> {
  const { router, session, dialogs, labels } = useDataLayer()
  const tenant = tenantOf(session)
  const [drafts] = useState(() => new Map<string, Draft<V>>())
  const [given] = useState(() => options)
  const own = useMemo(() => {
    if (!given) return undefined
    const scope = tenant ?? ""
    let draft = drafts.get(scope)
    if (!draft) {
      const base = given.key
      // Security: each tenant keeps its own draft, so a switch never offers another tenant's unsaved values.
      const key = tenant === undefined ? base : () => tenantKey(isString(base) ? base : base(), { tenant })
      draft = defineDraft<V>({ ...given, key })
      drafts.set(scope, draft)
    }
    return { draft, options: given }
  }, [given, drafts, tenant])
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
  useEffect(() => draft?.attach({ router, session, ask }), [draft, router, session, ask])
  return { ...snapshot, draft, snapshot }
}

const idle: DraftSnapshot = { dirty: false, stored: undefined, status: DraftStatus.idle, error: undefined }
