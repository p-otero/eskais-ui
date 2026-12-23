import { ColumnKind, FieldKind } from "../core/constants.ts"
import { isString } from "../core/guards.ts"
import { resolveText } from "../i18n/locale.ts"
import { resolveMoney } from "../money/amount.ts"
import { shownBy } from "../permissions/permissions.ts"
import type { ResolvedColumn } from "../resource/resource-resolved.ts"
import { ChoiceControl, ChoiceLook, FieldType, FlagControl, ImageLook, TextFormat } from "./field-constants.ts"
import { relationIn } from "./field-relations.ts"
import { rulesOf } from "./field-rules.ts"
import { childComputed, columnOptions, currencyPaths, isReadable, saidOf, valuesIn } from "./field-said.ts"
import { choicesOf, labelOf, wordsAt, type FieldTexts } from "./field-words.ts"
import { hasUi, type AnyField, type Fields } from "./field.ts"

function choiceColumnKind(field: AnyField): ColumnKind {
  const said = saidOf(field)
  if (said.multiple === true) return ColumnKind.tags
  if (said.look === ChoiceLook.status) return ColumnKind.status
  if (said.look === ChoiceLook.badge) return ColumnKind.badge
  if (said.look === ChoiceLook.text) return ColumnKind.text
  return valuesIn(said)?.tones === undefined ? ColumnKind.badge : ColumnKind.status
}

const columnKinds: Partial<Record<FieldType, ColumnKind>> = {
  [FieldType.number]: ColumnKind.number,
  [FieldType.money]: ColumnKind.currency,
  [FieldType.date]: ColumnKind.date,
  [FieldType.tags]: ColumnKind.tags,
  [FieldType.flag]: ColumnKind.boolean,
  [FieldType.file]: ColumnKind.link,
}

/** How a field's column reads: what the table, a file and an agent format it as. */
export function columnKindIn(field: AnyField): ColumnKind {
  const said = saidOf(field)
  if (field.type === FieldType.choice) return choiceColumnKind(field)
  if (field.type === FieldType.datetime) return said.relative === true ? ColumnKind.relativeTime : ColumnKind.datetime
  if (field.type === FieldType.image) return said.look === ImageLook.avatar ? ColumnKind.avatar : ColumnKind.link
  if (field.type === FieldType.text && said.format === TextFormat.url) return ColumnKind.link
  return columnKinds[field.type] ?? ColumnKind.text
}

const textKinds: Partial<Record<TextFormat, FieldKind>> = {
  [TextFormat.multiline]: FieldKind.textarea,
  [TextFormat.markdown]: FieldKind.markdown,
  [TextFormat.email]: FieldKind.email,
  [TextFormat.password]: FieldKind.password,
}

const fieldKinds: Record<FieldType, FieldKind> = {
  [FieldType.text]: FieldKind.text,
  [FieldType.number]: FieldKind.number,
  [FieldType.money]: FieldKind.currency,
  [FieldType.date]: FieldKind.date,
  [FieldType.datetime]: FieldKind.datetime,
  [FieldType.time]: FieldKind.time,
  [FieldType.duration]: FieldKind.duration,
  [FieldType.color]: FieldKind.color,
  [FieldType.tags]: FieldKind.tags,
  [FieldType.recurrence]: FieldKind.recurrence,
  [FieldType.choice]: FieldKind.select,
  [FieldType.flag]: FieldKind.switch,
  [FieldType.file]: FieldKind.file,
  [FieldType.image]: FieldKind.image,
  [FieldType.relation]: FieldKind.resource,
  [FieldType.lines]: FieldKind.rows,
  [FieldType.group]: FieldKind.object,
  [FieldType.data]: FieldKind.text,
}

const radioChoices = 3

/** What a field is typed or chosen with. */
export function fieldKindIn(field: AnyField): FieldKind {
  const said = saidOf(field)
  if (field.type === FieldType.text) return (said.format && textKinds[said.format]) ?? FieldKind.text
  if (field.type === FieldType.flag)
    return said.control === FlagControl.checkbox ? FieldKind.checkbox : FieldKind.switch
  if (field.type !== FieldType.choice) return fieldKinds[field.type]
  if (said.multiple === true) return FieldKind.checkbox
  if (said.control === ChoiceControl.radio) return FieldKind.radio
  if (said.control === ChoiceControl.select) return FieldKind.select
  const count = said.offered?.length ?? valuesIn(said)?.list.length
  return count !== undefined && count <= radioChoices ? FieldKind.radio : FieldKind.select
}

/** A money field's currency and units, over the app's; nothing for any other. */
export function moneyIn(field: AnyField, name: string) {
  const money = rulesOf(field.type)?.money
  return money === undefined ? {} : resolveMoney([money({}, saidOf(field), name)])
}

/** Whether the person sees it: always without a `can`. */
export function visibleIn(field: AnyField): { can?: NonNullable<ResolvedColumn<unknown>["can"]> } {
  const { can } = saidOf(field)
  return can === undefined ? {} : { can: shownBy(can) }
}

type ColumnPlace<T> = {
  /** Its place in the definition, for its words: `lines.quantity`. */
  path: string
  /** The fields beside it, for the name a loaded relation takes. */
  beside: Fields
  /** A computed column's. */
  value?: ((row: T) => unknown) | undefined
}

// Spec: which of the row's records the function reads can't be known, so its column asks for each one with `load`.
const loadedBeside = (fields: Fields): string[] =>
  Object.keys(fields).filter((key) => saidOf(fields[key]!).load === true)

/** A field as the column that shows it, worded in the texts' language. */
export function resolvedColumn<T>(
  key: string,
  field: AnyField,
  texts: FieldTexts,
  { path, beside, value }: ColumnPlace<T>,
): ResolvedColumn<T> {
  const said = saidOf(field)
  const { optional, width, align, mobile, link, editable, empty } = columnOptions(said)
  const { display, sortable, fields } = said
  const readsRow = display !== undefined && display.length > 1
  const reads = [...currencyPaths(field), ...(value !== undefined || readsRow ? loadedBeside(beside) : [])]
  const options = choicesOf(texts, path, field)
  const relation = relationIn(key, field, beside)
  const tones = valuesIn(said)?.tones
  return {
    key,
    label: labelOf(texts, path, field),
    kind: columnKindIn(field),
    field: fieldKindIn(field),
    hidden: optional === true,
    ...(tones === undefined ? {} : { tones }),
    ...(empty === undefined ? {} : { empty: wordsAt(texts, `empty.${path}`, empty) ?? "" }),
    // Spec: the server can't sort by what it doesn't have, unless the field says its name for it.
    ...(sortable === undefined || sortable === false || (value !== undefined && !isString(sortable))
      ? {}
      : { sortField: isString(sortable) ? sortable : key }),
    ...(value === undefined ? {} : { value, sortsLoaded: sortable === true }),
    ...(width === undefined ? {} : { width }),
    ...(align === undefined ? {} : { align }),
    ...(mobile === undefined ? {} : { mobile }),
    ...(link === undefined ? {} : { link }),
    ...(editable === true ? { editable } : {}),
    ...(options === undefined ? {} : { options }),
    ...(relation === undefined ? {} : { relation }),
    ...(reads.length === 0 ? {} : { reads }),
    ...visibleIn(field),
    ...moneyIn(field, texts.key(`fields.${path}`)),
    ...(hasUi(field.ui) ? { ui: field.ui } : {}),
    ...(display === undefined
      ? {}
      : {
          display: (shown: unknown, row: T | undefined) => {
            if (row === undefined && readsRow) return undefined
            return shown === undefined || shown === null ? "" : resolveText(display(shown, row), texts.locale)
          },
        }),
    ...(fields === undefined ? {} : { columns: childColumns(field, texts, path) }),
  }
}

/** The columns of a line or a group: each child as its own field shows it. */
export function childColumns<T = Record<string, unknown>>(
  parent: AnyField,
  texts: FieldTexts,
  path: string,
): ResolvedColumn<T>[] {
  const { fields = {} } = saidOf(parent)
  return Object.entries(fields).flatMap(([key, field]) =>
    isReadable(field) && saidOf(field).column !== false
      ? [
          resolvedColumn<T>(key, field, texts, {
            path: `${path}.${key}`,
            beside: fields,
            value: childComputed(parent, key),
          }),
        ]
      : [],
  )
}
