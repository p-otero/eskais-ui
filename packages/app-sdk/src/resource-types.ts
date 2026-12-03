import type {
  Align,
  ColumnKind,
  FieldKind,
  FilterKind,
  FormStage,
  MobileSlot,
  ResourceAction,
  ResourceScreen,
} from "./constants.ts"
import type { PageSourceLike, ResourceService, SortSpec } from "./contracts.ts"
import type { Allowed, Refusal } from "./refusal.ts"
import type { Introspect, SchemaProperty, StandardSchema } from "./schema.ts"
import type { Session } from "./session.ts"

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

/** A resource of any row type, for references between resources (`resource: () => countries`). */
// oxlint-disable-next-line typescript/no-explicit-any -- a reference to another resource must accept any row type; nothing reads its rows through this type
export type AnyResource = Resource<any, any, any>

/** A tone name, as Eskais UI's `Tone`: `neutral`, `info`, `success`, `warning`, `destructive`, `violet`. */
export type ToneName = string

export type Option = { value: string; label: string }

export type ColumnDef<T> = {
  key: Path<T> | (string & {})
  label?: string
  as?: ColumnKind
  /** For `status` and `badge`: a tone per value, with keys from your domain's `as const` object. */
  tones?: Partial<Record<string, ToneName>>
  /** A cell of your own; it returns a React node in the blocks. */
  cell?: (row: T) => unknown
  /** `true` sorts by the key on the server; a string names the server's sort field. */
  sortable?: boolean | string
  /** Hidden by default; the column picker shows it. */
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
  multiple?: boolean
  options?: readonly Option[] | (() => Promise<readonly Option[]>)
  readOnly?: boolean | ((row: T | undefined) => boolean)
  hidden?: boolean | ((values: Partial<T>) => boolean)
  only?: FormStage
  /** A control of your own inside the `FormField`; it returns a React node in the blocks. */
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

export type ResourceLabel = { one: string; other: string } | ((count: number) => string)

export type ResourceRoutes<Id> = {
  base?: string
  create?: string
  edit?: string
  /** The component a record's route shows, instead of `ResourceDetail`. */
  detail?: (props: { id: Id }) => unknown
}

export type ResourceAudit<T> = {
  createdAt?: keyof T & string
  createdBy?: keyof T & string
  updatedAt?: keyof T & string
  updatedBy?: keyof T & string
}

/** Per-resource overrides of `DataLayer`'s labels, by name. */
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
  /** An icon component, for navigation, ⌘K and headers. */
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
  /** The server's sort field, when the column sorts. */
  sortField?: string
  hidden: boolean
  width?: string
  align?: Align
  mobile?: MobileSlot | false
  options?: readonly Option[]
}

export type ResolvedField<T> = {
  key: string
  label: string
  kind: FieldKind
  description?: string
  placeholder?: string
  required: boolean
  resource?: () => AnyResource
  multiple: boolean
  options?: readonly Option[] | (() => Promise<readonly Option[]>)
  readOnly: (row: T | undefined) => boolean
  hidden: (values: Partial<T>) => boolean
  render?: (field: unknown) => unknown
  colSpan: 1 | 2
  min?: number
  max?: number
  /** The group it belongs to, when fields come in `FieldGroup`s. */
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

/** Where a pathname lands among a resource's screens. */
export type ResourceMatch = { screen: ResourceScreen; id?: string }

/** What `defineResource` gives: the source, paths, permissions and resolved columns, fields and filters. */
export type Resource<T, Id = string, F = Record<string, unknown>> = {
  readonly key: string
  readonly options: ResourceOptions<T, Id, F>
  readonly service: ResourceService<T, Id, F>
  readonly schema: StandardSchema<unknown, T> | undefined
  readonly icon: unknown
  readonly staleTime: number
  readonly exportLimit: number
  readonly searchable: boolean
  readonly softDelete: boolean
  readonly defaultSort: readonly SortSpec[]
  /** The query key every cached read of this resource starts with. */
  readonly queryKey: readonly unknown[]
  /** "Customer" for 1, "Customers" otherwise. */
  label(count?: number): string
  title(row: T): string
  description(row: T): string | undefined
  idOf(row: T): Id
  /** The id as the URL and the cache write it. */
  idKey(id: Id): string
  /** Reads an id back from the URL, as the service's `Id`. */
  parseId(raw: string): Id
  /** A `PageSource` for any `Server…` component; its filter's `q` is the search text. */
  readonly source: PageSourceLike<T, F & { q?: string | undefined }>
  /** The same source, with every call carrying this session. */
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
  /** Reads values a form or an agent sent as a record's fields; the schema has already checked them. */
  inputOf(value: unknown): Partial<T>
  /** Whether `action` may run, here and in the session: `true`, or a refusal with its reason. */
  check(action: ResourceAction, row?: T, session?: Session, notAllowed?: string): Allowed
  readonly routes: { base: string; create: string; edit: string }
  readonly paths: {
    list(): string
    create(): string
    detail(id: Id): string
    edit(id: Id): string
  }
  /** Which screen a pathname shows: `/customers/new` → create, `/customers/7/edit` → edit 7. */
  match(pathname: string): ResourceMatch | undefined
  /** Its own actions (`defineAction`), as declared. */
  actions(): readonly unknown[]
  readonly audit: ResourceAudit<T> | undefined
}
