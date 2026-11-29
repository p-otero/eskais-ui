import { DurationInput } from "@/components/ui/duration-input"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"

export default function DurationInputDemo() {
  return (
    <Field className="w-full max-w-xs">
      <FieldLabel>Time</FieldLabel>
      <DurationInput
        name="time"
        defaultValue={750}
        min={60}
        max={10_800}
        text={{
          invalid: "Use a time like 12:30.",
          tooShort: (min) => `At least ${min}.`,
          tooLong: (max) => `At most ${max}.`,
        }}
      />
      <FieldDescription>Type 1:02:30, or only digits: 6230 is 1:02:30.</FieldDescription>
      <FieldError />
    </Field>
  )
}
