"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react"

import type { UploadItem, UploadQueue, UploadSnapshot } from "../../upload/queue.ts"
import type { Upload } from "../../upload/upload.ts"
import { useDataLayer } from "../data-layer.tsx"
import { writeRow } from "./use-resource.ts"

export type UseUploadOptions<Ref> = {
  /** How many files the field already holds, toward `maxFiles`. */
  existing?: number
  /** Runs once a file is stored, with its reference. */
  onSuccess?: (item: UploadItem<Ref>) => void
  /** @deprecated Use `onSuccess`. */
  onDone?: (item: UploadItem<Ref>) => void
  /** Given to the transport with each file chosen from now on: the id of the record the file belongs to. */
  target?: unknown
}

export type UploadState<Ref> = UploadSnapshot<Ref> &
  Omit<UploadQueue<Ref>, "getSnapshot" | "subscribe" | "configure" | "close">

/**
 * Failures go through the `DataLayer`'s `errors` policy; unmounting cancels what's still being sent. With the upload's
 * `resource`, each reference (the record the server answered with) is written into that resource's cache.
 */
export function useUpload<Ref>(upload: Upload<Ref>, options: UseUploadOptions<Ref> = {}): UploadState<Ref> {
  const { errors, session, i18n, labels } = useDataLayer()
  const client = useQueryClient()
  const [queue] = useState(() => upload.open())
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot)
  const existing = useEffectEvent(() => options.existing ?? 0)
  const onSuccess = useEffectEvent((item: UploadItem<Ref>) => {
    const resource = upload.options.resource?.()
    if (resource && item.ref !== undefined) writeRow(client, resource, item.ref)
    options.onSuccess?.(item)
    options.onDone?.(item)
  })
  const target = options.target

  useEffect(() => {
    queue.configure({
      errors,
      ...(session ? { session } : {}),
      locale: i18n,
      labels,
      existing,
      ...(target === undefined ? {} : { target }),
      onSuccess,
    })
  }, [queue, errors, session, i18n, labels, target])

  useEffect(() => () => queue.close(), [queue])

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
