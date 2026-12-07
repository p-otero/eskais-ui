"use client"

import { useFieldControl } from "@ui-sdk/react/field"
import { createParts } from "@ui-sdk/react/primitive"
import type { AriaAttributes, ComponentProps } from "react"

import {
  durationInput,
  type DurationFormValue,
  type DurationInputOptions,
  type DurationInputText,
  type DurationValueChangeReason,
} from "@/components/ui/duration-input-primitive"
import {
  fieldSurfaceClassName,
  floatingLabelControls,
  formControlAdapters,
  useFloatingPlaceholder,
} from "@/components/ui/field"
import type { DurationBareNumber, DurationUnits } from "@/lib/duration-text"
import { cn } from "@/lib/utils"

const { Root: DurationInputRoot } = createParts(durationInput, { root: "input" })

type DurationInputProps = Omit<
  ComponentProps<"input">,
  "value" | "defaultValue" | "onChange" | "min" | "max" | "type" | "children"
> &
  Omit<DurationInputOptions, "messages"> & {
    /** What the field says when it's invalid, in the page's language. */
    text: DurationInputText
  }

/**
 * A duration in whole seconds, typed as `1:02:30`, `62:30` or digits alone, which fill the clock from the right. Leaving
 * the field formats it; text that isn't a duration stays as typed, flagged invalid, with `null` as the value.
 */
function DurationInput({
  value,
  defaultValue,
  onValueChange,
  formValue,
  onFormValueChange,
  units,
  bareNumber,
  min,
  max,
  text,
  name,
  form,
  disabled,
  placeholder,
  className,
  inputMode = "numeric",
  autoComplete = "off",
  ...props
}: DurationInputProps) {
  const field = useFieldControl()
  const floatingPlaceholder = useFloatingPlaceholder(placeholder)
  const isDisabled = disabled ?? field?.disabled
  const submitName = name ?? field?.name
  const own = {
    ...props,
    form,
    inputMode,
    autoComplete,
    spellCheck: false,
    disabled: isDisabled,
    placeholder: floatingPlaceholder,
    "data-slot": "duration-input",
    className: cn(
      fieldSurfaceClassName,
      "h-field-control w-full min-w-0 rounded-control px-control-x text-entry tabular-nums outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
      className,
    ),
  }
  const merged = field ? { ...own, ...field.props(own) } : own
  return (
    <DurationInputRoot
      {...merged}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      formValue={formValue}
      onFormValueChange={onFormValueChange}
      units={units}
      bareNumber={bareNumber}
      min={min}
      max={max}
      messages={text}
      render={(input: { "data-problem"?: unknown; "aria-invalid"?: AriaAttributes["aria-invalid"] }, state) => (
        <>
          <input {...input} aria-invalid={input["data-problem"] === undefined ? input["aria-invalid"] : true} />
          {submitName === undefined ? null : (
            <input
              type="hidden"
              name={submitName}
              form={form}
              disabled={isDisabled}
              value={state.value === null ? "" : String(state.value)}
            />
          )}
        </>
      )}
    />
  )
}

floatingLabelControls.add(DurationInput)
formControlAdapters.set(DurationInput, {
  value: "formValue",
  change: "onFormValueChange",
  toControl: (value) => value ?? null,
  blur: true,
})

export { DurationInput }
export type {
  DurationBareNumber,
  DurationFormValue,
  DurationInputProps,
  DurationInputText,
  DurationUnits,
  DurationValueChangeReason,
}
