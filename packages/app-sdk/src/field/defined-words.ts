import { FormStage, ColumnKind } from "../core/constants.ts"
import { isString } from "../core/guards.ts"
import { readable } from "../core/readable.ts"
import { resolveText, type Text } from "../i18n/locale.ts"
import { declaresMoney, resolveMoney } from "../money/amount.ts"
import type { ResolvedColumn, ResolvedField, ResolvedFilter } from "../resource/resource-resolved.ts"
import { canContextOf, shownBy, type CanContext } from "../permissions/permissions.ts"
import type { ColumnDef, ResourceFieldContext } from "../resource/resource-types.ts"
import { wordedCell } from "../resource/worded-cell.ts"
import { FieldType, Stage } from "./field-constants.ts"
import { childColumns, resolvedColumn } from "./field-column.ts"
import { relationIn } from "./field-relations.ts"
import { resolvedFilters } from "./field-filter.ts"
import { resolvedFields } from "./field-form.ts"
import { columnThrough, pathsAdded } from "../resource/relation-support.ts"
import { inputKeyOf, isReadable, saidOf } from "./field-said.ts"
import { labelOf, wordsAt, type FieldTexts } from "./field-words.ts"
import type { AnyField, Fields } from "./field.ts"

const asked = <T>(context: ResourceFieldContext<T>) => ({ ...context, ...canContextOf(context.session) })

type Rule<T> = (values: Partial<T>, context: ResourceFieldContext<T> & CanContext) => boolean

/** What a definition says of its fields, past each one's own options. */
export type DefinedFields<T> = {
  readonly fields: Fields
  /** Fields the record's page leaves out: an id nobody asked to show that a filter or a sort reads. */
  readonly offRecord?: readonly string[]
  readonly computed: Readonly<Record<string, ((row: T) => unknown) | undefined>>
  readonly filterFields: Fields
  readonly hidden: Readonly<Record<string, Rule<T> | undefined>>
  readonly locked: Readonly<Record<string, Rule<T> | undefined>>
  /** Whether the server sorts by a related record's field. */
  readonly relationSort: boolean
  readonly groups: readonly { id: string; label?: Text; description?: Text; fields: readonly string[] }[]
  /** The state's column, and the field with the instant the record entered it. */
  readonly states: { field: string; since: string } | undefined
}

/** A definition's columns, fields and filters, resolved in one language. */
export type DefinedWords<T> = {
  columns(chosen?: readonly (string | ColumnDef<T>)[]): ResolvedColumn<T>[]
  recordColumns(): ResolvedColumn<T>[]
  embeddedColumns(name: string): ResolvedColumn<unknown>[]
  formFields(stage: FormStage): ResolvedField<T>[]
  filters(): ResolvedFilter[]
  fieldLabel(path: string): string | undefined
}

function fieldAt(fields: Fields, path: string): AnyField | undefined {
  const [head = "", ...rest] = path.split(".")
  const field = fields[head] ?? Object.entries(fields).find(([key, each]) => inputKeyOf(key, each) === head)?.[1]
  return field === undefined || rest.length === 0 ? field : fieldAt(saidOf(field).fields ?? {}, rest.join("."))
}

// Security: a loaded relation is also named as its record, `customer` for `customerId`, and its column says who sees it.
const relationNamed = (fields: Fields, name: string): string | undefined =>
  Object.entries(fields).find(([key, field]) => relationIn(key, field, fields)?.name === name)?.[0]

const unshown = (key: string) =>
  `"${key}" is \`data\`, which nothing shows. Declare it with the function of what it holds, like \`${key}: text({ column: false })\`, to name it in a table or an export.`

export function definedWords<T>(definition: DefinedFields<T>, texts: FieldTexts): DefinedWords<T> {
  const { fields, offRecord = [], computed, filterFields, hidden, locked, groups, states, relationSort } = definition
  const columnAt = (key: string): ResolvedColumn<T> | undefined => {
    const field = fields[key]
    if (field === undefined) {
      const owner = relationNamed(fields, key)
      const column = owner === undefined ? undefined : columnAt(owner)
      return column === undefined ? columnThrough<T>(key, fields, texts, { relationSort }) : { ...column, key }
    }
    return {
      ...resolvedColumn<T>(key, field, texts, { path: key, beside: fields, value: computed[key] }),
      ...(states?.field === key ? { since: states.since } : {}),
    }
  }

  const shown = (isShown: (field: AnyField, key: string) => boolean) =>
    Object.entries(fields).flatMap(([key, field]) =>
      isReadable(field)
        ? [...(isShown(field, key) ? [key] : []), ...pathsAdded(key, field, fields)].flatMap(
            (path) => columnAt(path) ?? [],
          )
        : [],
    )

  function chosenColumn(entry: string | ColumnDef<T>): ResolvedColumn<T> {
    const def: ColumnDef<T> = isString(entry) ? { key: entry } : entry
    const { key, label, empty, cell, value, as, sortable, hidden: isHidden, ...rest } = def
    const { width, align, mobile, link, editable, can, tones } = rest
    if (fields[key]?.type === FieldType.data && value === undefined) throw new TypeError(unshown(key))
    const own = columnAt(key) ?? {
      key,
      label: wordsAt(texts, `fields.${key}`, undefined) ?? readable(key),
      kind: ColumnKind.text,
      hidden: false,
    }
    return {
      ...own,
      // Spec: a column a screen names is shown, also one that's optional in the list.
      hidden: isHidden ?? (isString(entry) ? false : own.hidden),
      ...(declaresMoney(def) ? { kind: ColumnKind.currency, ...resolveMoney([def, own]) } : {}),
      ...(as === undefined ? {} : { kind: as }),
      ...(label === undefined ? {} : { label: resolveText(label, texts.locale) }),
      ...(empty === undefined ? {} : { empty: resolveText(empty, texts.locale) }),
      ...(cell === undefined ? {} : { cell: wordedCell(cell, texts.locale) }),
      ...(value === undefined ? {} : { value, sortsLoaded: sortable !== false }),
      ...(sortable === undefined || sortable === false ? {} : { sortField: isString(sortable) ? sortable : key }),
      ...(width === undefined ? {} : { width }),
      ...(align === undefined ? {} : { align }),
      ...(mobile === undefined ? {} : { mobile }),
      ...(link === undefined ? {} : { link }),
      ...(editable === undefined ? {} : { editable }),
      ...(can === undefined ? {} : { can: shownBy(can) }),
      ...(tones === undefined ? {} : { tones }),
    }
  }

  function groupOf(key: string) {
    const group = groups.find((each) => each.fields.includes(key))
    if (group === undefined) return {}
    const description = wordsAt(texts, `groupDescriptions.${group.id}`, group.description)
    return {
      group: wordsAt(texts, `groups.${group.id}`, group.label) ?? readable(group.id),
      ...(description === undefined ? {} : { groupDescription: description }),
    }
  }

  // Spec: a group sits where its first field is, with its others behind it in the group's order.
  function inGroups(all: readonly ResolvedField<T>[]): ResolvedField<T>[] {
    const nameOf = (field: ResolvedField<T>) => field.field ?? field.key
    const placed = new Set<string>()
    return all.flatMap((field) => {
      if (placed.has(nameOf(field))) return []
      const group = groups.find((each) => each.fields.includes(nameOf(field)))
      const members = (group?.fields ?? []).flatMap((key) => all.find((each) => nameOf(each) === key) ?? [])
      const together = group === undefined ? [field] : members
      for (const member of together) placed.add(nameOf(member))
      return together
    })
  }

  return {
    columns: (chosen) =>
      chosen === undefined ? shown((field) => saidOf(field).column !== false) : chosen.map(chosenColumn),
    recordColumns: () =>
      shown((_field, key) => !offRecord.includes(key)).map((column) => ({ ...column, hidden: false })),
    embeddedColumns(name) {
      const field = fields[name]
      if (field?.type !== FieldType.lines && field?.type !== FieldType.group) return []
      return childColumns<unknown>(field, texts, name)
    },
    formFields(stage) {
      const all = resolvedFields<T>(fields, stage === FormStage.create ? Stage.create : Stage.update, texts)
      return inGroups(
        all.map((field) => {
          const key = field.field ?? field.key
          const [hides, locks] = [hidden[key], locked[key]]
          return {
            ...field,
            ...groupOf(key),
            ...(hides === undefined
              ? {}
              : {
                  ruled: true,
                  hidden: (values: Partial<T>, context?: ResourceFieldContext<T>) =>
                    hides(values, asked(context ?? { row: undefined, values, session: undefined })),
                }),
            ...(locks === undefined
              ? {}
              : {
                  readOnly: (row: T | undefined, context?: ResourceFieldContext<T>) =>
                    field.readOnly(row, context) ||
                    locks(
                      context?.values ?? row ?? {},
                      asked(context ?? { row, values: row ?? {}, session: undefined }),
                    ),
                }),
          }
        }),
      )
    },
    filters: () => resolvedFilters(fields, filterFields, texts),
    fieldLabel(path) {
      const field = fieldAt(fields, path) ?? filterFields[path]
      return field === undefined ? wordsAt(texts, `fields.${path}`, undefined) : labelOf(texts, path, field)
    },
  }
}
