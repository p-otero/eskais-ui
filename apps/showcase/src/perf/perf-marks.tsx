import { ControlMarkLook, ControlMarks } from "@/components/ui/control-mark"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageAssistant } from "@/components/ui/page-assistant"
import { StepComponent } from "@/lib/page-step"

const labels = Array.from({ length: 100 }, (_, index) => `Field ${String(index + 1)}`)
const targets = labels.map((label) => ({ component: StepComponent.field, label }))

/** A long form of 100 fields, with a ring on every one when `marked`, to compare scrolling, typing and hovering. */
function MarksScenario({ marked }: { marked: boolean }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-items">
        {labels.map((label) => (
          <Field key={label}>
            <FieldLabel>{label}</FieldLabel>
            <Input />
          </Field>
        ))}
      </div>
      {marked ? (
        <PageAssistant>
          <ControlMarks targets={targets} look={ControlMarkLook.pointed} />
        </PageAssistant>
      ) : null}
    </>
  )
}

export { MarksScenario }
