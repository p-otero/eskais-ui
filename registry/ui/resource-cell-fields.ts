import { FieldKind, FormStage, type ResolvedColumn, type ResolvedField, type Resource } from "@eskais/app-sdk"
import { RelationKind } from "@eskais/app-sdk/blocks"

import { isOneOf } from "@/lib/narrow"

const choiceKinds = [FieldKind.select, FieldKind.radio, FieldKind.date, FieldKind.resource] as const

const editableKinds = [
  FieldKind.text,
  FieldKind.textarea,
  FieldKind.email,
  FieldKind.number,
  FieldKind.currency,
  ...choiceKinds,
] as const

// Spec: a relation's record (`customer`) is edited through its id's field (`customerId`); `customer.name` isn't.
function cellFieldOf<T>(fields: readonly ResolvedField<T>[], column: ResolvedColumn<T>) {
  const { relation, relationPath } = column
  const key = relation?.kind === RelationKind.belongsTo && relationPath === undefined ? relation.key : column.key
  return fields.find((field) => field.key === key && isOneOf(editableKinds, field.kind) && !field.multiple)
}

/** The field that edits each `editable` column, by the column's key. */
function cellFields<T, Id, F>(resource: Resource<T, Id, F>, columns: readonly ResolvedColumn<T>[]) {
  const all = resource.formFields(FormStage.edit)
  return new Map(
    columns.flatMap((column): [string, ResolvedField<T>][] => {
      const field = column.editable === true ? cellFieldOf(all, column) : undefined
      return field === undefined ? [] : [[column.key, field]]
    }),
  )
}

/** Whether the field's value is chosen (a list, a calendar, a search) rather than typed. */
const isChosen = <T>(field: ResolvedField<T>) => isOneOf(choiceKinds, field.kind)

export { cellFields, isChosen }
