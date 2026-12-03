"use client"

import type { Draft } from "@eskais/app-sdk"
import { useEffect } from "react"

import { useFormInstance } from "@/components/ui/form"

/** Inside a Form: keeps the draft's dirty flag and values in step with the form while it's mounted. */
function useResourceDraftSync(draft: Draft<Record<string, unknown>> | undefined) {
  const form = useFormInstance()
  useEffect(() => {
    if (!draft) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const subscription = form.watch((values) => {
      draft.setDirty(form.formState.isDirty)
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => draft.save({ ...values }), 400)
    })
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      subscription.unsubscribe()
    }
  }, [draft, form])
}

export { useResourceDraftSync }
