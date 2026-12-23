"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { DialogAnswer, DialogEntry, Dialogs } from "../../dialogs/dialogs.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * `confirm` resolves false on Cancel and Escape, `prompt` resolves `null` when dismissed, and `alert` once dismissed.
 * One shows at a time; the rest wait in order.
 */
export function useDialogs(): Dialogs {
  const { dialogs } = useDataLayer()
  return useMemo(
    () => ({ confirm: dialogs.confirm, alert: dialogs.alert, prompt: dialogs.prompt, action: dialogs.action }),
    [dialogs],
  )
}

export type DialogHost = {
  /** The dialog to draw, when this host is the one that draws (the first attached under the `DataLayer`). */
  current: DialogEntry | undefined
  settle: (id: number, answer: DialogAnswer) => void
}

/** Attaches while mounted; only the first host attached under the `DataLayer` draws. */
export function useDialogHost(): DialogHost {
  const { dialogs } = useDataLayer()
  const [token] = useState(() => ({}))
  const snapshot = useSyncExternalStore(dialogs.subscribe, dialogs.getSnapshot, dialogs.getSnapshot)
  useEffect(() => dialogs.attach(token), [dialogs, token])
  return { current: snapshot.host === token ? snapshot.current : undefined, settle: dialogs.settle }
}
