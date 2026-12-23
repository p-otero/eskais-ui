"use client"

import { CheckboxRow } from "@/components/ui/checkbox-row"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageStepInput } from "@/components/ui/page-step-input"
import { useProcessRecorderLabels } from "@/components/ui/process-recorder-labels"
import { StepValueKind, type Reading, type SetStep, type StepValue } from "@/lib/page-step"
import { shortLabel } from "@/lib/page-step-words"

const blank: Reading = { value: null, text: "" }

function exampleOf(value: StepValue): Reading | undefined {
  return value.kind === StepValueKind.variable ? value.example : { value: value.value, text: value.text }
}

type ProcessStepEditorProps = { step: SetStep; onStepChange: (step: SetStep) => void }

/** Changes what a step writes, or leaves it as a blank the process asks for each time. */
function ProcessStepEditor({ step, onStepChange }: ProcessStepEditorProps) {
  const labels = useProcessRecorderLabels()
  const { value } = step
  const isAsked = value.kind === StepValueKind.variable
  const example = exampleOf(value)
  const setValue = (next: StepValue) => {
    onStepChange({ ...step, value: next })
  }
  return (
    <div className="flex flex-col gap-items pb-items">
      {value.secret ? (
        <p className="text-caption text-muted-foreground">{labels.secretValue}</p>
      ) : (
        <>
          <PageStepInput
            label={isAsked ? labels.example : labels.value}
            value={example}
            component={step.target.component}
            options={step.options}
            onValueChange={(next) => {
              setValue(isAsked ? { ...value, example: next } : { kind: StepValueKind.fixed, ...next })
            }}
          />
          <CheckboxRow
            label={labels.askEachTime}
            checked={isAsked}
            onCheckedChange={(checked) => {
              setValue(
                checked === true
                  ? { kind: StepValueKind.variable, name: shortLabel(step.target), example }
                  : { kind: StepValueKind.fixed, ...(example ?? blank) },
              )
            }}
          />
        </>
      )}
      {isAsked ? (
        <Field>
          <FieldLabel>{labels.askedAs}</FieldLabel>
          <Input
            value={value.name}
            onValueChange={(name) => {
              setValue({ ...value, name })
            }}
          />
        </Field>
      ) : null}
    </div>
  )
}

export { ProcessStepEditor }
