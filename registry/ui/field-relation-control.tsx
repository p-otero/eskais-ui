"use client"

import type { AnyResource } from "@eskais/app-sdk"
import { hiddenNamesOf, relatedIdOf, relatedTitleOf, valueAt, type RelatedReader } from "@eskais/app-sdk/blocks"
import { useDataLayer } from "@eskais/app-sdk/react"
import { createComboboxController } from "@ui-sdk/react/combobox"

import {
  cellEditorClassName,
  type CellEditorOpening,
  type CellEditorProps,
  type ControlField,
  type FieldControlProps,
} from "@/components/ui/field-parts"
import { Input } from "@/components/ui/input"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { useCanRead } from "@/components/ui/resource-kit"
import { isRecord, stringOf } from "@/lib/narrow"

const namedBy = ({ relation }: ControlField, target: AnyResource) => relation ?? { target: () => target }

function titlesInRow({ relation }: ControlField, row: unknown, reader: RelatedReader) {
  const held = relation === undefined ? undefined : valueAt(row, relation.name)
  const titles = (Array.isArray(held) ? held : [held]).filter(isRecord).flatMap((record): [string, string][] => {
    if (relation === undefined || Object.keys(record).length === 0) return []
    const target = relation.target()
    const id: unknown = target.idOf(record) ?? relatedIdOf(relation, row)
    const title = relatedTitleOf(relation, record, reader)
    return id === undefined || id === null || title === "" ? [] : [[target.idKey(id), title]]
  })
  return titles.length === 0 ? undefined : Object.fromEntries(titles)
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/** Another resource's record, or several, searched by name; as they are for a session that can't read them. */
export default function RelationControl({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
  row,
}: FieldControlProps) {
  const canRead = useCanRead()
  const reader = useDataLayer()
  const target = field.resource?.()
  if (target === undefined)
    return (
      <Input
        value={value === null || value === undefined ? "" : stringOf(value)}
        onValueChange={onChange}
        onBlur={onBlur}
        name={name}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        placeholder={field.placeholder}
      />
    )
  const unreadable = field.relation !== undefined && !canRead(field.relation.target())
  const shared = {
    resource: target,
    create: field.create,
    getLabel: (record: unknown) => relatedTitleOf(namedBy(field, target), record, reader),
    valueLabels: titlesInRow(field, row, reader),
    placeholder: field.placeholder,
    disabled: disabled || readOnly || unreadable,
    name,
  }
  if (field.multiple) return <ResourceCombobox {...shared} multiple value={listOf(value)} onValueChange={onChange} />
  return <ResourceCombobox {...shared} value={value ?? null} onValueChange={onChange} />
}

type RelationInCellProps = CellEditorProps & { controller: ReturnType<typeof createComboboxController<string>> }

function RelationInCell({ controller, field, row, value, shown, label, onChoose, onOpenChange }: RelationInCellProps) {
  const reader = useDataLayer()
  const target = field.resource?.()
  if (target === undefined) return null
  const named = namedBy(field, target)
  const hidden = hiddenNamesOf({ key: "value", named }, { value }, reader)
  const known = hidden === undefined ? shown : hidden[0]
  const id = value === undefined || value === null ? undefined : target.idKey(value)
  const titles = titlesInRow(field, row, reader) ?? (id === undefined ? {} : { [id]: known ?? id })
  return (
    <ResourceCombobox
      resource={target}
      getLabel={(record: unknown) => relatedTitleOf(named, record, reader)}
      value={value}
      controller={controller}
      onOpenChange={onOpenChange}
      onValueChange={(next: unknown, change) => {
        onChoose({ value: next, label: next === null ? undefined : change?.labels[target.idKey(next)] })
      }}
      valueLabels={titles}
      aria-label={label}
      // oxlint-disable-next-line shadcn/require-static-classes -- shared by the editors a table's cell opens
      className={cellEditorClassName}
    />
  )
}

/** The search over the related resource, open in a table's cell with the focus in it. */
export function openInCell(): CellEditorOpening {
  const controller = createComboboxController()
  return {
    Editor: (props) => <RelationInCell {...props} controller={controller} />,
    open: (press) => {
      controller.setOpen(true, press)
      controller.focus()
    },
  }
}
