import type { DataLabels, FeatureLabels, ImportLabels, ViewLabels } from "../core/data-labels.ts"
import type { Resource } from "../resource/resource-types.ts"
import type { stdField } from "./standard.ts"

/** For a message's `{gender, select, …}`. */
export const Gender = { feminine: "f", masculine: "m", neuter: "n" } as const
export type Gender = (typeof Gender)[keyof typeof Gender]

export const IssueCode = {
  required: "required",
  minLength: "minLength",
  maxLength: "maxLength",
  minItems: "minItems",
  maxItems: "maxItems",
  min: "min",
  max: "max",
  multipleOf: "multipleOf",
  decimals: "decimals",
  email: "email",
  url: "url",
  pattern: "pattern",
  invalid: "invalid",
  mismatch: "mismatch",
  currency: "currency",
} as const
export type IssueCode = (typeof IssueCode)[keyof typeof IssueCode]

type Words<Labels> = {
  readonly [Key in keyof Labels]: Labels[Key] extends string
    ? string
    : Labels[Key] extends (...args: never[]) => unknown
      ? string
      : Words<Labels[Key]>
}

/** One ICU message per text of `DataLabels` and of each feature's labels. */
export type Messages = Words<Omit<DataLabels, "issues" | "errors"> & ViewLabels & ImportLabels & FeatureLabels> & {
  readonly issues: Readonly<Record<IssueCode, string>>
  /** `codes` words a backend's error codes, with `{field}` for a field's: `errors.codes.unknown_email`. */
  readonly errors: Words<DataLabels["errors"]> & { readonly codes?: Readonly<Record<string, string>> }
}

type DeepPartial<Value> = {
  readonly [Key in keyof Value]?: Value[Key] extends string ? string : DeepPartial<Value[Key]>
}

type ResourceOwnMessages = {
  readonly one?: string
  readonly other?: string
  readonly gender?: string
  /** When "New {one}" doesn't fit. */
  readonly create?: string
  readonly fields?: Readonly<Record<string, unknown>>
  readonly descriptions?: Readonly<Record<string, string>>
  readonly values?: Readonly<Record<string, Readonly<Record<string, string>>>>
  readonly groups?: Readonly<Record<string, string>>
  /** By the action id after `<key>.`. */
  readonly actions?: Readonly<Record<string, string>>
  /** What an action did, after the person's name in the record's history, by the action's name: "approved it". */
  readonly did?: Readonly<Record<string, string>>
  /** A stage an action in the history was done in: "Finance". */
  readonly steps?: Readonly<Record<string, string>>
  readonly tabs?: Readonly<Record<string, string>>
  readonly sections?: Readonly<Record<string, string>>
  /** The form's submit button by stage: `create`, `edit`. */
  readonly submit?: Readonly<Record<string, string>>
  /** The sentence after a save by stage, with `{title}` and the record's plain fields. */
  readonly success?: Readonly<Record<string, string>>
  /** The sentence above a list with a `summary`, with its plain fields: "{inUse} of {slots} slots in use". */
  readonly summary?: string
  /** A backend code worded for one field, by field path and code, with `{field}` and the error's `params`. */
  readonly errors?: Readonly<Record<string, Readonly<Record<string, string>>>>
}

/**
 * Under `resources.<key>`. Any of the package's own texts there words it for this resource's blocks, with the same
 * values: `notFound: "Task not found."`, `editConflict: { changed: "…" }`, `confirmRemove: "Delete task?"`.
 */
export type ResourceMessages = DeepPartial<Omit<Messages, keyof ResourceOwnMessages>> & ResourceOwnMessages

export type MessagesInput = DeepPartial<Messages> & {
  /** A field's word for every resource that doesn't word it under `resources.<key>.fields` (`stdField`). */
  readonly fields?: Readonly<Record<string, string>>
  /** A state's word where it differs from the action's (`stdState`). */
  readonly states?: Readonly<Record<string, string>>
  readonly resources?: Readonly<Record<string, ResourceMessages>>
  readonly [key: string]: unknown
}

type Primitive = string | number | boolean | bigint | null | undefined | Date

type Literals<Value> = string extends Value ? never : Value extends string ? Value : never

type Labelled<Row> = {
  [Key in Exclude<keyof Row & string, "id">]-?: NonNullable<Row[Key]> extends Primitive | readonly Primitive[]
    ? Key
    : never
}[Exclude<keyof Row & string, "id">]

type Enums<Row> = {
  [Key in keyof Row & string]-?: [Literals<NonNullable<Row[Key]>>] extends [never] ? never : Key
}[keyof Row & string]

type SharedField = keyof typeof stdField

type StrictFields<Row> = { readonly [Key in Exclude<Labelled<Row>, SharedField>]: string } & {
  readonly [Key in Extract<Labelled<Row>, SharedField>]?: string
} & Readonly<Record<string, unknown>>

type StrictResource<Row> = Omit<ResourceMessages, "one" | "other" | "fields" | "values"> & {
  readonly one: string
  readonly other: string
} & ([Exclude<Labelled<Row>, SharedField>] extends [never]
    ? { readonly fields?: StrictFields<Row> }
    : { readonly fields: StrictFields<Row> }) &
  ([Enums<Row>] extends [never]
    ? { readonly values?: ResourceMessages["values"] }
    : { readonly values: { readonly [Key in Enums<Row>]: Readonly<Record<Literals<NonNullable<Row[Key]>>, string>> } })

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (
  value: infer Intersection,
) => void
  ? Intersection
  : never

type ResourcesCatalog<Resources extends readonly unknown[]> = UnionToIntersection<
  {
    [Index in keyof Resources]: Resources[Index] extends Resource<infer Row, infer _Id, infer _Filter, infer Key>
      ? { readonly [Name in Key]: StrictResource<Row> }
      : never
  }[number]
>

export type StrictMessages<Resources extends readonly unknown[]> = Messages & {
  readonly resources: ResourcesCatalog<Resources>
  readonly [key: string]: unknown
}
