"use client"

import { dataLabelsOf, FieldKind, JsonType, type Option } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { createSelectController } from "@ui-sdk/react/select"

import { Checkbox, CheckboxGroup, CheckboxIndicator } from "@/components/ui/checkbox"
import {
  cellEditorClassName,
  ControlLayout,
  type CellEditorOpening,
  type CellEditorProps,
  type ControlField,
  type FieldControlProps,
} from "@/components/ui/field-parts"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { Select } from "@/components/ui/select"
import { useFieldOptions } from "@/components/ui/use-field-options"
import { stringOf } from "@/lib/narrow"

const choiceRowClassName = "pointer-coarse:min-h-(--control-height-touch)"

const isNumeric = (type: JsonType | undefined) => type === JsonType.number || type === JsonType.integer

// Spec: a choice among numbers offers their text and keeps the number.
function valueOf(field: ControlField, loadsNumbers: boolean, option: string) {
  const numeric = loadsNumbers || isNumeric(field.multiple ? field.itemType : field.valueType)
  return numeric && option.trim() !== "" && Number.isFinite(Number(option)) ? Number(option) : option
}

export const layout = (field: ControlField) =>
  field.kind === FieldKind.select ? ControlLayout.text : ControlLayout.box

type ChoiceProps = FieldControlProps & { options: readonly Option[]; numeric: boolean }

function SelectChoice({
  value,
  onChange,
  onBlur,
  disabled,
  readOnly,
  field,
  inLine,
  options,
  numeric,
  ...props
}: ChoiceProps) {
  const shared = {
    options,
    name: props.name,
    required: props.required,
    disabled: disabled || readOnly,
    placeholder: field.placeholder,
    triggerProps: { onBlur },
    size: inLine ? "sm" : undefined,
  } as const
  if (field.multiple)
    return (
      <Select<string, true>
        {...shared}
        multiple
        value={Array.isArray(value) ? value.map(stringOf) : []}
        onValueChange={(next) => {
          onChange(next.map((option) => valueOf(field, numeric, option)))
        }}
      />
    )
  return (
    <Select
      {...shared}
      value={value === null || value === undefined ? null : stringOf(value)}
      onValueChange={(next) => {
        onChange(next === null ? null : valueOf(field, numeric, next))
      }}
    />
  )
}

function RadioChoice({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
  options,
  numeric,
}: ChoiceProps) {
  return (
    <RadioGroup
      value={value === null || value === undefined ? null : stringOf(value)}
      onValueChange={(next) => {
        onChange(next === null ? null : valueOf(field, numeric, next))
      }}
      onBlur={onBlur}
      name={name}
      required={required}
      disabled={disabled || readOnly}
      className="flex flex-wrap gap-items"
    >
      {options.map((option) => (
        <Label key={option.value} className={choiceRowClassName}>
          <Radio value={option.value}>
            <RadioIndicator />
          </Radio>
          {option.label}
        </Label>
      ))}
    </RadioGroup>
  )
}

function CheckboxChoice({ value, onChange, disabled, readOnly, field, options, numeric }: ChoiceProps) {
  return (
    <CheckboxGroup
      value={Array.isArray(value) ? value.map(stringOf) : []}
      onValueChange={(next) => {
        onChange(next.map((option) => valueOf(field, numeric, option)))
      }}
      disabled={disabled || readOnly}
      className="flex flex-wrap gap-items"
    >
      {options.map((option) => (
        <Label key={option.value} className={choiceRowClassName}>
          <Checkbox value={option.value}>
            <CheckboxIndicator />
          </Checkbox>
          {option.label}
        </Label>
      ))}
    </CheckboxGroup>
  )
}

/** One of a list, or several: a select, radios or checkboxes, as the field's `control` says. */
export default function ChoiceControl(props: FieldControlProps) {
  const { options, numeric } = useFieldOptions(props.field.options)
  if (props.field.kind === FieldKind.radio && !props.inLine)
    return <RadioChoice {...props} options={options} numeric={numeric} />
  if (props.field.kind === FieldKind.checkbox && !props.inLine)
    return <CheckboxChoice {...props} options={options} numeric={numeric} />
  return <SelectChoice {...props} options={options} numeric={numeric} />
}

type ChoiceInCellProps = CellEditorProps & { controller: ReturnType<typeof createSelectController<string>> }

function ChoiceInCell({ controller, field, value, label, onChoose, onOpenChange }: ChoiceInCellProps) {
  const labels = useLabels(dataLabelsOf)
  const { options, numeric } = useFieldOptions(field.options)
  return (
    <Select
      options={options}
      value={value === undefined || value === null ? null : stringOf(value)}
      controller={controller}
      onOpenChange={onOpenChange}
      onValueChange={(next) => {
        onChoose({
          value: next === null ? null : valueOf(field, numeric, next),
          label: options.find((option) => option.value === next)?.label ?? labels.notSet,
        })
      }}
      {...(field.required ? {} : { emptyOption: labels.notSet })}
      aria-label={label}
      triggerProps={{ className: cellEditorClassName }}
    />
  )
}

/** The list of options, open in a table's cell. */
export function openInCell(): CellEditorOpening {
  const controller = createSelectController()
  return {
    Editor: (props) => <ChoiceInCell {...props} controller={controller} />,
    open: (press) => {
      controller.setOpen(true, press)
    },
  }
}
