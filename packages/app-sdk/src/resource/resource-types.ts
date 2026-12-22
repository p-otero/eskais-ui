import type { GivenDefinition } from "../field/declared.ts"
import type {
  Align,
  ColumnKind,
  RelationDenied,
  RelationKind,
  FormStage,
  Idempotency,
  ListHistory,
  MobileSlot,
  NewRows,
  ResourceAction,
  ScreenKind,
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
import type { Decision } from "../core/decision.ts"
import type { Introspect, SchemaProperty, StandardSchema } from "./schema.ts"
import type { Locale, Text } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { RelationContext, Relations } from "./relations.ts"
import type { CanAnswer, CanContext, FieldCan, RegisteredIcon } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { ConcurrencyOptions } from "../concurrency/concurrency.ts"
import type { ResourceFormTexts } from "./resource-form-texts.ts"
import type { ResourceSentences } from "./define-options.ts"
import type { ResourceRoutes, ResourceScreens } from "./resource-screens.ts"
import type { ResolvedSummary, ResourceSummaryOptions, SummaryRecord } from "./resource-summary.ts"
import type { AnyValues } from "../values/values.ts"
import type { ResolvedColumn, ResolvedField, ResolvedFilter } from "./resource-resolved.ts"
import type { MoneyDef } from "../money/amount.ts"
import type { HistorySource } from "../history/history.ts"
import type { AnyAction } from "../action/action.ts"
import type { Definition, DefinitionTypes, DefinitionWords } from "../field/field-types.ts"
import type { Shortcut } from "../navigation/shortcut-keys.ts"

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

/** The row a resource holds, its relations included: `ScreenProps<RowOf<typeof orders>>`. */
// oxlint-disable-next-line typescript/no-explicit-any -- Spec: the row, whatever the resource's ids, filters and key.
export type RowOf<R> = R extends Resource<infer T, any, any, any> ? T : never

export type ToneName = string

/** What a resource's `can` gets: the verb, the row for a verb about one (`undefined` for `list` or `create`), and `has`. */
export type ResourceCanContext<T> = CanContext & { readonly verb: ResourceAction; readonly row: T | undefined }

export type Option = { value: string; label: string }

export type OptionDef = { value: string; label: Text }

/** Reads the choices from the backend: the values as the record keeps them, numbers too. */
export type OptionsLoader<V extends string | number = string | number> = (
  context: CallContext,
) => Promise<readonly { value: V; label: string }[]>

export type ColumnDef<T, Key extends string = Path<T> | (string & {})> = MoneyDef<T> & {
  /** Through relations too (`"customer.country.name"`); `defineResource` checks it. */
  key: Key
  /** Default `resources.<key>.fields.<column>` in the locale, the schema's title, the shared `fields.<column>`, or the key. */
  label?: Text
  as?: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  /** Shown when the value, the relation or `cell`'s answer is empty: "Unassigned". Default the "not set" label. */
  empty?: Text
  /** What shows in place of the value: an element, text, or a message (`msg("…")`) worded in the app's language. */
  cell?: (row: T) => unknown
  /**
   * A value computed from the loaded row, its `belongsTo` snapshots included, under a key of its own: it shows, exports
   * and sorts on the loaded page; the server never sees it, so OpenAPI offers no parameter for it.
   */
  value?: (row: T) => unknown
  /** `true` sorts by the key on the server; a string names the server's sort field. */
  sortable?: boolean | string
  hidden?: boolean
  width?: string
  align?: Align
  /** `false` leaves it out of `ResourceList` and narrow screens. */
  mobile?: MobileSlot | false
  /** Whether the person sees the column: `({ has }) => has(Permission.ordersMargin) || Hidden`. Everyone by default. */
  can?: FieldCan | undefined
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

/** What the engine reads of a column by its key, from the field it was declared with. */
export type KnownColumn = MoneyDef & { key: string; label?: Text; as?: ColumnKind; values?: AnyValues }

/** A field of one form, over the resource's own: what this form calls it. */
export type FieldDef = { key: string; label?: Text; description?: Text; placeholder?: Text }

/** What a resource field's `hidden` and `readOnly` are asked besides the form's values or the record. */
export type ResourceFieldContext<T> = {
  /** The record the form edits; `undefined` in a create. */
  row: T | undefined
  /** The form's values as they are now. */
  values: Partial<T>
  session: Session | undefined
  /** For a line's or a group's field: the form's values it's in, over the saved record. */
  record?: Readonly<Record<string, unknown>>
}

export type ResourceShortcuts = { list?: Shortcut; create?: Shortcut }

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

/** Before the `hasMany` tabs, on its own path: `/customers/7/<id>`. */
export type DetailTabDef<T, Id extends string = string> = {
  id: Id
  /** Default `resources.<key>.tabs.<id>` in the locale, or the id. */
  label?: Text
  content: (row: T) => unknown
}

export type DetailSectionDef<T, Id extends string = string> = {
  id: Id
  /** Default `resources.<key>.sections.<id>` in the locale. */
  title?: Text
} & ({ fields: readonly string[]; content?: undefined } | { content: (row: T) => unknown; fields?: undefined })

/** Added to the default record page, without replacing it. */
export type DetailOptions<T, Tab extends string = string, Section extends string = string> = {
  tabs?: readonly DetailTabDef<T, Tab>[]
  /** After the record's fields. */
  sections?: readonly DetailSectionDef<T, Section>[]
  aside?: (row: T) => unknown
  /**
   * The record's page is its edit form, with its actions, delete, history and tabs around it, for a session that may
   * update it; one that can't sees its values. Default false: the values, and an Edit button.
   */
  editable?: boolean
}

export type DetailTab<T> = { id: string; label: string; content: (row: T) => unknown }
export type DetailSection<T> = { id: string; title?: string; fields?: readonly string[]; content?: (row: T) => unknown }
export type ResolvedDetail<T> = {
  tabs: readonly DetailTab<T>[]
  sections: readonly DetailSection<T>[]
  aside?: (row: T) => unknown
  editable: boolean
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
  label: { readonly one: Text; readonly other: Text }
  icon?: RegisteredIcon
  /** The field that names each record, `"id"` by default, or a function for an id made of several. */
  id?: string | ((row: T) => Id)
  title: (row: T) => string
  /** Its page's heading, when it isn't the title: "Order SO-10240". Lists and links keep the title. */
  heading?: (row: T) => Text
  description?: (row: T) => string
  columns: readonly KnownColumn[]
  searchable?: boolean
  defaultSort?: readonly SortSpec[]
  /**
   * Whether the person may use a verb (`list`, `create`, `update`, `remove`…), on the row for a verb about one:
   * `({ verb, has }) => verb === ResourceAction.list || has(Permission.ordersWrite)`. It answers as an action's `can`:
   * `Hidden` leaves the verb's buttons, menu items, pages and agent tools out.
   */
  can?: (context: ResourceCanContext<T>) => CanAnswer
  /** The state's column reads "Paid for 3 days". */
  states?: ResourceStates<T>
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
  /**
   * The rules over several fields or the record being edited, each answer by its field's key. Forms, cells edited in
   * place, imports and agents run it once each value passes its own.
   */
  check?: (
    values: Readonly<Record<string, unknown>>,
    context: { readonly row: T | undefined },
  ) => Readonly<Record<string, Text | undefined>> | undefined
  /** What a new record's form opens with. */
  defaults?: Readonly<Record<string, unknown>>
  /** What its screens say after a write or a conflict, over the catalog's. */
  messages?: ResourceSentences<T>
  /**
   * What a view's changes do to the browser's history. `ListHistory.push` by default: Back undoes a page, a filter or a
   * sort; what's typed in the search replaces.
   */
  history?: ListHistory
  /** What the list's answer says beside its rows; its blocks show it above the list and under the columns. */
  summary?: ResourceSummaryOptions<SummaryRecord>
}

/** The actions `actions` gave, as `resource.actions()` returns them: each with its row, input and result. */
export type ResourceListed<A> = { readonly "~actions"?: A }

// Spec: the type is read from the option only when `actions()` is called, so a resource and its actions may name each other.
type Listed<A> = A extends () => infer L ? L : A extends readonly unknown[] ? A : readonly AnyAction[]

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
  /** The record's field that holds it, when a body sends it under another key (`customer` for `customer_id`). */
  from?: string
  /** The field of the related record that names it; its resource's title by default. */
  show?: string
  /** The backend sends the record under the relation's name, so it's never read apart. */
  carried?: true
}

/** The field with a record's state, and the one with the instant it entered it, read on the app's clock. */
export type ResourceStates<T> = { field: Path<T> | (string & {}); since: Path<T> | (string & {}) }

export type { ResolvedColumn, ResolvedField, ResolvedFilter }

/** `parent` is the parent record's id, as written in the path, for a resource with a `scope`. */
export type ResourceMatch = { screen: ScreenKind; id?: string; tab?: string; parent?: string }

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

export type Resource<
  T,
  Id = string,
  F = Record<string, unknown>,
  Key extends string = string,
  D extends Definition = Definition,
> = {
  readonly key: Key
  /** Each field as it was declared, for an action's input to reuse: `products.fields.stock`. */
  readonly fields: D["fields"]
  /** The filters that aren't fields. */
  readonly filterFields: D["filterFields"]
  /** Carried by type only: `Row`, `CreateInput`, `UpdateInput` and `ListFilter` read it. */
  readonly "~types": DefinitionTypes<T, Id, F, D>
  /** Its words in the source language, whose shape a translation has. */
  readonly "~words": DefinitionWords<D>
  /** What `defineResource` was given, for the tools that read a definition: `checkApp`. */
  readonly "~given": GivenDefinition | undefined
  /** Where a language's catalog keeps its words. */
  readonly "~catalog": CatalogPlace
  readonly options: ResourceOptions<T, Id, F, Key>
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Resource<T, Id, F, Key, D>
  readonly gender: string | undefined
  readonly service: ResourceService<T, Id, F>
  readonly schema: StandardSchema<unknown, T> | undefined
  readonly icon: RegisteredIcon | undefined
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
  /** The sentence after deleting `row`: `messages.removed`, else `resources.<key>.success.remove`, with `{title}`. */
  removedText(row: T): string | undefined
  /** `messages.conflict`'s sentence; `conflictText` gives the backend's or the catalog's without one. */
  conflictMessage(row: T, current: T): string | undefined
  title(row: T): string
  /** `heading`, else the title. */
  heading(row: T): string
  /** The record's first text field, which a quick create fills. */
  readonly titleField: string | undefined
  /** `undefined` without a `titleField`. */
  inputFromText(text: string): Partial<T> | undefined
  description(row: T): string | undefined
  idOf(row: T): Id
  /** The field with the id; `undefined` for one a function makes of several. */
  readonly idField: string | undefined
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
   * What the record's page shows, in order: every field but `data` and passwords, those the list leaves out too
   * (`column: false`, `Column.optional`).
   */
  recordColumns(): ResolvedColumn<T>[]
  /**
   * The fields of a record's lines or group as columns. Empty for any other field.
   */
  embeddedColumns(relation: string): ResolvedColumn<unknown>[]
  /** What the person of `session` sees of it; `undefined` without a `summary`. */
  summary(context?: { session?: Session | null | undefined }): ResolvedSummary | undefined
  fieldLabel(path: string): string | undefined
  /** The fields a form of `stage` shows, worded and with their limits. */
  formFields(stage: FormStage): ResolvedField<T>[]
  filters(): ResolvedFilter[]
  properties(): readonly SchemaProperty[]
  /** A record keeps its keys for the service to check; anything else is no filter. `q` stays, as the search text. */
  filterOf(value: unknown): F & { q?: string | undefined }
  inputOf(value: unknown): Partial<T>
  check(action: ResourceAction, row?: T, context?: CheckContext): Decision
  /**
   * Whether to offer `action` at all: `false` where `can` answers `Hidden` or the service can't do it. `check` says
   * whether it's on, and why not.
   */
  visibleFor(action: ResourceAction, row?: T, context?: CheckContext): boolean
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
  at(parentId: unknown): Resource<T, Id, F, Key, D>
  /** Its actions, each in the resource's locale, typed as its `actions` option gave them. */
  actions<A>(this: ResourceListed<A>): Listed<A>
  readonly audit: ResourceAudit<T, Id> | undefined
}
