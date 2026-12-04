"use client"

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react"

import type { UploadItem, UploadQueue, UploadSnapshot } from "../../upload/queue.ts"
import type { Upload } from "../../upload/upload.ts"
import { useDataLayer } from "../data-layer.tsx"

export type UseUploadOptions<Ref> = {
  /** How many files the field already holds, toward `maxFiles`. */
  existing?: number
  /** Runs when a file is stored, with its reference: put it in the form. */
  onDone?: (item: UploadItem<Ref>) => void
}

export type UploadState<Ref> = UploadSnapshot<Ref> & Omit<UploadQueue<Ref>, "getSnapshot" | "subscribe" | "configure">

/**
 * A `defineUpload` queue for a component: the files, their progress and the references sent, with `add`, `cancel`,
 * `retry` and `remove`. Failures read in the `DataLayer`'s language and go through its `errors` policy; the session's
 * token reaches the transport. Leaving the page cancels what's still being sent.
 */
export function useUpload<Ref>(upload: Upload<Ref>, options: UseUploadOptions<Ref> = {}): UploadState<Ref> {
  const { errors, session, i18n, labels, locale } = useDataLayer()
  const [queue] = useState(() => upload.queue())
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot)
  const existing = useEffectEvent(() => options.existing ?? 0)
  const onDone = useEffectEvent((item: UploadItem<Ref>) => options.onDone?.(item))

  useEffect(() => {
    queue.configure({
      errors,
      ...(session ? { session } : {}),
      ...(i18n ? { locale: i18n } : {}),
      labels,
      ...(locale === undefined ? {} : { code: locale }),
      existing,
      onDone,
    })
  }, [queue, errors, session, i18n, labels, locale])

  useEffect(() => () => queue.clear(), [queue])

  return {
    ...snapshot,
    add: queue.add,
    cancel: queue.cancel,
    retry: queue.retry,
    remove: queue.remove,
    clear: queue.clear,
    idle: queue.idle,
  }
}
