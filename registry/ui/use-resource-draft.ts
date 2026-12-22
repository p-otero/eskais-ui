"use client"

import type { Draft } from "@eskais/app-sdk/features"
import { useEffect } from "react"

import { useFormInstance } from "@/components/ui/form"

function useResourceDraftSync(draft: Draft<Record<string, unknown>> | undefined) {
  const form = useFormInstance()
  useEffect(() => {
    if (!draft) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const subscription = form.watch((values) => {
      draft.setDirty(form.formState.isDirty)
      draft.change({ ...values })
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => void draft.flush(), 400)
    })
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      subscription.unsubscribe()
    }
  }, [draft, form])
}

export { useResourceDraftSync }
