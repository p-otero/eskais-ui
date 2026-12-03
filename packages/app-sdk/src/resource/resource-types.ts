import type {
  Align,
  ColumnKind,
  CreateMode,
  FieldKind,
  FilterKind,
  FormStage,
  JsonType,
  MobileSlot,
  ResourceAction,
  ResourceScreen,
} from "../core/constants.ts"
import type { PageSourceLike, ResourceService, SortSpec } from "../core/contracts.ts"
import type { Allowed, Refusal } from "../core/refusal.ts"
import type { Introspect, SchemaProperty, StandardSchema } from "./schema.ts"
import type { Session } from "../session/session.ts"

type Primitive = string | number | boolean | bigint | symbol | null | undefined | Date

/** A dotted path into `T`, two levels deep: `"name"`, `"country.name"`. */
export type Path<T, Depth extends unknown[] = []> = Depth["length"] extends 2
  ? never
  : T extends Primitive | readonly unknown[]
    ? never
    : {
        [Key in keyof T & string]:
          | Key
          | (NonNullable<T[Key]> extends Primitive | readonly unknown[]
              ? never
              : `${Key}.${Path<NonNullable<T[Key]>, [...Depth, unknown]>}`)
      }[keyof T & string]

// oxlint-disable-next-line typescript/no-explicit-any -- a reference to another resource must accept any row type; nothing reads its rows through this type
export type AnyResource = Resource<any, any, any>

export type ToneName = string

export type Option = { value: string; label: string }

export type ColumnDef<T> = {
  key: Path<T> | (string & {})
  label?: string
  as?: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  cell?: (row: T) => unknown
  /** `true` sorts by the key on the server; a string names the server's sort field. */
  sortable?: boolean | string
  hidden?: boolean
  width?: string
  align?: Align
  /** Where the value goes in `ResourceList` and narrow screens; `false` leaves it out. */
  mobile?: MobileSlot | false
}

export type FieldDef<T> = {
  key: Path<T> | (string & {})
  label?: string
  description?: string
  placeholder?: string
  as?: FieldKind
  /** For `FieldKind.resource`: a function, so two resources can point at each other. */
  resource?: () => AnyResource
  /** For `FieldKind.resource`: offers to create what's typed, from the text or (`CreateMode.form`) in a form. */
  create?: boolean | CreateMode
  multiple?: boolean
  options?: readonly Option[] | (() => Promise<readonly Option[]>)
  readOnly?: boolean | ((row: T | undefined) => boolean)
  hidden?: boolean | ((values: Partial<T>) => boolean)
  only?: FormStage
  render?: (field: unknown) => unknown
  colSpan?: 1 | 2
}

export type FieldGroup<T> = { group: string; description?: string; fields: FieldDef<T>[] }

export type FilterDef<F> = {
  key: keyof F & string
  label?: string
  as?: FilterKind
  resource?: () => AnyResource
  options?: readonly Option[]
  default?: F[keyof F]
}

export type ResourceShortcuts = { list?: string; create?: string }

export type ResourceLabel = { one: string; other: string } | ((count: number) => string)

export type ResourceRoutes<Id> = {
  base?: string
  create?: string
  edit?: string
  detail?: (props: { id: Id }) => unknown
}

export type ResourceAudit<T> = {
  createdAt?: keyof T & string
  createdBy?: keyof T & string
  updatedAt?: keyof T & string
  updatedBy?: keyof T & string
}

export type ResourceLabels = Partial<Record<string, unknown>>

export type ResourceOptions<T, Id, F> = {
  /** Stable: the cache key, the agents' tool names and saved views' URL. */
  key: string
  service: ResourceService<T, Id, F>
  schema?: StandardSchema<unknown, T>
  createSchema?: StandardSchema
  updateSchema?: StandardSchema
  id?: (row: T) => Id
  label: ResourceLabel
  icon?: unknown
  title?: (row: T) => string
  description?: (row: T) => string
  columns?: readonly ColumnDef<T>[]
  fields?: readonly (FieldDef<T> | FieldGroup<T>)[]
  filters?: readonly FilterDef<F>[]
  searchable?: boolean
  defaultSort?: readonly SortSpec[]
  can?: (action: ResourceAction, row?: T) => boolean | Refusal
  /** Its own actions, in its rows, records and routes; a function when they refer back to the resource. */
  actions?: readonly unknown[] | (() => readonly unknown[])
  routes?: ResourceRoutes<Id>
  /** How long data counts as fresh, in ms. Default 30 000. */
  staleTime?: number
  /** Shows "show deleted" and restore. Default: the service's `capabilities.restore`. */
  softDelete?: boolean
  audit?: ResourceAudit<T>
  search?: false | { to?: (row: T) => string }
  /** The most rows a browser export reads. Default 10 000. */
  exportLimit?: number
  /** Keys that go to the list (`navItem` uses it, `"g c"`) and open a new record on its page (`"n"`). */
  shortcuts?: ResourceShortcuts
  labels?: ResourceLabels
  /** Reads the schema's properties; Zod 4 by default. */
  introspect?: Introspect
}

export type ResolvedColumn<T> = {
  key: string
  label: string
  kind: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  cell?: (row: T) => unknown
  sortField?: string
  hidden: boolean
  width?: string
  align?: Align
  mobile?: MobileSlot | false
  options?: readonly Option[]
  /** The field's kind for the same key, so a cell shows a colour, a duration or an image as such. */
  field?: FieldKind
}

export type ResolvedField<T> = {
  key: string
  label: string
  kind: FieldKind
  description?: string
  placeholder?: string
  required: boolean
  resource?: () => AnyResource
  create?: boolean | CreateMode
  multiple: boolean
  options?: readonly Option[] | (() => Promise<readonly Option[]>)
  readOnly: (row: T | undefined) => boolean
  hidden: (values: Partial<T>) => boolean
  render?: (field: unknown) => unknown
  colSpan: 1 | 2
  min?: number
  max?: number
  /** The schema's type for the value, so a control writes it back as such (a duration as text or seconds). */
  valueType?: JsonType
  group?: string
  groupDescription?: string
}

export type ResolvedFilter = {
  key: string
  label: string
  kind: FilterKind
  options?: readonly Option[]
  resource?: () => AnyResource
  default?: unknown
}

export type ResourceMatch = { screen: ResourceScreen; id?: string }

export type Resource<T, Id = string, F = Record<string, unknown>> = {
  readonly key: string
  readonly options: ResourceOptions<T, Id, F>
  readonly service: ResourceService<T, Id, F>
  readonly schema: StandardSchema<unknown, T> | undefined
  readonly icon: unknown
  readonly staleTime: number
  readonly exportLimit: number
  readonly shortcuts: ResourceShortcuts
  readonly searchable: boolean
  readonly softDelete: boolean
  readonly defaultSort: readonly SortSpec[]
  readonly queryKey: readonly unknown[]
  label(count?: number): string
  title(row: T): string
  /** The field a row's title comes from when `title` isn't given: the schema's first text property. */
  readonly titleField: string | undefined
  /** A new record's values from a typed text, in `titleField`; `undefined` without one. */
  inputFromText(text: string): Partial<T> | undefined
  description(row: T): string | undefined
  idOf(row: T): Id
  idKey(id: Id): string
  parseId(raw: string): Id
  readonly source: PageSourceLike<T, F & { q?: string | undefined }>
  sourceFor(session: Session | undefined): PageSourceLike<T, F & { q?: string | undefined }>
  columns(): ResolvedColumn<T>[]
  fields(stage: FormStage): ResolvedField<T>[]
  filters(): ResolvedFilter[]
  properties(): readonly SchemaProperty[]
  /**
   * Reads a filter from outside TypeScript (the URL, an agent, a form) as the service's: a record keeps its keys and
   * the service checks them, anything else is no filter. `q` stays, as the search text.
   */
  filterOf(value: unknown): F & { q?: string | undefined }
  inputOf(value: unknown): Partial<T>
  check(action: ResourceAction, row?: T, session?: Session, notAllowed?: string): Allowed
  readonly routes: { base: string; create: string; edit: string }
  readonly paths: {
    list(): string
    create(): string
    detail(id: Id): string
    edit(id: Id): string
  }
  match(pathname: string): ResourceMatch | undefined
  actions(): readonly unknown[]
  readonly audit: ResourceAudit<T> | undefined
}
