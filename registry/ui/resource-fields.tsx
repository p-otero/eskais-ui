"use client"

import { checkField, FieldKind, JsonType, type DataLabels, type Option, type ResolvedField } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { cloneElement, isValidElement, type FocusEvent, type ReactElement, type ReactNode } from "react"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { FieldSet } from "@/components/ui/field"
import { FormField, useFormInstance, type FormControlAdapter, type FormFieldState } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { dateLabels, kindControl, timeControl } from "@/components/ui/resource-field-controls"
import { useCanRead } from "@/components/ui/resource-kit"
import { ResourceLines } from "@/components/ui/resource-lines"
import { RecurrenceControl } from "@/components/ui/resource-recurrence"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { TokenInput, TokenInputEditor } from "@/components/ui/token-input"
import { useFieldOptions } from "@/components/ui/use-field-options"
import { cn } from "@/lib/utils"

type FieldContext<T> = { row: T | undefined; values: Partial<T>; disabled?: boolean }

const checkType = "check"

const asOption = (value: unknown) => (typeof value === "number" ? String(value) : value)
const asNumber = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value

const numberChoice: FormControlAdapter = {
  value: "value",
  change: "onValueChange",
  toControl: (value) => (Array.isArray(value) ? value.map(asOption) : asOption(value)),
  fromControl: (value) => (Array.isArray(value) ? value.map(asNumber) : asNumber(value)),
}

const choosesNumbers = <T,>(field: ResolvedField<T>) =>
  (field.kind === FieldKind.select || field.kind === FieldKind.radio) &&
  (field.valueType === JsonType.number || field.valueType === JsonType.integer)

type BlurProps = { onBlur?: (event: FocusEvent) => void }

function useBlurCheck<T>(field: ResolvedField<T>) {
  const form = useFormInstance()
  const { i18n } = useDataLayer()
  if (!field.validate) return undefined
  return () => {
    const message = checkField(field, form.getValues(), i18n)
    if (message !== undefined) form.setError(field.key, { type: checkType, message })
    else if (form.getFieldState(field.key).error?.type === checkType) form.clearErrors(field.key)
  }
}

function withBlur(control: ReactElement<BlurProps>, onBlur: (() => void) | undefined) {
  if (!onBlur) return control
  const own = control.props.onBlur
  return cloneElement(control, {
    onBlur: (event: FocusEvent) => {
      own?.(event)
      onBlur()
    },
  })
}

function controlFor<T>(
  field: ResolvedField<T>,
  readOnly: boolean,
  labels: DataLabels,
  options: readonly Option[],
): ReactElement<BlurProps> {
  const placeholder = field.placeholder
  switch (field.kind) {
    case FieldKind.textarea:
    case FieldKind.markdown:
      return <Textarea readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.email:
      return <Input type="email" autoComplete="email" readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.password:
      return <Input type="password" readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.number:
    case FieldKind.currency:
      return (
        <NumberInput min={field.min} max={field.max} readOnly={readOnly}>
          <NumberInputGroup>
            <NumberInputControl placeholder={placeholder} />
          </NumberInputGroup>
        </NumberInput>
      )
    case FieldKind.date:
      return <DatePicker readOnly={readOnly} placeholder={placeholder} labels={dateLabels(labels)} />
    case FieldKind.time:
      return timeControl(readOnly)
    case FieldKind.select:
      return <Select options={options} placeholder={placeholder} disabled={readOnly} />
    case FieldKind.radio:
      return (
        <RadioGroup disabled={readOnly} className="flex flex-wrap gap-items">
          {options.map((option) => (
            <Label key={option.value} className="pointer-coarse:min-h-(--control-height-touch)">
              <Radio value={option.value}>
                <RadioIndicator />
              </Radio>
              {option.label}
            </Label>
          ))}
        </RadioGroup>
      )
    case FieldKind.switch:
      return <Switch disabled={readOnly} />
    case FieldKind.checkbox:
      return (
        <Checkbox disabled={readOnly}>
          <CheckboxIndicator />
        </Checkbox>
      )
    case FieldKind.tags:
      return (
        <TokenInput tokenType="label" readOnly={readOnly}>
          <TokenInputEditor placeholder={placeholder} />
        </TokenInput>
      )
    case FieldKind.resource: {
      const target = field.resource?.()
      return target ? (
        <ResourceCombobox
          resource={target}
          create={field.create}
          multiple={field.multiple || undefined}
          placeholder={placeholder}
          disabled={readOnly}
        />
      ) : (
        <Input readOnly={readOnly} placeholder={placeholder} />
      )
    }
    default:
      return <Input readOnly={readOnly} placeholder={placeholder} />
  }
}

function renderOwn<T>(field: ResolvedField<T>, state: FormFieldState): ReactNode {
  const own = field.render?.(state)
  return isValidElement(own) || typeof own === "string" ? own : null
}

function ResourceField<T>({ field, context }: { field: ResolvedField<T>; context: FieldContext<T> }) {
  const canRead = useCanRead()
  const { labels } = useDataLayer()
  const { options } = useFieldOptions(field.options)
  const onBlur = useBlurCheck(field)
  if (field.hidden(context.values)) return null
  const unreadable =
    field.relation !== undefined && field.kind === FieldKind.resource && !canRead(field.relation.target())
  const readOnly = field.readOnly(context.row) || context.disabled === true || unreadable
  const render = field.render
  const span = field.colSpan === 2 ? "sm:col-span-2" : undefined
  if (field.kind === FieldKind.object)
    return (
      <FieldSet legend={field.label} description={field.description} className={cn("grid gap-group sm:col-span-2")}>
        {(field.fields ?? []).map((child) => (
          <ResourceField
            key={child.key}
            field={{ ...child, key: `${field.key}.${child.key}` }}
            context={{ row: undefined, values: {}, disabled: readOnly }}
          />
        ))}
      </FieldSet>
    )
  if (field.kind === FieldKind.rows)
    return (
      <ResourceLines
        name={field.key}
        label={field.label}
        description={field.description}
        fields={field.fields ?? []}
        readOnly={readOnly}
        total={field.total}
        layout={field.layout}
      />
    )
  if (field.kind === FieldKind.recurrence && !render)
    return (
      <FormField
        name={field.key}
        label={field.label}
        description={field.description}
        className={cn("sm:col-span-2", span)}
        render={(state) => <RecurrenceControl field={field} state={state} readOnly={readOnly} />}
      />
    )
  const own = render ? undefined : kindControl(field, readOnly)
  if (own)
    return (
      <FormField name={field.key} label={field.label} description={field.description} className={span} render={own} />
    )
  if (render)
    return (
      <FormField
        name={field.key}
        label={field.label}
        description={field.description}
        className={span}
        render={(state) => renderOwn(field, state)}
      />
    )
  return (
    <FormField
      name={field.key}
      label={field.label}
      description={field.description}
      className={span}
      {...(choosesNumbers(field) ? { bind: numberChoice } : {})}
    >
      {withBlur(controlFor(field, readOnly, labels, options), onBlur)}
    </FormField>
  )
}

function ResourceFields<T>({
  fields,
  context,
  grid = false,
}: {
  fields: readonly ResolvedField<T>[]
  context: FieldContext<T>
  grid?: boolean
}) {
  const layout = cn("grid gap-group", grid && "sm:grid-cols-2")
  const groups: { name: string | undefined; description: string | undefined; fields: ResolvedField<T>[] }[] = []
  for (const field of fields) {
    const last = groups.at(-1)
    if (last && last.name === field.group) last.fields.push(field)
    else groups.push({ name: field.group, description: field.groupDescription, fields: [field] })
  }
  return (
    <div data-slot="resource-fields" className="flex flex-col gap-group">
      {groups.map((group) =>
        group.name === undefined ? (
          <div key={group.fields[0]?.key} className={layout}>
            {group.fields.map((field) => (
              <ResourceField key={field.key} field={field} context={context} />
            ))}
          </div>
        ) : (
          <FieldSet key={group.name} legend={group.name} description={group.description} className={layout}>
            {group.fields.map((field) => (
              <ResourceField key={field.key} field={field} context={context} />
            ))}
          </FieldSet>
        ),
      )}
    </div>
  )
}

export { ResourceField, ResourceFields }
export type { FieldContext }
