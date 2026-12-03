"use client"

import { FieldKind, type ResolvedField } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { PlusIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import type { FormFieldState } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { Select } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { isRecord } from "@/lib/narrow"

type Row = Record<string, unknown>

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

type CellProps = {
  field: ResolvedField<Row>
  value: unknown
  readOnly: boolean
  onChange: (value: unknown) => void
}

function RowCell({ field, value, readOnly, onChange }: CellProps) {
  if (field.kind === FieldKind.number || field.kind === FieldKind.currency)
    return (
      <NumberInput
        value={typeof value === "number" ? value : null}
        onValueChange={(next) => onChange(next ?? undefined)}
        min={field.min}
        max={field.max}
        readOnly={readOnly}
      >
        <NumberInputGroup>
          <NumberInputControl />
        </NumberInputGroup>
      </NumberInput>
    )
  if (field.kind === FieldKind.resource && field.resource) {
    const target = field.resource()
    return (
      <ResourceCombobox
        resource={target}
        value={value === undefined || value === null ? null : target.parseId(String(value))}
        onValueChange={(next) => onChange(next ?? undefined)}
        disabled={readOnly}
      />
    )
  }
  if (field.kind === FieldKind.select || field.kind === FieldKind.radio) {
    const options = Array.isArray(field.options) ? field.options : []
    return (
      <Select
        size="sm"
        options={options}
        value={typeof value === "string" ? value : null}
        onValueChange={(next) => onChange(next ?? undefined)}
        disabled={readOnly}
      />
    )
  }
  return (
    <Input
      value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
      onChange={(event) => onChange(event.currentTarget.value)}
      readOnly={readOnly}
    />
  )
}

/**
 * Rows edited inside a form, saved with it: the lines of an order (`hasMany` inline) or a list stored in the
 * record (`embeds(z.array(line))`). Each row's controls are named by their field and the row's number, "Quantity
 * 2", and Add and Remove change the list.
 */
function ResourceRowsField({
  field,
  state,
  readOnly,
}: {
  field: Pick<ResolvedField<unknown>, "label" | "fields">
  state: FormFieldState
  readOnly: boolean
}) {
  const { labels } = useDataLayer()
  const rows = rowsOf(state.value)
  const columns = (field.fields ?? []).filter((child) => !child.hidden({}))
  const change = (next: Row[]) => state.onChange(next)
  const setCell = (index: number, key: string, value: unknown) =>
    change(rows.map((row, at) => (at === index ? { ...row, [key]: value } : row)))
  return (
    <div data-slot="resource-rows-field" className="flex flex-col gap-items">
      <Table aria-label={field.label}>
        <TableHeader>
          <TableRow>
            {columns.map((child) => (
              <TableHead key={child.key}>{child.label}</TableHead>
            ))}
            <TableHead>
              <span className="sr-only">{labels.actions}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- new rows have no id yet; a row is its place in the list
            <TableRow key={index} data-slot="resource-rows-row">
              {columns.map((child) => (
                <TableCell key={child.key}>
                  <Field>
                    <FieldLabel className="sr-only">{`${child.label} ${String(index + 1)}`}</FieldLabel>
                    <RowCell
                      field={child}
                      value={row[child.key]}
                      readOnly={readOnly}
                      onChange={(value) => setCell(index, child.key, value)}
                    />
                  </Field>
                </TableCell>
              ))}
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={labels.removeRow(index + 1)}
                  disabled={readOnly}
                  onClick={() => change(rows.filter((_, at) => at !== index))}
                >
                  <Trash2Icon />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div>
        <Button variant="outline" size="sm" disabled={readOnly} onClick={() => change([...rows, {}])}>
          <PlusIcon />
          {labels.addRow}
        </Button>
      </div>
    </div>
  )
}

export { ResourceRowsField }
