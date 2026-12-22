"use client"

import type { AnyResource } from "@eskais/app-sdk"
import { createUploadTracker } from "@eskais/app-sdk/blocks"
import type { UploadTracker } from "@eskais/app-sdk/files"
import { createContext, useMemo, useState } from "react"

import { useUploadDiscard } from "@/components/ui/use-upload-discard"

type ResourceFormUploads = {
  /** Given to each upload field's transport: the id of the record being edited. */
  target?: unknown
  /** A field's uploads started or settled, by the field's key. */
  onPendingChange?: (field: string, busy: boolean) => void
  /** The files the form sent that no save kept yet. */
  tracker?: UploadTracker
  /** The form's resource, whose catalog words its upload fields. */
  resource?: AnyResource
}

/** What a resource form tells its upload fields, and hears back from them. */
const ResourceFormUploadsContext = createContext<ResourceFormUploads>({})

/**
 * The context for a form's upload fields, the props that hold its submit while any of them is sending, and the
 * tracker the form commits on save. `discardOnClose` removes unsaved files when the form closes.
 */
function useResourceFormUploads(
  target: unknown,
  reason: string,
  { discardOnClose = false, resource }: { discardOnClose?: boolean; resource?: AnyResource } = {},
) {
  const [uploading, setUploading] = useState<ReadonlySet<string>>(() => new Set())
  const [tracker] = useState(createUploadTracker)
  useUploadDiscard(tracker, discardOnClose)
  const uploads = useMemo<ResourceFormUploads>(
    () => ({
      target,
      tracker,
      ...(resource === undefined ? {} : { resource }),
      onPendingChange: (key, busy) => {
        setUploading((current) => {
          if (current.has(key) === busy) return current
          const next = new Set(current)
          if (busy) next.add(key)
          else next.delete(key)
          return next
        })
      },
    }),
    [target, tracker, resource],
  )
  const held = uploading.size > 0 ? { submitDisabled: true, submitDisabledReason: reason } : {}
  return { uploads, held, tracker }
}

export { ResourceFormUploadsContext, useResourceFormUploads }
export type { ResourceFormUploads }
