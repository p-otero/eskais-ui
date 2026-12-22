"use client"

import { PencilIcon, XIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { PageStepSentence } from "@/components/ui/page-step-sentence"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { ProcessStepEditor } from "@/components/ui/process-step-editor"
import { Sortable, SortableHandle, SortableItem } from "@/components/ui/sortable"
import { StepKind, type PageStep } from "@/lib/page-step"
import { plainSentence, staysInPlace } from "@/lib/page-step-words"

type ProcessStepRowProps = {
  step: PageStep
  withWhere: boolean
  isEditing: boolean
  onEdit: () => void
  onRemove: () => void
  onStepChange: (step: PageStep) => void
}

function ProcessStepRow({ step, withWhere, isEditing, onEdit, onRemove, onStepChange }: ProcessStepRowProps) {
  const labels = useProcessRecorderLabels()
  const words = plainSentence(step, labels)
  return (
    <>
      <div className="flex min-h-control items-center gap-inline">
        <SortableHandle value={step.id} label={words} labels={labels.sortable} className="-ms-inline" />
        <PageStepSentence step={step} withWhere={withWhere} className="flex-1 py-inline" />
        {step.kind === StepKind.set ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={labels.change(words)}
            aria-expanded={isEditing}
            onClick={onEdit}
          >
            <PencilIcon />
          </Button>
        ) : null}
        <Button variant="ghost" size="icon" aria-label={labels.removeStep(words)} onClick={onRemove}>
          <XIcon />
        </Button>
      </div>
      {isEditing && step.kind === StepKind.set ? <ProcessStepEditor step={step} onStepChange={onStepChange} /> : null}
    </>
  )
}

type ProcessStepListProps = {
  steps: PageStep[]
  onStepsChange: (steps: PageStep[]) => void
  onPoint: (step: PageStep | null) => void
}

/** The steps of a process to reorder, change or drop. Hovering or focusing one points at its control on the page. */
function ProcessStepList({ steps, onStepsChange, onPoint }: ProcessStepListProps) {
  const labels = useProcessRecorderLabels()
  const [editing, setEditing] = useState<string | null>(null)
  const byId = new Map(steps.map((step) => [step.id, step]))
  const pointAt = (step: PageStep | null) => () => {
    onPoint(step)
  }
  return (
    <Sortable
      handle
      variant="plain"
      aria-label={labels.steps}
      labels={labels.sortable}
      value={steps.map(({ id }) => id)}
      onValueChange={(order) => {
        onStepsChange(order.flatMap((id) => byId.get(id) ?? []))
      }}
    >
      {({ order }) =>
        order.flatMap((id, index) => {
          const step = byId.get(id)
          if (!step) return []
          return (
            <SortableItem
              key={id}
              value={id}
              onPointerEnter={pointAt(step)}
              onPointerLeave={pointAt(null)}
              onFocus={pointAt(step)}
              onBlur={pointAt(null)}
            >
              <ProcessStepRow
                step={step}
                withWhere={!staysInPlace(steps, index)}
                isEditing={editing === id}
                onEdit={() => {
                  setEditing(editing === id ? null : id)
                }}
                onRemove={() => {
                  onPoint(null)
                  onStepsChange(steps.filter((each) => each.id !== id))
                }}
                onStepChange={(next) => {
                  onStepsChange(steps.map((each) => (each.id === id ? next : each)))
                }}
              />
            </SortableItem>
          )
        })
      }
    </Sortable>
  )
}

export { ProcessStepList }
