"use client"

import { FieldKind, type DataLabels, type Option, type ResolvedField } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { isValidElement, type ReactElement, type ReactNode } from "react"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { FieldSet } from "@/components/ui/field"
import { FormField, type FormFieldState } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { dateLabels, kindControl, timeControl } from "@/components/ui/resource-field-controls"
import { useCanRead } from "@/components/ui/resource-kit"
import { ResourceRowsField } from "@/components/ui/resource-rows-field"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { TokenInput, TokenInputEditor } from "@/components/ui/token-input"
import { cn } from "@/lib/utils"

const noOptions: readonly Option[] = []

type FieldContext<T> = { row: T | undefined; values: Partial<T>; disabled?: boolean }

function staticOptions<T>(field: ResolvedField<T>) {
  const options = field.options
  return options === undefined || typeof options === "function" ? noOptions : options
}

function controlFor<T>(field: ResolvedField<T>, readOnly: boolean, labels: DataLabels): ReactElement {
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
      return <Select options={staticOptions(field)} placeholder={placeholder} disabled={readOnly} />
    case FieldKind.radio:
      return (
        <RadioGroup disabled={readOnly} className="flex flex-wrap gap-items">
          {staticOptions(field).map((option) => (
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
      <FormField
        name={field.key}
        label={field.label}
        description={field.description}
        className="sm:col-span-2"
        render={(state) => <ResourceRowsField field={field} state={state} readOnly={readOnly} />}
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
    <FormField name={field.key} label={field.label} description={field.description} className={span}>
      {controlFor(field, readOnly, labels)}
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
