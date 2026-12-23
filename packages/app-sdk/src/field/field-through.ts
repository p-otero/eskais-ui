import { isFunction } from "../core/guards.ts"
import type { ResolvedColumn } from "../resource/resource-resolved.ts"
import { valueAt } from "../services/memory-query.ts"
import { FieldType } from "./field-constants.ts"
import { resolvedColumn, visibleIn } from "./field-column.ts"
import { relationIn } from "./field-relations.ts"
import { childComputed, saidOf } from "./field-said.ts"
import { labelOf, wordsAt, type FieldTexts } from "./field-words.ts"
import type { AnyField, Fields } from "./field.ts"

type Reached = { key: string; field: AnyField; rest: string }

function reachedBy(fields: Fields, path: string): Reached | undefined {
  const [head = "", ...rest] = path.split(".")
  if (rest.length === 0) return undefined
  const isAt = (key: string, field: AnyField) =>
    field.type === FieldType.group ? key === head : relationIn(key, field, fields)?.name === head
  const found = Object.entries(fields).find(([key, field]) => isAt(key, field))
  return found === undefined ? undefined : { key: found[0], field: found[1], rest: rest.join(".") }
}

type ThroughOptions = {
  /** Whether the server sorts by a related record's field. */
  relationSort: boolean
  /** The group the fields are in. */
  under?: string
}

function columnInGroup<T>(
  path: string,
  { key, field, rest }: Reached,
  texts: FieldTexts,
  options: ThroughOptions,
): ResolvedColumn<T> | undefined {
  const children = saidOf(field).fields ?? {}
  const under = options.under === undefined ? key : `${options.under}.${key}`
  const child = children[rest]
  if (child === undefined) {
    const deeper = columnThrough<unknown>(rest, children, texts, { ...options, under })
    return deeper === undefined ? undefined : inRecordAt<T>(key, { ...deeper, key: path }, field)
  }
  if (child.type === FieldType.data) return undefined
  return inRecordAt<T>(
    key,
    {
      ...resolvedColumn<unknown>(rest, child, texts, {
        path: `${under}.${rest}`,
        beside: children,
        value: childComputed(field, rest),
      }),
      key: path,
    },
    field,
  )
}

function inRecordAt<T>(
  name: string,
  { currency, reads, can, value, display, sortField: _sort, ...column }: ResolvedColumn<unknown>,
  field: AnyField,
): ResolvedColumn<T> {
  const { can: outer } = visibleIn(field)
  const { fields: siblings } = saidOf(field)
  const isInside = (path: string) => siblings === undefined || (path.split(".")[0] ?? path) in siblings
  return {
    ...column,
    ...(currency === undefined
      ? {}
      : {
          currency: isFunction(currency)
            ? // Spec: a group's amount may be in its record's currency; a related record is one of its own.
              (row: unknown) => currency(valueAt(row, name), siblings === undefined ? undefined : row)
            : currency,
        }),
    ...(reads === undefined ? {} : { reads: reads.map((path) => (isInside(path) ? `${name}.${path}` : path)) }),
    ...(value === undefined
      ? {}
      : {
          value: (row: T) => {
            const held = valueAt(row, name)
            return held === undefined || held === null ? undefined : value(held)
          },
        }),
    ...(display === undefined
      ? {}
      : { display: (shown: unknown, row: T | undefined) => display(shown, valueAt(row, name)) }),
    ...(can === undefined && outer === undefined
      ? {}
      : { can: (context) => outer?.(context) !== false && can?.(context) !== false }),
  }
}

/**
 * The column a path reaches through a relation or a group, as the field it ends at shows itself: `customer.email`,
 * `customer.country.name`. `undefined` for a path that reaches nothing, or goes through a list.
 */
export function columnThrough<T>(
  path: string,
  fields: Fields,
  texts: FieldTexts,
  options: ThroughOptions,
): ResolvedColumn<T> | undefined {
  const reached = reachedBy(fields, path)
  if (reached === undefined) return undefined
  const { key, field, rest } = reached
  if (field.type === FieldType.group) return columnInGroup<T>(path, reached, texts, options)
  const relation = relationIn(key, field, fields)
  if (relation === undefined || saidOf(field).multiple === true) return undefined
  const [own] = relation.target().in(texts.locale).columns([rest])
  if (own === undefined) return undefined
  // Spec: a path that ends at another relation reads what that one shows.
  if (own.relation?.show !== undefined && own.relationPath === undefined) {
    const head = rest.split(".").slice(0, -1)
    const shown = columnThrough<T>(
      [relation.name, ...head, own.relation.name, own.relation.show].join("."),
      fields,
      texts,
      options,
    )
    if (shown === undefined) return undefined
    // Security: who may see the relation sees it's there; its record's name keeps the `can` of its own field.
    const { can } = inRecordAt<T>(relation.name, own, field)
    return { ...shown, can, named: own.relation }
  }
  // Spec: its place in the related resource's own list says nothing of this one.
  const { mobile: _mobile, link: _link, editable: _editable, cell: _cell, since: _since, ...shown } = own
  const place = options.under === undefined ? path : `${options.under}.${path}`
  return {
    ...inRecordAt<T>(relation.name, shown, field),
    key: path,
    label:
      wordsAt(texts, `fields.${place}`, undefined) ??
      `${labelOf(texts, options.under === undefined ? key : `${options.under}.${key}`, field)} · ${own.label}`,
    hidden: false,
    relation,
    relationPath: rest,
    ...(options.relationSort && own.sortField !== undefined ? { sortField: `${relation.name}.${own.sortField}` } : {}),
  }
}

/** The columns a relation adds to the list with its `columns`, by their path in the row. */
export function pathsAdded(key: string, field: AnyField, fields: Fields): string[] {
  const { columns } = saidOf(field)
  const relation = columns === undefined ? undefined : relationIn(key, field, fields)
  return relation === undefined ? [] : (columns ?? []).map((path) => `${relation.name}.${path}`)
}
