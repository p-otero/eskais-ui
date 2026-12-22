"use client"

import { useEffect, useMemo, useState, useSyncExternalStore, type ChangeEvent } from "react"

import type { DataLabels } from "../../core/data-labels.ts"
import type { Dialogs } from "../../dialogs/dialogs.ts"
import {
  DraftRestore,
  DraftStatus,
  type Draft,
  type DraftOptions,
  type DraftSnapshot,
  type StoredDraft,
} from "../../draft/draft.ts"
import { tenantOf } from "../../session/scope.ts"
import { isRecord, isString } from "../../core/guards.ts"
import { useDataLayer } from "../data-layer.tsx"
import { tenantDraft } from "../draft-controller.ts"
import { dataLabelsOf } from "../../i18n/labels.ts"

/** Resolves true to leave. Asks through `useDialogs`, or the browser's `confirm` without a dialog host. */
export function leaveConfirm(dialogs: Dialogs, labels: DataLabels): () => Promise<boolean> {
  return () =>
    dialogs
      .confirm({
        title: labels.unsavedChanges,
        confirmLabel: labels.discard,
        cancelLabel: labels.keepEditing,
        tone: "destructive",
      })
      .catch(() => globalThis.confirm(labels.unsavedChanges))
}

/** The props of a text field that writes into the draft: an `Input` or a `Textarea`. */
export type DraftFieldProps = {
  value: string
  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  onBlur: () => void
}

type TextKey<V> = { [K in keyof V]: V[K] extends string ? K : never }[keyof V] & string

export type DraftState<V, Value = Partial<V> | undefined> = DraftSnapshot & {
  draft: Draft<V> | undefined
  /** With `restore: DraftRestore.auto`, the draft a previous visit stored, put back as it loaded. */
  restored: StoredDraft<V> | undefined
  /**
   * The last `change`, or the draft put back with `DraftRestore.auto`, else the initial values `useDraft` was given:
   * a `Partial` without them, since `bind` fills one field at a time.
   */
  value: Value
  /** Keeps the values as `value` and in the draft, which saves them on the next `flush` or `flushOn` event. */
  change: (values: NonNullable<Value>) => void
  /**
   * A text field's props for the draft (`bind()` when the draft is a string, `bind("text")` for one of its text
   * fields): the value, `change` on each keystroke and `flush` when the field loses focus.
   */
  bind: (...key: V extends string ? [] : [key: TextKey<V>]) => DraftFieldProps
}

/**
 * Loads what a previous visit stored, guards the tab (and, with `guard`, in-app navigation through the `DataLayer`'s
 * router) and saves at once on each `flushOn` event.
 */
export function useDraft<V>(options: DraftOptions | undefined, initial: V): DraftState<V, V>
export function useDraft<V>(options: DraftOptions | undefined): DraftState<V>
export function useDraft(options: DraftOptions | undefined, initial?: unknown): DraftState<unknown, unknown> {
  const { router, session, dialogs, locale } = useDataLayer()
  const labels = dataLabelsOf(locale)
  const tenant = tenantOf(session)
  const [drafts] = useState(() => new Map<string, Draft<unknown>>())
  const [given] = useState(() => options)
  const own = useMemo(() => {
    if (!given) return undefined
    const scope = tenant ?? ""
    let draft = drafts.get(scope)
    if (!draft) {
      draft = tenantDraft<unknown>(given, tenant)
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
  const [restored, setRestored] = useState<StoredDraft<unknown> | undefined>(undefined)
  const auto = own?.options.restore === DraftRestore.auto
  useEffect(() => {
    if (!draft) return undefined
    let live = true
    void draft.load().then((stored) => {
      if (live && stored && auto) setRestored(draft.restore())
    })
    return () => {
      live = false
    }
  }, [draft, auto])
  useEffect(() => draft?.attach({ router, session, ask }), [draft, router, session, ask])
  const [typed, setTyped] = useState<{ values: unknown } | undefined>(undefined)
  const value = typed === undefined ? (restored?.values ?? initial) : typed.values
  const change = (values: unknown) => {
    setTyped({ values })
    draft?.change(values)
  }
  const bind = (...key: [] | [string]): DraftFieldProps => {
    const field = key[0]
    return {
      value: textIn(value, field),
      onChange: (event) => {
        change(withText(value, field, event.target.value))
      },
      onBlur: () => {
        void draft?.flush()
      },
    }
  }
  return { ...snapshot, draft, restored, value, change, bind }
}

function textIn(value: unknown, key: string | undefined): string {
  const text = key === undefined ? value : isRecord(value) ? value[key] : undefined
  return isString(text) ? text : ""
}

function withText(value: unknown, key: string | undefined, text: string): unknown {
  return key === undefined ? text : { ...(isRecord(value) ? value : {}), [key]: text }
}

const idle: DraftSnapshot = { dirty: false, stored: undefined, status: DraftStatus.idle, error: undefined }
