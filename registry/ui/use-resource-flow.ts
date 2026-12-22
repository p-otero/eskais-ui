"use client"

import type { FlowRun } from "@eskais/app-sdk/features"
import { useEffect } from "react"

import { useFormInstance } from "@/components/ui/form"
import { isRecord } from "@/lib/narrow"

/** Hands the flow every change the person makes, and puts back the values a resumed or restarted flow holds. */
function useResourceFlowSync<V>(run: FlowRun<V>, resumed: Date | undefined, restarted: number) {
  const form = useFormInstance()
  useEffect(() => {
    const subscription = form.watch((values, { name }) => {
      if (name !== undefined) run.changeFields(values)
    })
    return () => {
      subscription.unsubscribe()
    }
  }, [form, run])
  useEffect(() => {
    if (resumed === undefined && restarted === 0) return
    const values = run.getSnapshot().values
    form.reset(isRecord(values) ? values : {})
  }, [form, run, resumed, restarted])
}

export { useResourceFlowSync }
