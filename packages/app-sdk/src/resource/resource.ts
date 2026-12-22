import { JsonType, NewRows, RelationKind, ResourceTab } from "../core/constants.ts"
import { assumeType } from "../core/assume.ts"
import type { GivenDefinition } from "../field/declared.ts"
import type { CallContext, PageSourceLike, Query } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { isUnlisted } from "../services/read-only-service.ts"
import { defined, dependentsOf } from "./dependents.ts"
import { queryRoot, searchKey } from "./query-keys.ts"
import type { RelationContext, Relations } from "./relations.ts"
import { includeOf, relationsRead, resolveRelations } from "./relation-support.ts"
import { registerResource } from "./registered.ts"
import type {
  Resource,
  RefreshPolicy,
  ResolvedRefresh,
  ResourceOptions,
  ResourceScreens,
  RoutedScreen,
  ScreenComponent,
  SourceOptions,
  SourceReading,
} from "./resource-types.ts"
import { resourceTexts } from "./resource-texts.ts"
import { boundResource, registerScoped, resolveScope } from "./scope.ts"
import { resourceMatcher, segment } from "./resource-match.ts"
import { resourceVerbs } from "./resource-verbs.ts"
import { resourceWords } from "./resource-words.ts"
import type { DefinedWords } from "../field/defined-words.ts"
import type { FieldTexts } from "../field/field-words.ts"
import type { Definition, DefinitionWords } from "../field/field-types.ts"
import { resourcePlace } from "./resource-place.ts"
import { listPage } from "./resource-summary.ts"
import { zodIntrospect, type SchemaProperty } from "./schema.ts"
import { sessionScope } from "../session/scope.ts"
import { sendRequest } from "../action/action-request.ts"
import { installRequestSender } from "../action/request-sender.ts"
import type { Session } from "../session/session.ts"
import { followAppLocale, perLocale } from "../i18n/current-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import { untilKnown } from "../session/until-known.ts"

export type * from "./resource-types.ts"
export type * from "./resource-capability.ts"
export { dependentsOf }

export { queryRoot, searchKey }

/** A list's own policy wins over the resource's. */
export function refreshPolicy(
  resource: { readonly refresh: ResolvedRefresh },
  overrides: RefreshPolicy = {},
): ResolvedRefresh {
  return {
    onFocus: overrides.onFocus ?? resource.refresh.onFocus,
    onReconnect: overrides.onReconnect ?? resource.refresh.onReconnect,
    interval: overrides.interval ?? resource.refresh.interval,
    staleTime: overrides.staleTime ?? resource.refresh.staleTime,
    newRows: overrides.newRows ?? resource.refresh.newRows,
    newRowsCount: overrides.newRowsCount ?? resource.refresh.newRowsCount,
  }
}

function routedSegment<Props>(route: RoutedScreen<Props> | undefined, fallback: string) {
  if (isString(route)) return route
  if (isRecord(route) && isString(route.segment)) return route.segment
  return fallback
}

function routedScreen<Props>(route: RoutedScreen<Props> | undefined): ScreenComponent<Props> | undefined {
  if (isFunction(route)) return route
  if (isRecord(route) && isFunction(route.screen)) return route.screen
  return undefined
}

/** The parts a definition made from fields resolves by itself. */
export type Defined<T> = {
  readonly words: (texts: FieldTexts) => DefinedWords<T>
  /** Its words in the source language. */
  readonly source: () => DefinitionWords<Definition>
  /** What `defineResource` was given; the package makes some of its own without it. */
  readonly given?: GivenDefinition
}

export function createResource<T, Id, F, Key extends string>(
  options: ResourceOptions<T, Id, F, Key>,
  definition: Definition,
  made: Defined<T>,
): Resource<T, Id, F, Key> {
  installRequestSender(sendRequest)
  let cachedProperties: readonly SchemaProperty[] | undefined
  const properties = () => {
    cachedProperties ??= options.schema ? ((options.introspect ?? zodIntrospect)(options.schema) ?? []) : []
    return cachedProperties
  }
  const { id: named = "id" } = options
  const idField = isFunction(named) ? undefined : named
  const idOf = (row: T): Id => {
    if (isFunction(named)) return named(row)
    // Workaround: a row's id is the property that names it, whose type is the service's `Id`.
    return assumeType<Id>(valueAt(row, named))
  }
  // Perf: read when asked for; a relation's type is its resource's, whose module may load later.
  const firstText = () => properties().find((property) => property.type === JsonType.string && property.key !== idField)
  const { title } = options
  const routes = {
    base: segment(options.routes?.base ?? options.key),
    create: segment(routedSegment(options.routes?.create, "new")),
    edit: segment(routedSegment(options.routes?.edit, "edit")),
  }
  const createScreen = routedScreen(options.routes?.create)
  const editScreen = routedScreen(options.routes?.edit)
  const screens: ResourceScreens<T, Id, F> = {
    ...(options.routes?.list ? { list: options.routes.list } : {}),
    ...(createScreen ? { create: createScreen } : {}),
    ...(options.routes?.detail ? { detail: options.routes.detail } : {}),
    ...(editScreen ? { edit: editScreen } : {}),
  }
  const detailTabs = new Set((options.detail?.tabs ?? []).map((tab) => tab.id))
  const idKey = (id: Id) => String(id)
  const parseId = (raw: string): Id => {
    const type = properties().find((property) => property.key === idField)?.type
    const asNumber = type === JsonType.number || type === JsonType.integer
    // Workaround: an id read from a URL is text; the schema says whether the service's `Id` is a number.
    return assumeType<Id>(asNumber && raw.trim() !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : raw)
  }
  const relations: Relations = options.relations ?? {}

  const words = resourceWords({ options, relations, title, fields: definition.fields, defined: made.words })

  // Workaround: a filter that crossed a boundary (URL, agent, table) is a record the service validates as its `F`.
  const filterOf = (value: unknown) => assumeType<F & { q?: string | undefined }>(isRecord(value) ? value : {})
  // Workaround: as above; the values passed the resource's schema, or are a text in one of `T`'s text properties.
  const inputOf = (value: unknown) => assumeType<Partial<T>>(isRecord(value) ? value : {})
  options.service.serves?.({ schema: options.schema, idField, idOf, relations })
  const softDelete = options.softDelete ?? options.service.capabilities.restore === true
  const queryKey = [queryRoot, options.key] as const
  const sources = new WeakMap<Session, PageSourceLike<T, F & { q?: string | undefined }>>()

  async function listWith(query: Query<F>, context: RelationContext, paths: readonly string[] = []) {
    const include = includeOf(relations, paths)
    const page = await listPage(resource, include.length > 0 ? { ...query, include } : query, context)
    if (include.length === 0) return page
    return { ...page, items: await resolveRelations(resource, page.items, paths, context) }
  }

  function sourceFor({ session, paths, context }: SourceOptions = {}): PageSourceLike<
    T,
    F & { q?: string | undefined }
  > {
    return sourceOf(session, paths === undefined ? undefined : { paths, context })
  }

  function queryOf(request: {
    filter?: unknown
    sort: Query<F>["sort"]
    size: number
    position: Query<F>["position"]
  }) {
    const { [searchKey]: search, ...rest } = isRecord(request.filter) ? request.filter : {}
    const { sort, size, position } = request
    return { filter: filterOf(rest), search: isString(search) ? search : undefined, sort, size, position }
  }

  function sourceOf(
    session: Session | undefined,
    reading: SourceReading | undefined,
  ): PageSourceLike<T, F & { q?: string | undefined }> {
    if (reading && includeOf(relations, reading.paths).length > 0) {
      const plain = sourceOf(session, undefined)
      return {
        ...plain,
        key: [...queryKey, "with", relationsRead(relations, reading.paths).join(","), sessionScope(session)],
        async fetchPage(request, { signal }) {
          await untilKnown(session, signal)
          return listWith(queryOf(request), { ...reading.context, signal, session }, reading.paths)
        },
      }
    }
    if (session) {
      const known = sources.get(session)
      if (known) return known
    }
    const context = (signal: AbortSignal): CallContext => ({ signal, session })
    const source: PageSourceLike<T, F & { q?: string | undefined }> = {
      key: session === undefined ? queryKey : [...queryKey, sessionScope(session)],
      getId: (row) => idKey(idOf(row)),
      capabilities: options.service.capabilities,
      async fetchPage(request, { signal }) {
        await untilKnown(session, signal)
        return listPage(resource, queryOf(request), context(signal))
      },
      ...(options.service.count
        ? {
            async fetchTotal(filter: F & { q?: string | undefined }, { signal }: { signal: AbortSignal }) {
              await untilKnown(session, signal)
              const { [searchKey]: search, ...rest } = isRecord(filter) ? filter : {}
              return options.service.count!(filterOf(rest), {
                ...context(signal),
                search: isString(search) && search !== "" ? search : undefined,
              })
            },
          }
        : {}),
    }
    if (session) sources.set(session, source)
    return source
  }

  const base = words(resourceTexts(options.key, undefined))
  const wordsIn = perLocale((locale: Locale) => words(resourceTexts(options.key, locale)))
  const { visibleFor, checkIn } = resourceVerbs(options, softDelete)

  const scope = resolveScope(options.scope)
  const bound = new WeakMap<object, Map<string, Resource<T, Id, F, Key>>>()
  function at(this: Resource<T, Id, F, Key>, parentId: unknown): Resource<T, Id, F, Key> {
    if (!scope)
      throw new Error(
        `The resource "${options.key}" has no scope: defineResource({ scope: { parent, key } }) lists it under a parent.`,
      )
    const byParent = bound.get(this) ?? new Map<string, Resource<T, Id, F, Key>>()
    bound.set(this, byParent)
    const parentKey = String(parentId)
    const known = byParent.get(parentKey)
    if (known) return known
    const under = boundResource(this, scope, routes, parentId)
    byParent.set(parentKey, under)
    return under
  }

  const match = resourceMatcher({
    routes,
    scope,
    single: isUnlisted(options.service),
    hasTab: (tab) =>
      relations[tab]?.kind === RelationKind.hasMany ||
      detailTabs.has(tab) ||
      (tab === ResourceTab.history && options.audit?.history !== undefined),
  })

  const localized = new WeakMap<object, WeakMap<Locale, Resource<T, Id, F, Key>>>()
  const origins = new WeakMap<object, Resource<T, Id, F, Key>>()
  function inLocale(this: Resource<T, Id, F, Key>, locale: Locale | undefined): Resource<T, Id, F, Key> {
    const from = origins.get(this) ?? this
    if (!locale) return from
    const byLocale = localized.get(from) ?? new WeakMap<Locale, Resource<T, Id, F, Key>>()
    localized.set(from, byLocale)
    const known = byLocale.get(locale)
    if (known) return known
    const localResource: Resource<T, Id, F, Key> = {
      ...from,
      ...words(resourceTexts(options.key, locale)),
      check: checkIn(locale),
      locale,
    }
    origins.set(localResource, from)
    byLocale.set(locale, localResource)
    return localResource
  }

  // Workaround: `~types` carries types and never exists.
  const resource: Resource<T, Id, F, Key> = assumeType<Resource<T, Id, F, Key>>({
    key: options.key,
    fields: definition.fields,
    filterFields: definition.filterFields,
    "~catalog": resourcePlace(options.key),
    get "~words"() {
      return made.source()
    },
    "~given": made.given,
    options,
    locale: undefined,
    in: inLocale,
    gender: base.gender,
    service: options.service,
    schema: options.schema,
    icon: options.icon,
    staleTime: options.refresh?.staleTime ?? options.staleTime ?? 30_000,
    refresh: {
      onFocus: options.refresh?.onFocus ?? false,
      onReconnect: options.refresh?.onReconnect ?? true,
      interval: options.refresh?.interval ?? false,
      staleTime: options.refresh?.staleTime ?? options.staleTime ?? 30_000,
      newRows: options.refresh?.newRows ?? NewRows.hold,
      newRowsCount: options.refresh?.newRowsCount,
    },
    exportLimit: options.exportLimit ?? 10_000,
    shortcuts: options.shortcuts ?? {},
    searchable: options.searchable ?? true,
    softDelete,
    defaultSort: options.defaultSort ?? [],
    queryKey,
    label: base.label,
    createLabel: base.createLabel,
    submitLabel: base.submitLabel,
    successText: base.successText,
    removedText: base.removedText,
    conflictMessage: base.conflictMessage,
    title,
    heading: base.heading,
    get titleField() {
      return firstText()?.key
    },
    inputFromText(text) {
      const first = firstText()
      return first ? inputOf({ [first.key]: text }) : undefined
    },
    description: (row) => options.description?.(row),
    idOf,
    idField,
    versionOf: (row) => (options.concurrency ? options.concurrency.version(row) : options.service.versionOf?.(row)),
    versioned: options.concurrency !== undefined || options.service.capabilities.versioned === true,
    idKey,
    parseId,
    source: sourceOf(undefined, undefined),
    sourceFor,
    listWith,
    columns: base.columns,
    recordColumns: base.recordColumns,
    embeddedColumns: base.embeddedColumns,
    summary: base.summary,
    fieldLabel: base.fieldLabel,
    formFields: base.formFields,
    filters: base.filters,
    properties,
    filterOf,
    inputOf,
    check: checkIn(undefined),
    visibleFor,
    routes,
    screens,
    detail: base.detail,
    paths: {
      list: () => `/${routes.base}`,
      create: () => `/${routes.base}/${routes.create}`,
      detail: (id) => `/${routes.base}/${encodeURIComponent(idKey(id))}`,
      edit: (id) => `/${routes.base}/${encodeURIComponent(idKey(id))}/${routes.edit}`,
      tab: (id, relation) => `/${routes.base}/${encodeURIComponent(idKey(id))}/${encodeURIComponent(relation)}`,
      record: (row) =>
        scope ? resource.at(valueAt(row, scope.key)).paths.detail(idOf(row)) : resource.paths.detail(idOf(row)),
    },
    relations,
    scope,
    parent: undefined,
    at,
    match,
    actions: base.actions,
    audit: options.audit,
  } satisfies Omit<Resource<T, Id, F, Key>, "~types">)
  followAppLocale(resource, ["gender", "createLabel", "detail"], wordsIn)
  if (Object.keys(relations).length > 0) defined.add(resource)
  registerResource(resource)
  registerScoped(resource)
  return resource
}
