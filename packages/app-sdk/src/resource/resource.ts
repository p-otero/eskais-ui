import { JsonType, NewRows, RelationKind, ResourceAction, ResourceScreen, ResourceTab } from "../core/constants.ts"
import { assumeType } from "../core/assume.ts"
import {
  checkContext,
  isSession,
  type CallContext,
  type CheckContext,
  type PageSourceLike,
  type Query,
} from "../core/contracts.ts"
import { isFunction, isRecord, isString, isText } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { firstRefusal, refuse, toAllowed, type Allowed } from "../core/refusal.ts"
import { defined, dependentsOf } from "./resource-relations.ts"
import {
  includeOf,
  registerResource,
  resolveRelations,
  type RelationContext,
  type RelationRows,
  type Relations,
} from "./relations.ts"
import type {
  DefineResourceOptions,
  Resource,
  RefreshPolicy,
  ResolvedRefresh,
  ResourceInputs,
  ResourceMatch,
  ResourceOptions,
  ResourceScreens,
  RoutedScreen,
  ScreenComponent,
  SourceOptions,
  SourceReading,
} from "./resource-types.ts"
import { resourceTexts } from "./resource-texts.ts"
import { boundResource, registerScoped, resolveScope } from "./scope.ts"
import { resourceWords } from "./resource-words.ts"
import { zodIntrospect, type SchemaProperty } from "./schema.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { followAppLocale, packageText, perLocale } from "../i18n/app-locale.ts"
import { refusalIn, type Locale } from "../i18n/locale.ts"

export type * from "./resource-types.ts"
export { dependentsOf }

/** The first part of every key this package caches under: signing out or switching tenant drops what it finds. */
export const queryRoot = "app-sdk"

export const searchKey = "q"
const writes = new Set<string>([
  ResourceAction.create,
  ResourceAction.update,
  ResourceAction.remove,
  ResourceAction.restore,
  ResourceAction.import,
])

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

function segment(value: string) {
  return value.replace(/^\/+|\/+$/gu, "")
}

/**
 * Curried, `defineResource<Customer>()({ … })`, so `T` is given and the rest inferred. Columns, fields and filters left
 * out come from the schema. The create and update bodies are the service's: an order created with its lines takes
 * `restService<Order, number, F, OrderInput>(…)`.
 */
export function defineResource<T>() {
  return function define<
    Id = string,
    F = Record<string, unknown>,
    const R extends Relations = {},
    const Key extends string = string,
    Create = Partial<T>,
    Update = Partial<T>,
  >(
    options: DefineResourceOptions<T, Id, F, R, Key, Create, Update>,
  ): Resource<T & RelationRows<R>, Id, F, Key> & ResourceInputs<Create, Update> {
    // Workaround: a row read with its relations is `T` with each relation's record added under its name; the
    // options describe `T`, which every such row still is. The service's bodies are records like `Partial<T>`.
    return createResource(assumeType<ResourceOptions<T & RelationRows<R>, Id, F, Key>>(options))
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

function createResource<T, Id, F, Key extends string>(
  options: ResourceOptions<T, Id, F, Key>,
): Resource<T, Id, F, Key> {
  let cachedProperties: readonly SchemaProperty[] | undefined
  const properties = () => {
    cachedProperties ??= options.schema ? ((options.introspect ?? zodIntrospect)(options.schema) ?? []) : []
    return cachedProperties
  }
  const idOf = (row: T): Id => {
    if (options.id) return options.id(row)
    // Workaround: without `id`, a row's id is its `id` property, whose type is the service's `Id`.
    return assumeType<Id>(valueAt(row, "id"))
  }
  const firstText = properties().find((property) => property.type === JsonType.string && property.key !== "id")
  const title = (row: T) => {
    if (options.title) return options.title(row)
    const value = firstText ? valueAt(row, firstText.key) : undefined
    return isText(value) ? value : String(idOf(row))
  }
  const routes = {
    base: segment(options.routes?.base ?? options.key),
    create: segment(routedSegment(options.routes?.create, "new")),
    edit: segment(routedSegment(options.routes?.edit, "edit")),
  }
  const createScreen = routedScreen(options.routes?.create)
  const editScreen = routedScreen(options.routes?.edit)
  const screens: ResourceScreens<Id> = {
    ...(options.routes?.list ? { list: options.routes.list } : {}),
    ...(createScreen ? { create: createScreen } : {}),
    ...(options.routes?.detail ? { detail: options.routes.detail } : {}),
    ...(editScreen ? { edit: editScreen } : {}),
  }
  const detailTabs = new Set((options.detail?.tabs ?? []).map((tab) => tab.id))
  const idKey = (id: Id) => String(id)
  const numericIds = properties().find((property) => property.key === "id")
  const parseId = (raw: string): Id => {
    const asNumber =
      options.id === undefined && (numericIds?.type === JsonType.number || numericIds?.type === JsonType.integer)
    // Workaround: an id read from a URL is text; the schema says whether the service's `Id` is a number, unless `id`
    // reads another field.
    return assumeType<Id>(asNumber && raw.trim() !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : raw)
  }
  const { history: _history, ...stamps } = options.audit ?? {}
  const auditKeys = new Set<string>(Object.values(stamps).filter(isString))
  const relations: Relations = options.relations ?? {}

  const words = resourceWords({ options, properties, relations, auditKeys, numericIds, title })

  // Workaround: a filter that crossed a boundary (URL, agent, table) is a record the service validates as its `F`.
  const filterOf = (value: unknown) => assumeType<F & { q?: string | undefined }>(isRecord(value) ? value : {})
  const softDelete = options.softDelete ?? options.service.capabilities.restore === true
  const queryKey = [queryRoot, options.key] as const
  const sources = new WeakMap<Session, PageSourceLike<T, F & { q?: string | undefined }>>()

  async function listWith(query: Query<F>, context: RelationContext, paths: readonly string[] = []) {
    const include = includeOf(relations, paths)
    const page = await options.service.list(include.length > 0 ? { ...query, include } : query, context)
    if (include.length === 0) return page
    return { ...page, items: await resolveRelations(resource, page.items, paths, context) }
  }

  function sourceFor(
    given?: SourceOptions | Session,
    legacyReading?: SourceReading,
  ): PageSourceLike<T, F & { q?: string | undefined }> {
    const {
      session,
      paths,
      context: readingContext,
    } = given === undefined || isSession(given) ? { session: given, ...legacyReading } : given
    const reading = paths === undefined ? undefined : { paths, context: readingContext }
    return sourceOf(session, reading)
  }

  function sourceOf(
    session: Session | undefined,
    reading: SourceReading | undefined,
  ): PageSourceLike<T, F & { q?: string | undefined }> {
    if (reading && includeOf(relations, reading.paths).length > 0) {
      const plain = sourceOf(session, undefined)
      return {
        ...plain,
        key: [...queryKey, "with", includeOf(relations, reading.paths).toSorted().join(","), sessionScope(session)],
        fetchPage(request, { signal }) {
          const { [searchKey]: search, ...rest } = isRecord(request.filter) ? request.filter : {}
          return listWith(
            {
              filter: filterOf(rest),
              search: isString(search) ? search : undefined,
              sort: request.sort,
              size: request.size,
              position: request.position,
            },
            { ...reading.context, signal, session },
            reading.paths,
          )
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
      fetchPage(request, { signal }) {
        const { [searchKey]: search, ...rest } = isRecord(request.filter) ? request.filter : {}
        const filter = filterOf(rest)
        return options.service.list(
          {
            filter,
            search: isString(search) ? search : undefined,
            sort: request.sort,
            size: request.size,
            position: request.position,
          },
          context(signal),
        )
      },
      ...(options.service.count
        ? {
            fetchTotal(filter: F & { q?: string | undefined }, { signal }: { signal: AbortSignal }) {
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
  const checkIn =
    (locale: Locale | undefined): Resource<T, Id, F, Key>["check"] =>
    (action: ResourceAction, row?: T, given?: CheckContext | Session, legacyNotAllowed?: string): Allowed => {
      const { session, notAllowed = "" } = checkContext(given, legacyNotAllowed)
      if (options.service.capabilities.readOnly === true && writes.has(action))
        return refuse(packageText("refusals.readOnly", undefined, locale))
      if (action === ResourceAction.restore && !softDelete)
        return refuse(packageText("refusals.noSoftDelete", undefined, locale))
      if (action === ResourceAction.history && options.audit?.history === undefined)
        return refuse(packageText("refusals.noHistory", undefined, locale))
      return firstRefusal(
        toAllowed(refusalIn(options.can?.(action, row, session), locale), notAllowed),
        toAllowed(session?.can(action, { resource: options.key, row }), notAllowed),
      )
    }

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
    const made = boundResource(this, scope, routes, parentId)
    byParent.set(parentKey, made)
    return made
  }

  function matchUnder(parts: readonly string[]): ResourceMatch | undefined {
    const baseParts = routes.base.split("/").filter(Boolean)
    if (baseParts.some((part, index) => parts[index] !== part)) return undefined
    const [first, second, ...extra] = parts.slice(baseParts.length)
    if (extra.length > 0) return undefined
    if (first === undefined) return { screen: ResourceScreen.list }
    if (first === routes.create && second === undefined) return { screen: ResourceScreen.create }
    if (second === undefined) return { screen: ResourceScreen.detail, id: decodeURIComponent(first) }
    if (second === routes.edit) return { screen: ResourceScreen.edit, id: decodeURIComponent(first) }
    const tab = decodeURIComponent(second)
    if (relations[tab]?.kind === RelationKind.hasMany || detailTabs.has(tab))
      return { screen: ResourceScreen.detail, id: decodeURIComponent(first), tab }
    if (tab === ResourceTab.history && options.audit?.history !== undefined)
      return { screen: ResourceScreen.detail, id: decodeURIComponent(first), tab }
    return undefined
  }

  function match(pathname: string): ResourceMatch | undefined {
    const parts = segment(pathname).split("/").filter(Boolean)
    if (!scope) return matchUnder(parts)
    const parentParts = scope.parent().routes.base.split("/").filter(Boolean)
    if (parentParts.some((part, index) => parts[index] !== part)) return undefined
    const parentId = parts[parentParts.length]
    if (parentId === undefined) return undefined
    const found = matchUnder(parts.slice(parentParts.length + 1))
    return found ? { ...found, parent: decodeURIComponent(parentId) } : undefined
  }

  const localized = new WeakMap<object, WeakMap<Locale, Resource<T, Id, F, Key>>>()
  const origins = new WeakMap<object, Resource<T, Id, F, Key>>()
  function inLocale(this: Resource<T, Id, F, Key>, locale: Locale | undefined): Resource<T, Id, F, Key> {
    const from = origins.get(this) ?? this
    if (!locale) return from
    const byLocale = localized.get(from) ?? new WeakMap<Locale, Resource<T, Id, F, Key>>()
    localized.set(from, byLocale)
    const known = byLocale.get(locale)
    if (known) return known
    const made: Resource<T, Id, F, Key> = {
      ...from,
      ...words(resourceTexts(options.key, locale)),
      check: checkIn(locale),
      locale,
    }
    origins.set(made, from)
    byLocale.set(locale, made)
    return made
  }

  const resource: Resource<T, Id, F, Key> = {
    key: options.key,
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
    title,
    titleField: firstText?.key,
    // Workaround: the title field is one of `T`'s text properties, so a text in it is part of a `T`.
    inputFromText: (text) => (firstText ? assumeType<Partial<T>>({ [firstText.key]: text }) : undefined),
    description: (row) => options.description?.(row),
    idOf,
    versionOf: (row) => (options.concurrency ? options.concurrency.version(row) : options.service.versionOf?.(row)),
    versioned: options.concurrency !== undefined || options.service.capabilities.versioned === true,
    idKey,
    parseId,
    source: sourceOf(undefined, undefined),
    sourceFor,
    listWith,
    columns: base.columns,
    embeddedColumns: base.embeddedColumns,
    fieldLabel: base.fieldLabel,
    fields: base.fields,
    filters: base.filters,
    properties,
    filterOf,
    // Workaround: as above, the values passed the resource's schema before they reach here.
    inputOf: (value) => assumeType<Partial<T>>(isRecord(value) ? value : {}),
    check: checkIn(undefined),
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
  }
  followAppLocale(resource, ["gender", "createLabel", "detail"], wordsIn)
  if (Object.keys(relations).length > 0) defined.add(resource)
  registerResource(resource)
  registerScoped(resource)
  return resource
}
