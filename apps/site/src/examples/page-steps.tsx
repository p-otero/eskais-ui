import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { NumberInput } from "@/components/ui/number-input"
import { Switch } from "@/components/ui/switch"
import { StepComponent, StepKind, StepValueKind, type PageStep } from "@/lib/page-step"
import { createRun, undoRun } from "@/lib/page-step-run"

const steps: PageStep[] = [
  {
    id: "price",
    kind: StepKind.set,
    key: "value",
    target: { component: StepComponent.field, label: "Price" },
    value: { kind: StepValueKind.fixed, value: 95, text: "95" },
  },
  {
    id: "published",
    kind: StepKind.set,
    key: "checked",
    target: { component: "switch", label: "Published" },
    value: { kind: StepValueKind.fixed, value: true, text: "" },
  },
]

export default function PageStepsDemo() {
  const [run] = useState(() => createRun())
  const [said, setSaid] = useState("Two steps, on the controls below.")
  return (
    <div className="flex w-full max-w-sm flex-col gap-group">
      <Field>
        <FieldLabel>Price</FieldLabel>
        <NumberInput defaultValue={89} min={0} />
      </Field>
      <Field>
        <FieldLabel>Published</FieldLabel>
        <Switch />
      </Field>
      <div className="flex flex-wrap items-center gap-items">
        <Button
          onClick={async () => {
            const { status } = await run.start([{ steps }])
            setSaid(`The run is ${status}.`)
          }}
        >
          Run the steps
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            const undone = await undoRun(run.get())
            setSaid(`Undone: ${String(undone.length)}.`)
          }}
        >
          Undo them
        </Button>
      </div>
      <output className="text-body-sm text-muted-foreground">{said}</output>
    </div>
  )
}
