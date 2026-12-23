import { type ReadSchema } from "./schema.ts"
import { type Expression } from "./project.ts"
import { type FieldFunction } from "./writer.ts"
/** A column, a field or a filter as an object literal: its options by name. */
export type Options = ReadonlyMap<string, Expression>

/** Everything the old lists said of one key. */
export type Told = {
  readonly key: string
  readonly column?: Options | undefined
  readonly field?: Options | undefined
  readonly filter?: Options | undefined
  readonly read?: ReadSchema | undefined
  /** What a create or an edit takes under this key. */
  readonly input?: ReadSchema | undefined
  readonly relation?:
    | {
        readonly target: string
        /** The definition it reads. */
        readonly at?: Expression | undefined
        readonly show: string
        readonly load: boolean
        readonly multiple?: boolean
        readonly extra?: readonly string[]
        /** More of the related record in the list, by path. */
        readonly columns?: readonly string[]
      }
    | undefined
  readonly children?: Children | undefined
}

/** The fields of a line or a group as they're written, and the rules `lines` and `group` take over them. */
export type Children = { readonly list: boolean; readonly fields: string; readonly rules: readonly string[] }

export type Placed = {
  readonly inList: boolean
  readonly optionalColumn: boolean
  readonly inForm: boolean
  /** Nothing of the definition is written, so no field needs to say it's read. */
  readonly readOnly: boolean
  /** The schema stays beside the fields, so what it checks isn't said again. */
  readonly schemaStays: boolean
  /** Where the catalog words it: `resources.orders`, `settings.store`. */
  readonly place: string | undefined
  /** The rules over the record that the definition around it has a place for: none for a line's field. */
  readonly takes: Rules
  /** It's a field of a record inside the record, so the record's schema doesn't have it under its key. */
  readonly inside?: boolean
  /** An action's input: whether its form opens with a value for it, which an empty text is. */
  readonly opened?: Opened
  /** The keys of the form it's in, for a field that repeats another. */
  readonly beside?: readonly string[]
  /** The name each loaded record has in the row, by the name its relation had. */
  readonly loaded?: ReadonlyMap<string, string>
}

export const Opened = { yes: "yes", no: "no", unknown: "unknown" } as const
export type Opened = (typeof Opened)[keyof typeof Opened]

export type Rules = {
  readonly check: boolean
  readonly hidden: boolean
  readonly locked: boolean
  /** They're a line's or a group's: over its own values, beside the record's. */
  readonly inner?: boolean
}

export const recordRules: Rules = { check: true, hidden: true, locked: true }

export const noRules: Rules = { check: false, hidden: false, locked: false }

export const innerRules: Rules = { check: false, hidden: true, locked: true, inner: true }

export type Draft = {
  readonly key: string
  readonly code: string
  readonly todos: readonly string[]
  /** What the schema said above the property. */
  readonly comment?: string
  /** Rules the definition takes, not the field. */
  readonly check?: string | undefined
  readonly hidden?: string | undefined
  readonly locked?: string | undefined
}

/** A field function's call before it is written, so an option can join the ones it has. */
export type FieldCall = {
  readonly fn: FieldFunction
  /** What goes before the options: a choice's values, a relation's resource. */
  readonly first: readonly string[]
  readonly options: readonly string[]
}

export type FieldDraft = Draft & { readonly call: FieldCall }

/** What 0.12's `as:` named, in a column, a field or a filter. */
export const OldKind = {
  text: "text",
  email: "email",
  currency: "currency",
  relativeTime: "relativeTime",
  boolean: "boolean",
  status: "status",
  badge: "badge",
  avatar: "avatar",
  link: "link",
  select: "select",
  radio: "radio",
  checkbox: "checkbox",
  switch: "switch",
  multiSelect: "multiSelect",
  dateRange: "dateRange",
  numberRange: "numberRange",
  resource: "resource",
  rows: "rows",
  object: "object",
  search: "search",
} as const

/** What 0.12 gave a rule besides its first argument. */
export const RuleName = { row: "row", values: "values", session: "session" } as const
export type RuleName = (typeof RuleName)[keyof typeof RuleName]

/** The record around a line or a group, for a rule of one of its fields. */
export const recordName = "record"

const rowName = RuleName.row

/** A rule's `row` under the name its body has for it: `row`, or `row: order`. */
export const asRow = (name: string) => (name === rowName ? rowName : `${rowName}: ${name}`)
