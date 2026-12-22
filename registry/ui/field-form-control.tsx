"use client"

import type { ReactNode } from "react"

import { floatingLabelControls } from "@/components/ui/field"
import {
  ControlLayout,
  type ControlField,
  type FieldControlModule,
  type FieldControlProps,
} from "@/components/ui/field-parts"
import { FormField, useFormField, type FormControlAdapter } from "@/components/ui/form"

// Spec: what `FormField` gives the control it binds.
type BoundProps = {
  name?: string
  required?: boolean
  value?: unknown
  onValueChange?: (value: unknown) => void
  checked?: unknown
  onCheckedChange?: (value: unknown) => void
  onBlur?: () => void
}

type FormControlProps = Pick<FieldControlProps, "readOnly" | "row" | "record" | "currency" | "inLine"> & {
  /** Its `key` is its path in the form's values. */
  field: ControlField
  module: FieldControlModule
  /** The field was left, so its own check runs. */
  onLeave?: (() => void) | undefined
  className?: string | undefined
}

type BoundControlProps = Omit<FormControlProps, "className"> & BoundProps

const valueOnBlur: FormControlAdapter = { value: "value", change: "onValueChange", blur: true }

function BoundControl({
  module: { default: Control },
  onLeave,
  name,
  required = false,
  value,
  onValueChange,
  checked,
  onCheckedChange,
  onBlur,
  ...props
}: BoundControlProps) {
  const { disabled } = useFormField()
  const change = onCheckedChange ?? onValueChange
  return (
    <Control
      {...props}
      value={onCheckedChange === undefined ? value : checked}
      onChange={(next) => change?.(next)}
      onBlur={() => {
        onBlur?.()
        onLeave?.()
      }}
      name={name ?? props.field.key}
      required={required}
      disabled={disabled}
    />
  )
}

// Spec: `FormField` floats the label of the controls it knows by their type, so a box that takes it has its own.
const TextControl = (props: BoundControlProps): ReactNode => <BoundControl {...props} />
floatingLabelControls.add(TextControl)

const layoutOf = ({ layout = ControlLayout.box }: FieldControlModule, field: ControlField) =>
  typeof layout === "function" ? layout(field) : layout

const isWide = ({ wide = false }: FieldControlModule, field: ControlField) =>
  typeof wide === "function" ? wide(field) : wide

/** A resource's field in a form: its control bound by its key, under its label, its description and its error. */
function FieldFormControl({ className, ...props }: FormControlProps) {
  const { field, module } = props
  const layout = layoutOf(module, field)
  if (layout === ControlLayout.own) {
    const { default: Control } = module
    return (
      <Control
        {...props}
        value={undefined}
        onChange={() => {}}
        onBlur={() => {}}
        name={field.key}
        required={field.required}
        disabled={false}
      />
    )
  }
  const Bound = layout === ControlLayout.text ? TextControl : BoundControl
  return (
    <FormField
      name={field.key}
      {...(field.required ? { required: true } : {})}
      label={field.label}
      description={field.description}
      className={className}
      bind={layout === ControlLayout.checked ? "checked" : valueOnBlur}
    >
      <Bound {...props} />
    </FormField>
  )
}

export { FieldFormControl, isWide }
export type { FormControlProps }
