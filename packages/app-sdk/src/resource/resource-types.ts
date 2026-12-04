import type {
  Align,
  ColumnKind,
  CreateMode,
  RelationDenied,
  RelationKind,
  FieldKind,
  FilterKind,
  FormStage,
  Idempotency,
  JsonType,
  MobileSlot,
  NewRows,
  ResourceAction,
  ResourceScreen,
} from "../core/constants.ts"
import type { Page, PageSourceLike, Query, ResourceService, SortSpec, Version } from "../core/contracts.ts"
import type { Allowed, Refusal } from "../core/refusal.ts"
import type { Introspect, SchemaProperty, StandardSchema } from "./schema.ts"
import type { Locale, Text, TextRefusal } from "../i18n/locale.ts"
import type { RelationContext, RelationRows, Relations } from "./relations.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { ConcurrencyOptions } from "../concurrency/concurrency.ts"
import type { Upload } from "../upload/upload.ts"

type Primitive = string | number | boolean | bigint | symbol | null | undefined | Date

/** A dotted path into `T`, three levels deep: `"name"`, `"customer.name"`, `"customer.country.name"`. */
export type Path<T, Depth extends unknown[] = []> = Depth["length"] extends 3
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

/** A choice as a definition gives it: its label may be a message (`msg("…")`) or a function of `t`. */
export type OptionDef = { value: string; label: Text }

export type ColumnDef<T, Key extends string = Path<T> | (string & {})> = {
  /** A path into the row, through relations too (`"customer.country.name"`); `defineResource` checks it. */
  key: Key
  /** By default `resources.<key>.fields.<column>` in the locale, the schema's title, or the key. */
  label?: Text
  as?: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  /**
   * What each value shows as, in pills, badges and filters: `{ pending: "Pendiente" }`. The stored value stays. By
   * default `resources.<key>.values.<column>.<value>` in the locale.
   */
  valueLabels?: Readonly<Record<string, Text>>
  cell?: (row: T) => unknown
  /** `true` sorts by the key on the server; a string names the server's sort field. */
  sortable?: boolean | string
  hidden?: boolean
  width?: string
  align?: Align
  /** Where the value goes in `ResourceList` and narrow screens; `false` leaves it out. */
  mobile?: MobileSlot | false
  /** The operation the session needs on the resource to see it (`Op.audit`); without it the column isn't there. */
  requires?: RegisteredOperation
}

export type FieldDef<T> = {
  key: Path<T> | (string & {})
  /** By default `resources.<key>.fields.<field>` in the locale, the schema's title, or the key. */
  label?: Text
  /** By default `resources.<key>.descriptions.<field>` in the locale, or the schema's description. */
  description?: Text
  placeholder?: Text
  as?: FieldKind
  /** For `FieldKind.resource`: a function, so two resources can point at each other. */
  resource?: () => AnyResource
  /** For `FieldKind.rows`: rows a sub-table edits. Read from the relation by default. */
  fields?: readonly FieldDef<unknown>[]
  /** For `FieldKind.resource`: offers to create what's typed, from the text or (`CreateMode.form`) in a form. */
  create?: boolean | CreateMode
  /** What each choice shows as, in radios and selects (and the column's pills): `{ pending: "Pendiente" }`. */
  valueLabels?: Readonly<Record<string, Text>>
  multiple?: boolean
  options?: readonly OptionDef[] | (() => Promise<readonly Option[]>)
  readOnly?: boolean | ((row: T | undefined) => boolean)
  hidden?: boolean | ((values: Partial<T>) => boolean)
  only?: FormStage
  render?: (field: unknown) => unknown
  colSpan?: 1 | 2
  /** The operation the session needs on the resource to see it, in forms and the record page. */
  requires?: RegisteredOperation
  /**
   * For `FieldKind.file` and `FieldKind.image`: a `defineUpload`, so the form sends each file as it's chosen and the
   * value is the stored reference (an array with `multiple`), never the bytes. `as` defaults to `FieldKind.file`.
   */
  upload?: Upload<unknown>
}

/** A `FieldSet`: `group` is its id, and its legend unless `label` or `resources.<key>.groups.<group>` says otherwise. */
export type FieldGroup<T> = { group: string; label?: Text; description?: Text; fields: FieldDef<T>[] }

export type FilterDef<F> = {
  key: keyof F & string
  label?: Text
  as?: FilterKind
  resource?: () => AnyResource
  options?: readonly OptionDef[]
  default?: F[keyof F]
}

export type ResourceShortcuts = { list?: string; create?: string }

/**
 * The resource's name; `create` names its New button and form when the catalog's "New {one}" doesn't fit, and
 * `gender` picks a message's `select` branch (`Gender.feminine`). Left out, it comes from the locale's
 * `resources.<key>.one`, `other`, `create` and `gender`.
 */
export type ResourceLabel =
  | { one: Text; other: Text; create?: Text; gender?: string }
  | ((count: number, t: (key: string, values?: Readonly<Record<string, unknown>>) => string) => string)

/** A component that draws one of a resource's screens instead of the block's: React's in the blocks. */
export type ScreenComponent<Props> = (props: Props) => unknown

/** A screen with a path segment of its own: `"nuevo"`, a component, or both. */
export type RoutedScreen<Props> =
  | string
  | ScreenComponent<Props>
  | { segment?: string; screen?: ScreenComponent<Props> }

/**
 * The resource's paths and screens. `base` is the list's segment; `create` and `edit` a segment (`"nuevo"`), a
 * component that replaces the screen, or both (`{ segment, screen }`); `list` and `detail` a component. `NavScreen`,
 * `nav.routes()`, `resourceRoute.*` and Next's `navPage` and `resourcePage` draw a given one instead of the block's.
 */
export type ResourceRoutes<Id> = {
  base?: string
  list?: ScreenComponent<Record<never, never>>
  create?: RoutedScreen<Record<never, never>>
  detail?: ScreenComponent<{ id: Id }>
  edit?: RoutedScreen<{ id: Id }>
}

export type ResourceScreens<Id> = {
  list?: ScreenComponent<Record<never, never>>
  create?: ScreenComponent<Record<never, never>>
  detail?: ScreenComponent<{ id: Id }>
  edit?: ScreenComponent<{ id: Id }>
}

/** A tab of the record page, before its `hasMany` tabs and on its own path: `/customers/7/<id>`. */
export type DetailTabDef<T> = {
  id: string
  /** By default `resources.<key>.tabs.<id>` in the locale, or the id. */
  label?: Text
  content: (row: T) => unknown
}

/** A section of the record page: its fields in a `DescriptionList`, or content of its own. */
export type DetailSectionDef<T> = {
  id: string
  /** By default `resources.<key>.sections.<id>` in the locale. */
  title?: Text
} & ({ fields: readonly string[]; content?: undefined } | { content: (row: T) => unknown; fields?: undefined })

/** What the record page adds to its default one, without replacing it. */
export type DetailOptions<T> = {
  tabs?: readonly DetailTabDef<T>[]
  /** After the record's fields. */
  sections?: readonly DetailSectionDef<T>[]
  /** A side column beside the sections. */
  aside?: (row: T) => unknown
}

export type DetailTab<T> = { id: string; label: string; content: (row: T) => unknown }
export type DetailSection<T> = { id: string; title?: string; fields?: readonly string[]; content?: (row: T) => unknown }
export type ResolvedDetail<T> = {
  tabs: readonly DetailTab<T>[]
  sections: readonly DetailSection<T>[]
  aside?: (row: T) => unknown
}

export type ResourceAudit<T> = {
  createdAt?: keyof T & string
  createdBy?: keyof T & string
  updatedAt?: keyof T & string
  updatedBy?: keyof T & string
}

export type ResourceLabels = Partial<Record<string, unknown>>

/** When a resource's lists and records reload on their own, for every screen; a list may change it. */
export type RefreshPolicy = {
  /** Reloads stale data when the window gets focus again. Default false. */
  onFocus?: boolean
  /** Reloads stale data when the browser is back online. Default true. */
  onReconnect?: boolean
  /** Reloads a shown list every so many ms while the page is visible. Default false. */
  interval?: number | false
  /** How long data counts as fresh, in ms. By default the resource's `staleTime`, 30 000. */
  staleTime?: number
  /**
   * Rows a background reload finds that the list didn't show: `NewRows.hold` (default) keeps them behind a
   * "N new rows" banner so the table doesn't move under the person; `NewRows.show` puts them in at once. Rows that
   * changed in place update either way.
   */
  newRows?: NewRows
}

export type ResolvedRefresh = {
  readonly onFocus: boolean
  readonly onReconnect: boolean
  readonly interval: number | false
  readonly staleTime: number
  readonly newRows: NewRows
}

export type ResourceOptions<T, Id, F, Key extends string = string> = {
  /** Stable: the cache key, the agents' tool names, saved views' URL and the locale's `resources.<key>`. */
  key: Key
  service: ResourceService<T, Id, F>
  schema?: StandardSchema<unknown, T>
  createSchema?: StandardSchema
  updateSchema?: StandardSchema
  id?: (row: T) => Id
  label?: ResourceLabel
  icon?: unknown
  title?: (row: T) => string
  description?: (row: T) => string
  columns?: readonly ColumnDef<T>[]
  fields?: readonly (FieldDef<T> | FieldGroup<T>)[]
  filters?: readonly FilterDef<F>[]
  searchable?: boolean
  defaultSort?: readonly SortSpec[]
  /** Its reason may be a message (`msg("customers.blockFirst")`), worded in the `DataLayer`'s locale. */
  can?: (action: ResourceAction, row?: T) => boolean | Refusal | TextRefusal
  /** Its own actions, in its rows, records and routes; a function when they refer back to the resource. */
  actions?: readonly unknown[] | (() => readonly unknown[])
  routes?: ResourceRoutes<Id>
  /** Tabs, sections and a side column the record page adds. */
  detail?: DetailOptions<T>
  /** How long data counts as fresh, in ms. Default 30 000. */
  staleTime?: number
  /**
   * Which writes may run again after a failure, by `ResourceAction`: none by default. `Idempotency.key` sends one
   * `idempotencyKey` per submit (`{ create: Idempotency.key, update: Idempotency.idempotent }`).
   */
  idempotency?: Partial<Readonly<Record<ResourceAction, Idempotency>>>
  /** Reloading on focus, on reconnect and by polling, and what a reload does with new rows. */
  refresh?: RefreshPolicy
  /**
   * Optimistic concurrency: `version` reads a record's version (`(row) => row.updatedAt`, a number, an ETag), which
   * updates and deletes send, so a newer record on the server fails them with an `EditConflict`. The service's
   * `versionOf` without it.
   */
  concurrency?: ConcurrencyOptions<T>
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
  /**
   * Other records this one points at or holds: `belongsTo`, `hasMany`, `manyToMany` and `embeds`. Columns, fields,
   * filters and the record's tabs read them; lists read the related records in batches.
   */
  relations?: Relations
}

/** `defineResource`'s options: column keys are checked against the row and its relations. */
export type DefineResourceOptions<T, Id, F, R extends Relations, Key extends string = string> = Omit<
  ResourceOptions<T, Id, F, Key>,
  "columns" | "relations"
> & {
  relations?: R
  columns?: readonly ColumnDef<T & RelationRows<R>, Path<T & RelationRows<R>>>[]
}

/** A relation as a column or a field shows it. */
export type ResolvedRelation = {
  name: string
  kind: RelationKind
  /** The id field of a `belongsTo` or `manyToMany`; the foreign key of a `hasMany`. */
  key: string
  target: () => AnyResource
  denied: RelationDenied
  /** The fields a snapshot keeps under the relation's name. */
  snapshot?: readonly string[]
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
  /** The relation it shows: a related record's title (`customer`, `customerId`), or a field through it. */
  relation?: ResolvedRelation
  /** What's left of the key past the relation: `name` in `customer.name`. */
  relationPath?: string
  requires?: string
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
  relation?: ResolvedRelation
  /** `FieldKind.rows` and `FieldKind.object`: the fields of each row, or of the subdocument. */
  fields?: readonly ResolvedField<Record<string, unknown>>[]
  group?: string
  groupDescription?: string
  requires?: string
  upload?: Upload<unknown>
}

export type ResolvedFilter = {
  key: string
  label: string
  kind: FilterKind
  options?: readonly Option[]
  resource?: () => AnyResource
  default?: unknown
}

export type ResourceMatch = { screen: ResourceScreen; id?: string; tab?: string }

export type Resource<T, Id = string, F = Record<string, unknown>, Key extends string = string> = {
  readonly key: Key
  readonly options: ResourceOptions<T, Id, F, Key>
  /** The locale its texts are in; `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** The same resource with its texts in `locale`: labels, fields, columns, filters, actions, detail. Cached. */
  in(locale: Locale | undefined): Resource<T, Id, F, Key>
  readonly gender: string | undefined
  readonly service: ResourceService<T, Id, F>
  readonly schema: StandardSchema<unknown, T> | undefined
  readonly icon: unknown
  readonly staleTime: number
  readonly refresh: ResolvedRefresh
  readonly exportLimit: number
  readonly shortcuts: ResourceShortcuts
  readonly searchable: boolean
  readonly softDelete: boolean
  readonly defaultSort: readonly SortSpec[]
  readonly queryKey: readonly unknown[]
  label(count?: number): string
  /** The label's `create`, when it has one. */
  readonly createLabel: string | undefined
  title(row: T): string
  /** The field a row's title comes from when `title` isn't given: the schema's first text property. */
  readonly titleField: string | undefined
  /** A new record's values from a typed text, in `titleField`; `undefined` without one. */
  inputFromText(text: string): Partial<T> | undefined
  description(row: T): string | undefined
  idOf(row: T): Id
  /** The record's version, which updates and deletes send: `concurrency.version`, or the service's `versionOf`. */
  versionOf(row: T): Version | undefined
  /** Whether its writes send a version: it has `concurrency`, or its service is versioned. */
  readonly versioned: boolean
  idKey(id: Id): string
  parseId(raw: string): Id
  readonly source: PageSourceLike<T, F & { q?: string | undefined }>
  /**
   * The resource's `PageSource` with the session; with `reading.paths` (the visible columns), each page asks the
   * server to embed their relations and reads the rest in batches.
   */
  sourceFor(
    session: Session | undefined,
    reading?: { paths: readonly string[]; context?: Omit<RelationContext, "signal" | "session"> },
  ): PageSourceLike<T, F & { q?: string | undefined }>
  /** A page with the relations `paths` reach: embedded by the server, or read in batches (`resolveRelations`). */
  listWith(query: Query<F>, context: RelationContext, paths?: readonly string[]): Promise<Page<T>>
  columns(): ResolvedColumn<T>[]
  /** A path's label in its locale (`shipping`, `shipping.city`), or the schema's title. */
  fieldLabel(path: string): string | undefined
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
  /** The screens `routes` replaces. */
  readonly screens: ResourceScreens<Id>
  readonly detail: ResolvedDetail<T>
  readonly paths: {
    list(): string
    create(): string
    detail(id: Id): string
    edit(id: Id): string
    /** A record's tab of a `hasMany`: `/orders/12/lines`. */
    tab(id: Id, relation: string): string
  }
  match(pathname: string): ResourceMatch | undefined
  readonly relations: Relations
  actions(): readonly unknown[]
  readonly audit: ResourceAudit<T> | undefined
}
