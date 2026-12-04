import type { DataLabels } from "../core/data-labels.ts"
import type { Resource } from "../resource/resource-types.ts"

/** A resource's grammatical gender, for a `select` in a message: `{gender, select, f {Nueva} other {Nuevo}}`. */
export const Gender = { feminine: "f", masculine: "m", neuter: "n" } as const
export type Gender = (typeof Gender)[keyof typeof Gender]

/** The schema issues a catalog's `issues` words: `"minLength": "Use at least {min} characters."`. */
export const IssueCode = {
  required: "required",
  minLength: "minLength",
  maxLength: "maxLength",
  minItems: "minItems",
  maxItems: "maxItems",
  min: "min",
  max: "max",
  email: "email",
  url: "url",
  pattern: "pattern",
  invalid: "invalid",
} as const
export type IssueCode = (typeof IssueCode)[keyof typeof IssueCode]

type Words<Labels> = {
  readonly [Key in keyof Labels]: Labels[Key] extends string
    ? string
    : Labels[Key] extends (...args: never[]) => unknown
      ? string
      : Words<Labels[Key]>
}

/** Every generic message, as `@eskais/app-sdk/locales/en.json` holds them: one ICU message per `DataLabels` text. */
export type Messages = Words<Omit<DataLabels, "issues">> & { readonly issues: Readonly<Record<IssueCode, string>> }

type DeepPartial<Value> = {
  readonly [Key in keyof Value]?: Value[Key] extends string ? string : DeepPartial<Value[Key]>
}

/** What a catalog says about one resource, under `resources.<key>`. */
export type ResourceMessages = {
  readonly one?: string
  readonly other?: string
  readonly gender?: string
  /** The New button's text, when "New {one}" doesn't fit. */
  readonly create?: string
  /** Field and column labels, by key: `"fields": { "placedAt": "Fecha" }`. */
  readonly fields?: Readonly<Record<string, unknown>>
  /** Field descriptions, by key. */
  readonly descriptions?: Readonly<Record<string, string>>
  /** Each enum value's text, by field: `"values": { "status": { "pending": "Pendiente" } }`. */
  readonly values?: Readonly<Record<string, Readonly<Record<string, string>>>>
  /** Field group legends, by group id. */
  readonly groups?: Readonly<Record<string, string>>
  /** The resource's actions, by the id after `<key>.`: `"actions": { "cancel": "Cancelar" }`. */
  readonly actions?: Readonly<Record<string, string>>
  /** The record page's own tabs and sections, by id. */
  readonly tabs?: Readonly<Record<string, string>>
  readonly sections?: Readonly<Record<string, string>>
}

/** A catalog to merge over a base: any generic message, the app's resources and the app's own keys for `msg()`. */
export type MessagesInput = DeepPartial<Messages> & {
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

type StrictResource<Row> = Omit<ResourceMessages, "one" | "other" | "fields" | "values"> & {
  readonly one: string
  readonly other: string
  readonly fields: { readonly [Key in Labelled<Row>]: string } & Readonly<Record<string, unknown>>
} & ([Enums<Row>] extends [never]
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

/** `defineLocale.strict`'s catalog: every message, and every name, field and enum value of `Resources`. */
export type StrictMessages<Resources extends readonly unknown[]> = Messages & {
  readonly resources: ResourcesCatalog<Resources>
  readonly [key: string]: unknown
}
