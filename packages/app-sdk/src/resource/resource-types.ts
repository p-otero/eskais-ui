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
import type {
  CallContext,
  CheckContext,
  CountContext,
  Page,
  PageSourceLike,
  Query,
  ResourceService,
  SortSpec,
  Version,
} from "../core/contracts.ts"
import type { Allowed, Refusal } from "../core/refusal.ts"
import type { Introspect, SchemaProperty, StandardSchema } from "./schema.ts"
import type { Locale, Text, TextRefusal } from "../i18n/locale.ts"
import type { RelationContext, RelationRows, Relations } from "./relations.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { ConcurrencyOptions } from "../concurrency/concurrency.ts"
import type { Upload } from "../upload/upload.ts"
import type { LinesLayout, LinesTotal } from "../forms/lines.ts"
import type { ResourceFormTexts } from "./resource-form-texts.ts"
import type { ResourceRoutes, ResourceScreens } from "./resource-screens.ts"
import type { ResolvedSummary, ResourceSummaryOptions, SummaryRecord } from "./resource-summary.ts"
import type { AnyValues } from "../values/values.ts"
import type { Amount, MoneyDef } from "../money/amount.ts"
import type { FieldCheck } from "../forms/field-checks.ts"
import type { HistorySource } from "../history/history.ts"
import type { SeriesFieldOptions } from "../recurrence/recurrence.ts"

export type {
  ListScreenProps,
  RecordScreenProps,
  ResourceRoutes,
  ResourceScreens,
  RoutedScreen,
  ScreenComponent,
} from "./resource-screens.ts"

type Primitive = string | number | boolean | bigint | symbol | null | undefined | Date

/** Three levels deep: `"customer.country.name"`. */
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

export type OptionDef = { value: string; label: Text }

export type OptionsLoader = (context: CallContext) => Promise<readonly Option[]>

export type ColumnDef<T, Key extends string = Path<T> | (string & {})> = MoneyDef<T> & {
  /** Through relations too (`"customer.country.name"`); `defineResource` checks it. */
  key: Key
  /** Default `resources.<key>.fields.<column>` in the locale, the schema's title, the shared `fields.<column>`, or the key. */
  label?: Text
  as?: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  /** Shown in pills, badges and filters; the stored value stays. Default `resources.<key>.values.<column>.<value>`. */
  valueLabels?: Readonly<Record<string, Text>>
  /**
   * The enum's labels, tones and order (`defineValues`), also for the field and the filter of the same key. Its
   * labels come after `valueLabels` and before `resources.<key>.values.<column>.<value>`.
   */
  values?: AnyValues
  /** Shown when the value, the relation or `cell`'s answer is empty: "Unassigned". Default the "not set" label. */
  empty?: Text
  /** What shows in place of the value: an element, text, or a message (`msg("…")`) worded in the app's language. */
  cell?: (row: T) => unknown
  /** `true` sorts by the key on the server; a string names the server's sort field. */
  sortable?: boolean | string
  hidden?: boolean
  width?: string
  align?: Align
  /** `false` leaves it out of `ResourceList` and narrow screens. */
  mobile?: MobileSlot | false
  /** Without this operation on the resource, the session doesn't get the column. */
  requires?: RegisteredOperation
  /**
   * `true`: the value links to the row's own page (`paths.record`), followed on press, named by the value. `false`: no
   * link, for a relation that shows its record without going to it, or a title that isn't the way in. By default a
   * `belongsTo` links to its record and the title's column to the row's page.
   */
  link?: boolean
  /**
   * A table edits the cell in place with the editor of the form's field of the same key (for a relation, its id's
   * field), through the resource's update op: text, textarea, email, number, currency, select, radio, date and
   * `belongsTo` fields. The field's own `readOnly` and the session's `update` still apply.
   */
  editable?: boolean
}

/** Its `currency` and `minorUnits` are the column's of the same key by default, and the other way round. */
export type FieldDef<T> = MoneyDef<T> & {
  key: Path<T> | (string & {})
  /** Default `resources.<key>.fields.<field>` in the locale, the schema's title, the shared `fields.<field>`, or the key. */
  label?: Text
  /** Default `resources.<key>.descriptions.<field>` in the locale, or the schema's description. */
  description?: Text
  placeholder?: Text
  as?: FieldKind
  /** For `FieldKind.resource`. */
  resource?: () => AnyResource
  /**
   * For a relation's lines or subdocument: what each child shows, over what its schema gives. It takes a field's
   * words, options, `as`, `hidden`, `readOnly`, `render`, `only` and `requires`, not what acts on the whole form
   * (`validate`, `transient`, `series`). The other children of an `embeds` stay, in the schema's order; an inline
   * `hasMany` shows only those named here.
   */
  fields?: readonly FieldDef<Record<string, unknown>>[]
  /** For `FieldKind.resource`: creates what's typed, from the text or (`CreateMode.form`) in a form. */
  create?: boolean | CreateMode
  /** Shown in radios, selects and the column's pills; the stored value stays. */
  valueLabels?: Readonly<Record<string, Text>>
  /** The options, in their order; the column's of the same key by default. */
  values?: AnyValues
  multiple?: boolean
  /** The list, or its loader: it's called with the reader's session and a signal, and cached for that session. */
  options?: readonly OptionDef[] | OptionsLoader
  /** Shown but not editable: always, or as a function of the record (`undefined` in a create) and the form. */
  readOnly?: boolean | ((row: T | undefined, context: ResourceFieldContext<T>) => boolean)
  /**
   * Left out of the form: always, or as a function of the form's values as they change, the record it edits
   * (`undefined` in a create) and the session: `hidden: (values, { row, session }) => row?.paid === true`.
   */
  hidden?: boolean | ((values: Partial<T>, context: ResourceFieldContext<T>) => boolean)
  only?: FormStage
  render?: (field: unknown) => unknown
  colSpan?: 1 | 2
  /** Without this operation on the resource, the field isn't in forms or the record page. */
  requires?: RegisteredOperation
  /**
   * For `FieldKind.file` and `image`: the value is the stored reference (an array with `multiple`), never the bytes.
   */
  upload?: Upload<unknown>
  /**
   * For an `image` field with `upload`: the field that holds the image's text alternative (`imageAlt`). The form's
   * preview reads it as it's typed; the upload's `alt`, then the file's name, without a value.
   */
  altField?: Path<T> | (string & {})
  /** For `FieldKind.rows`: a running total under the lines. */
  total?: LinesTotal
  /** For `FieldKind.rows`: `LinesLayout.table` by default, `groups` (a group of labelled fields per line) on a narrow screen. */
  layout?: LinesLayout
  /**
   * Only in the form, never sent: a repeated password. It's checked and shown, and dropped before the save; a schema
   * that lacks it doesn't refuse it.
   */
  transient?: boolean
  /** A rule over the whole form, on submit and when the field loses focus: `validate: matches("password")`. */
  validate?: FieldCheck
  /** For `FieldKind.recurrence`: the field with the first day, and how a retry skips the taken dates. */
  series?: SeriesFieldOptions
  /** A field isn't a group: this tells TypeScript which one an entry of `fields` is. */
  group?: undefined
}

/** What a resource field's `hidden` and `readOnly` are asked besides the form's values or the record. */
export type ResourceFieldContext<T> = {
  /** The record the form edits; `undefined` in a create. */
  row: T | undefined
  /** The form's values as they are now. */
  values: Partial<T>
  session: Session | undefined
}

/** Its legend is `label`, `resources.<key>.groups.<group>` in the locale, or `group`. */
export type FieldGroup<T> = { group: string; label?: Text; description?: Text; fields: FieldDef<T>[] }

/** Its `currency` and `minorUnits` are the column's or field's of the same key by default. */
export type FilterDef<F> = MoneyDef & {
  key: keyof F & string
  label?: Text
  as?: FilterKind
  resource?: () => AnyResource
  options?: readonly OptionDef[]
  /**
   * Fixed choices before the options or the resource's rows, for values the query reads as words: Me and Unassigned,
   * written as `me` and `none` with a `tokenParam`. A resource filter with tokens offers all its rows as options.
   */
  tokens?: readonly OptionDef[]
  /** The choice that clears it: "All statuses", "Anyone". Default the catalog's "Any". */
  allLabel?: Text
  /** The options, in their order; the column's or field's of the same key by default. */
  values?: AnyValues
  default?: F[keyof F]
}

export type ResourceShortcuts = { list?: string; create?: string }

/** A resource listed under a parent record: `{ parent: projects, key: "projectId" }`. */
export type ResourceScope = {
  /** A function when the two modules import each other. */
  parent: AnyResource | (() => AnyResource)
  /** The row's field that holds the parent's id, and the filter the service reads it from. */
  key: string
}

export type ResolvedScope = { parent(): AnyResource; key: string }

/** The parent record a resource from `at(id)` is bound to. */
export type ResourceParent = { resource: AnyResource; key: string; id: unknown }

/** Default the locale's `resources.<key>.one`, `other`, `create` and `gender`. */
export type ResourceLabel =
  | { one: Text; other: Text; create?: Text; gender?: string }
  | ((count: number, t: (key: string, values?: Readonly<Record<string, unknown>>) => string) => string)

/** Before the `hasMany` tabs, on its own path: `/customers/7/<id>`. */
export type DetailTabDef<T> = {
  id: string
  /** Default `resources.<key>.tabs.<id>` in the locale, or the id. */
  label?: Text
  content: (row: T) => unknown
}

export type DetailSectionDef<T> = {
  id: string
  /** Default `resources.<key>.sections.<id>` in the locale. */
  title?: Text
} & ({ fields: readonly string[]; content?: undefined } | { content: (row: T) => unknown; fields?: undefined })

/** Added to the default record page, without replacing it. */
export type DetailOptions<T> = {
  tabs?: readonly DetailTabDef<T>[]
  /** After the record's fields. */
  sections?: readonly DetailSectionDef<T>[]
  aside?: (row: T) => unknown
  /**
   * The record's page is its edit form, with its actions, delete, history and tabs around it, for a session that may
   * update it; one that can't sees its values. Default false: the values, and an Edit button.
   */
  editable?: boolean
  /**
   * The id of the action the record's page highlights, beside Edit; the others go in its "More actions" menu. Without
   * one, or while it can't run on the record, Edit is the highlighted button.
   */
  primary?: string
}

export type DetailTab<T> = { id: string; label: string; content: (row: T) => unknown }
export type DetailSection<T> = { id: string; title?: string; fields?: readonly string[]; content?: (row: T) => unknown }
export type ResolvedDetail<T> = {
  tabs: readonly DetailTab<T>[]
  sections: readonly DetailSection<T>[]
  aside?: (row: T) => unknown
  editable: boolean
  primary?: string
}

export type ResourceAudit<T, Id = unknown> = {
  createdAt?: keyof T & string
  createdBy?: keyof T & string
  updatedAt?: keyof T & string
  updatedBy?: keyof T & string
  /**
   * Where a record's revisions come from (`restHistory(…)` or your own `list`); the backend records them. The record
   * page gets a History tab and rows a "View history" action, for a session `check(ResourceAction.history)` allows.
   */
  history?: HistorySource<T, Id>
}

/** For every screen of the resource; a list may override it. */
export type RefreshPolicy = {
  /** Default false. */
  onFocus?: boolean
  /** Default true. */
  onReconnect?: boolean
  /** In ms, while the page is visible. Default false. */
  interval?: number | false
  /** In ms. Default the resource's `staleTime`. */
  staleTime?: number
  /** `NewRows.hold` (default) keeps unseen rows behind an "N new rows" banner; changed rows update either way. */
  newRows?: NewRows
  /**
   * Counts the new rows with a request of its own, like a `/tickets/new-count?since=` endpoint, while the list itself
   * doesn't reload: the notice shows its count, and pressing it reads the list again.
   */
  newRowsCount?: NewRowsCount
}

/** What a `NewRowsCount` reads with. */
export type NewRowsCountContext = CountContext & {
  /** When this browser last read the rows the list shows. */
  since: Date
  /** The list's filter: its scope, the view's and its own. */
  filter: unknown
}

/** A count of the rows newer than the list's, from its own request. */
export type NewRowsCount = {
  /** Names the count in the cache. */
  key: string
  count(context: NewRowsCountContext): Promise<number>
  /**
   * In ms, while the page is visible: the policy's `interval`, else 30 000. A rate-limited answer (429) keeps the last
   * count and waits as long as its `Retry-After`.
   */
  interval?: number
  /** The notice's text: a message gets `{count}`. The catalog's `newRows` by default. */
  label?: Text
}

export type ResolvedRefresh = {
  readonly onFocus: boolean
  readonly onReconnect: boolean
  readonly interval: number | false
  readonly staleTime: number
  readonly newRows: NewRows
  readonly newRowsCount?: NewRowsCount | undefined
}

export type ResourceOptions<T, Id, F, Key extends string = string> = {
  /** Stable: the cache key, the agents' tool names, saved views' URLs and the locale's `resources.<key>`. */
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
  /**
   * Asked with the session `check` was given, before the session's own `can`. A refusal's reason may be a message
   * (`msg("…")`), worded in the `DataLayer`'s locale.
   */
  can?: (action: ResourceAction, row: T | undefined, session: Session | undefined) => boolean | Refusal | TextRefusal
  actions?: readonly unknown[] | (() => readonly unknown[])
  routes?: ResourceRoutes<T, Id, F>
  detail?: DetailOptions<T>
  /** In ms. Default 30 000. */
  staleTime?: number
  /** None by default. `Idempotency.key` sends one `idempotencyKey` per submit, the same on each retry. */
  idempotency?: Partial<Readonly<Record<ResourceAction, Idempotency>>>
  refresh?: RefreshPolicy
  /**
   * Updates and deletes send `version(row)`; a newer server record fails them with an `EditConflict`. Default the
   * service's `versionOf`.
   */
  concurrency?: ConcurrencyOptions<T>
  /** Default the service's `capabilities.restore`. */
  softDelete?: boolean
  audit?: ResourceAudit<T, Id>
  /** The most rows a browser export reads. Default 10 000. */
  exportLimit?: number
  shortcuts?: ResourceShortcuts
  /** Default Zod 4. */
  introspect?: Introspect
  /** Lists read the related records in batches. */
  relations?: Relations
  /**
   * Lists it under a parent record, at `/projects/7/tasks`: `at(7)` gives the resource bound to that parent, whose
   * lists filter by `key`, whose creates send it, and whose paths start at the parent's record.
   */
  scope?: ResourceScope
  /** The submit button and the sentence after a save; the catalog's `resources.<key>.submit` and `.success` by default. */
  form?: ResourceFormTexts
  /** What the list's answer says beside its rows; its blocks show it above the list and under the columns. */
  summary?: ResourceSummaryOptions<SummaryRecord>
}

export type DefineResourceOptions<
  T,
  Id,
  F,
  R extends Relations,
  Key extends string = string,
  Create = Partial<T>,
  Update = Partial<T>,
  S = undefined,
> = Omit<ResourceOptions<T, Id, F, Key>, "columns" | "relations" | "service" | "summary"> & {
  /** Its `create` and `update` bodies are the resource's: `restService<Order, number, F, OrderInput>(…)`. */
  service: ResourceService<T, Id, F, Create, Update>
  relations?: R
  columns?: readonly ColumnDef<T & RelationRows<R>, Path<T & RelationRows<R>>>[]
  summary?: ResourceSummaryOptions<S>
}

/**
 * The bodies a resource's service takes to create and update, carried by type only: `useResourceMutations` and
 * `ResourceForm` read them. Partial rows by default.
 */
export type ResourceInputs<Create, Update> = {
  readonly "~inputs"?: { readonly create: Create; readonly update: Update }
}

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
  requires?: string
  link?: boolean
  editable?: boolean
}

/** `currencyOf(field, values, record)` reads its currency, and `shownField` its limits as people see them. */
export type ResolvedField<T> = Amount & {
  key: string
  label: string
  kind: FieldKind
  description?: string
  placeholder?: string
  required: boolean
  resource?: () => AnyResource
  create?: boolean | CreateMode
  multiple: boolean
  options?: readonly Option[] | OptionsLoader
  /** Without `context`, the field's own function is asked with no session. */
  readOnly: (row: T | undefined, context?: ResourceFieldContext<T>) => boolean
  hidden: (values: Partial<T>, context?: ResourceFieldContext<T>) => boolean
  render?: (field: unknown) => unknown
  colSpan: 1 | 2
  min?: number
  max?: number
  /** The schema's, for a number: `numberStep(field)` says how far the arrows move. */
  multipleOf?: number
  valueType?: JsonType
  /** An array's item type: a multiple choice over numbers gives back numbers. */
  itemType?: JsonType
  relation?: ResolvedRelation
  /** For `FieldKind.rows` and `FieldKind.object`. */
  fields?: readonly ResolvedField<Record<string, unknown>>[]
  group?: string
  groupDescription?: string
  requires?: string
  upload?: Upload<unknown>
  altField?: string
  total?: LinesTotal
  layout?: LinesLayout
  transient?: boolean
  validate?: FieldCheck
  series?: SeriesFieldOptions
}

export type ResolvedFilter = Amount & {
  key: string
  label: string
  kind: FilterKind
  options?: readonly Option[]
  tokens?: readonly Option[]
  allLabel?: string
  resource?: () => AnyResource
  default?: unknown
}

/** `parent` is the parent record's id, as written in the path, for a resource with a `scope`. */
export type ResourceMatch = { screen: ResourceScreen; id?: string; tab?: string; parent?: string }

/** The relations a source embeds, and what reading them takes besides the signal and the session. */
export type SourceReading = {
  paths: readonly string[]
  context?: Omit<RelationContext, "signal" | "session"> | undefined
}

export type SourceOptions = {
  session?: Session | undefined
  paths?: readonly string[] | undefined
  context?: SourceReading["context"]
}

export type Resource<T, Id = string, F = Record<string, unknown>, Key extends string = string> = {
  readonly key: Key
  readonly options: ResourceOptions<T, Id, F, Key>
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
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
  readonly createLabel: string | undefined
  /** The form's submit button for `stage`: `form.submit`, else `resources.<key>.submit.<stage>`. */
  submitLabel(stage: FormStage): string | undefined
  /** The sentence after saving `row`: `form.success`, else `resources.<key>.success.<stage>`, with `{title}`. */
  successText(stage: FormStage, row: T): string | undefined
  title(row: T): string
  /** When `title` isn't given: the schema's first text property. */
  readonly titleField: string | undefined
  /** `undefined` without a `titleField`. */
  inputFromText(text: string): Partial<T> | undefined
  description(row: T): string | undefined
  idOf(row: T): Id
  /** `concurrency.version`, or the service's `versionOf`. */
  versionOf(row: T): Version | undefined
  readonly versioned: boolean
  idKey(id: Id): string
  /** Takes the id as text, already decoded (`match`, a route param, `idKey`): `50%off` stays `50%off`. */
  parseId(raw: string): Id
  readonly source: PageSourceLike<T, F & { q?: string | undefined }>
  /** With `paths`, each page asks the server to embed their relations and reads the rest in batches. */
  sourceFor(options?: SourceOptions): PageSourceLike<T, F & { q?: string | undefined }>
  /** Relations the server didn't embed are read in batches. */
  listWith(query: Query<F>, context: RelationContext, paths?: readonly string[]): Promise<Page<T>>
  /**
   * The resource's columns, or `chosen`'s in their order: a key as the resource declares it, or a definition over its
   * own. A key the resource doesn't declare is resolved too, with its relation, kind and label.
   */
  columns(chosen?: readonly (string | ColumnDef<T>)[]): ResolvedColumn<T>[]
  /**
   * An `embeds` relation's fields as columns: its `columns`, or every field of its schema, kinds from the form's
   * `fields` (`FieldKind.currency`) or the schema's types. Empty for any other relation.
   */
  embeddedColumns(relation: string): ResolvedColumn<unknown>[]
  /** `undefined` without a `summary`. */
  summary(): ResolvedSummary | undefined
  /** Falls back to the schema's title. */
  fieldLabel(path: string): string | undefined
  fields(stage: FormStage): ResolvedField<T>[]
  filters(): ResolvedFilter[]
  properties(): readonly SchemaProperty[]
  /** A record keeps its keys for the service to check; anything else is no filter. `q` stays, as the search text. */
  filterOf(value: unknown): F & { q?: string | undefined }
  inputOf(value: unknown): Partial<T>
  check(action: ResourceAction, row?: T, context?: CheckContext): Allowed
  readonly routes: { base: string; create: string; edit: string }
  readonly screens: ResourceScreens<T, Id, F>
  readonly detail: ResolvedDetail<T>
  readonly paths: {
    list(): string
    create(): string
    detail(id: Id): string
    edit(id: Id): string
    /** `/orders/12/lines`. */
    tab(id: Id, relation: string): string
    /** The row's own page: under its parent (`/projects/7/tasks/12`) for a resource with a `scope`. */
    record(row: T): string
  }
  match(pathname: string): ResourceMatch | undefined
  readonly relations: Relations
  readonly scope: ResolvedScope | undefined
  /** Set on a resource from `at(id)`. */
  readonly parent: ResourceParent | undefined
  /**
   * Bound to one parent record (cached per id): lists filter by the scope's key, creates send it, the parent's column,
   * field and filter go, and paths start at the parent's record. Throws for a resource without a `scope`.
   */
  at(parentId: unknown): Resource<T, Id, F, Key>
  actions(): readonly unknown[]
  readonly audit: ResourceAudit<T, Id> | undefined
}
