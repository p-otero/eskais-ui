import type { CanContext } from "../permissions/permissions.ts"
import type { Align, ColumnKind, CreateMode, FieldKind, FilterKind, JsonType, MobileSlot } from "../core/constants.ts"
import type { FieldUi } from "../field/field.ts"
import type { FieldCheck } from "../forms/field-checks.ts"
import type { LinesLayout, LinesTotal } from "../forms/lines.ts"
import type { Amount } from "../money/amount.ts"
import type { SeriesFieldOptions } from "../recurrence/recurrence.ts"
import type { Upload } from "../upload/upload.ts"
import type {
  AnyResource,
  Option,
  OptionsLoader,
  ResolvedRelation,
  ResourceFieldContext,
  ToneName,
} from "./resource-types.ts"

export type ResolvedColumn<T> = Amount & {
  key: string
  label: string
  kind: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  empty?: string
  cell?: (row: T) => unknown
  sortField?: string
  hidden: boolean
  width?: string
  align?: Align
  mobile?: MobileSlot | false
  options?: readonly Option[]
  field?: FieldKind
  relation?: ResolvedRelation
  /** `name` in `customer.name`. */
  relationPath?: string
  /** The relation a path ends at: what the column shows names its record, by the related resource's own `can`. */
  named?: ResolvedRelation
  /** What it reads of the row past its own value: a currency through a relation, `invoice.currency`. */
  reads?: readonly string[]
  /** Whether the person sees it. */
  can?: ((context: CanContext) => boolean) | undefined
  link?: boolean
  editable?: boolean
  /** On the state's column: the field with the instant the record entered it. */
  since?: string
  /** A computed column's value. */
  value?: (row: T) => unknown
  /** Whether a computed column sorts the loaded page, which the server can't sort by it. */
  sortsLoaded?: boolean
  /** Its cell and filter, from the field it was declared with. */
  ui?: FieldUi
  /** The text in place of the value, worded; `undefined` for a total, which has no row, where it reads one. */
  display?: (value: unknown, row: T | undefined) => string | undefined
  /** For lines and a group: each child, as the cell of its own field shows it. */
  columns?: readonly ResolvedColumn<Record<string, unknown>>[]
}

/** `currencyOf(field, values, record)` reads its currency, and `shownField` its limits as people see them. */
export type ResolvedField<T> = Amount & {
  /** What a body sends it under. */
  key: string
  /** The field's own key, when `key` is its `input`: `customer` for `customer_id`. */
  field?: string
  label: string
  kind: FieldKind
  description?: string
  placeholder?: string
  required: boolean
  /** A list a create sends even when it holds nothing; `required` is one that may not be empty. */
  asked?: boolean
  resource?: () => AnyResource
  create?: boolean | CreateMode
  multiple: boolean
  options?: readonly Option[] | OptionsLoader
  /** Without `context`, the field's own function is asked with no session. */
  readOnly: (row: T | undefined, context?: ResourceFieldContext<T>) => boolean
  hidden: (values: Partial<T>, context?: ResourceFieldContext<T>) => boolean
  /** Whether a rule says when it shows: then `required` is while it does, and what's hidden isn't sent. */
  ruled?: boolean
  /** For a text, whether it's sent without the spaces at its ends. */
  trim?: boolean
  colSpan: 1 | 2
  min?: number
  max?: number
  /** The schema's, for a number: `numberStep(field)` says how far the arrows move. */
  multipleOf?: number
  valueType?: JsonType
  /** An array's item type: a multiple choice over numbers gives back numbers. */
  itemType?: JsonType
  relation?: ResolvedRelation
  /** What its amounts read of the record through a relation: `invoice.currency`. */
  reads?: readonly string[]
  /** For `FieldKind.rows` and `FieldKind.object`. */
  fields?: readonly ResolvedField<Record<string, unknown>>[]
  group?: string
  groupDescription?: string
  /** Whether the person sees it. */
  can?: ((context: CanContext) => boolean) | undefined
  upload?: Upload<unknown>
  altField?: string
  total?: LinesTotal
  layout?: LinesLayout
  transient?: boolean
  validate?: FieldCheck
  series?: SeriesFieldOptions
  /** Its control, from the field it was declared with. */
  ui?: FieldUi
}

export type ResolvedFilter = Amount & {
  key: string
  label: string
  kind: FilterKind
  /** Several values at once. */
  multiple?: boolean
  options?: readonly Option[]
  tokens?: readonly Option[]
  allLabel?: string
  resource?: () => AnyResource
  relation?: ResolvedRelation
  default?: unknown
  /** Whether the person sees it. */
  can?: ((context: CanContext) => boolean) | undefined
  /** Its filter control, from the field it was declared with. */
  ui?: FieldUi
}
