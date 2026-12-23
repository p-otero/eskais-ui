"use client"

import type { useNoticedAction } from "@eskais/app-sdk/react"

import { toast } from "@/components/ui/toast"

type Notify = Parameters<typeof useNoticedAction>[1]["notify"]

/** Shows a run's notice as a toast. */
const showNotice: Notify = (notice) => {
  toast[notice.tone](notice.title, {
    ...(notice.description === undefined ? {} : { description: notice.description }),
    ...(notice.action === undefined ? {} : { action: notice.action }),
  })
}

export { showNotice }
