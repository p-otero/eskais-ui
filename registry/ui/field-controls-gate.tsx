"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { useFormContext } from "@/components/ui/form-context"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { useFieldControls, type DrawnField } from "@/components/ui/use-field-controls"
import { useFirstFieldOnArrival } from "@/components/ui/use-first-field-on-arrival"
import { useFormReason } from "@/components/ui/use-form-sync"
import { LazyStatus } from "@/components/ui/use-lazy-module"

type FieldControlsGateProps = {
  fields: readonly (DrawnField & { label: string })[]
  children: ReactNode
}

function HeldSubmit({ reason }: { reason: string }) {
  useFormReason(useFormContext("FieldControlsGate").setWaiting, reason)
  return null
}

/**
 * Draws a form's fields once all their controls are here, holding its submit until then: a form that shows some of its
 * fields reads as the whole. When one can't load it says so in their place, with a button to try again.
 */
function FieldControlsGate({ fields, children }: FieldControlsGateProps) {
  const { modules, status } = useFieldControls(fields)
  const labels = useLabels(dataLabelsOf)
  const standIn = useFirstFieldOnArrival(status === LazyStatus.loading)
  if (status === LazyStatus.ready) return children
  if (status === LazyStatus.failed)
    return (
      <>
        <HeldSubmit reason={labels.failed} />
        <LazyRetry modules={modules} labels={labels} />
      </>
    )
  return (
    <div
      key="pending"
      ref={standIn}
      data-slot="field-controls-pending"
      aria-busy="true"
      className="flex flex-col gap-group"
    >
      <HeldSubmit reason={labels.loading} />
      {fields.map((field) => (
        <div key={field.key} className="flex flex-col gap-inline">
          <span className="text-sm font-medium">{field.label}</span>
          <span className="h-field-control w-full rounded-control border border-input" />
        </div>
      ))}
    </div>
  )
}

export { FieldControlsGate }
export type { FieldControlsGateProps }
