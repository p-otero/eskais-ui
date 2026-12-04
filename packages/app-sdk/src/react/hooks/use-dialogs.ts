"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { DialogAnswer, DialogEntry, Dialogs } from "../../dialogs/dialogs.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * Promise-based dialogs in the `DataLayer`'s language: `await dialogs.confirm({ title, destructive: true })` is true
 * when confirmed and false when cancelled or dismissed with Escape, `prompt` gives the text or `null`, `alert` waits
 * for OK. One shows at a time; the rest wait in order. An `NavDialogs` (from the blocks) draws them.
 */
export function useDialogs(): Dialogs {
  const { dialogs } = useDataLayer()
  return useMemo(() => ({ confirm: dialogs.confirm, alert: dialogs.alert, prompt: dialogs.prompt }), [dialogs])
}

export type DialogHost = {
  /** The dialog to draw, when this host is the one that draws (the first attached under the `DataLayer`). */
  current: DialogEntry | undefined
  settle(id: number, answer: DialogAnswer): void
}

/** For the component that draws `useDialogs`' dialogs: it attaches while mounted. */
export function useDialogHost(): DialogHost {
  const { dialogs } = useDataLayer()
  const [token] = useState(() => ({}))
  const snapshot = useSyncExternalStore(dialogs.subscribe, dialogs.getSnapshot, dialogs.getSnapshot)
  useEffect(() => dialogs.attach(token), [dialogs, token])
  return { current: snapshot.host === token ? snapshot.current : undefined, settle: dialogs.settle }
}
