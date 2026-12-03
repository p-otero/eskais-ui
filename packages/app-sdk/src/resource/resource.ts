import {
  FieldKind,
  RelationKind,
  RowsMode,
  FilterKind,
  FormStage,
  JsonType,
  ResourceAction,
  ResourceScreen,
  ColumnKind,
} from "../core/constants.ts"
import { assumeType } from "../core/assume.ts"
import type { CallContext, PageSourceLike, Query } from "../core/contracts.ts"
import { isFunction, isRecord, isString, isText } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { firstRefusal, toAllowed } from "../core/refusal.ts"
import { columnKindOf, fieldKindOf, isGroup, optionsOfEnum, propertyAt } from "./resource-schema.ts"
import { defined, dependentsOf, inheritedColumn, relationTools, valueLabelsIn } from "./resource-relations.ts"
import {
  includeOf,
  registerResource,
  resolveRelations,
  type RelationContext,
  type RelationRows,
  type Relations,
} from "./relations.ts"
import type {
  ColumnDef,
  FieldDef,
  FieldGroup,
  ResolvedColumn,
  ResolvedField,
  DefineResourceOptions,
  ResolvedFilter,
  Resource,
  ResourceOptions,
} from "./resource-types.ts"
import { zodIntrospect, type SchemaProperty } from "./schema.ts"
import type { Session } from "../session/session.ts"

export type * from "./resource-types.ts"
export { dependentsOf }

export const searchKey = "q"
const always = () => true
const never = () => false

function segment(value: string) {
  return value.replace(/^\/+|\/+$/gu, "")
}

/**
 * Declares a resource. Called twice, `defineResource<Customer>()({ … })`, so `T` is given by hand and the rest is
 * inferred. Columns, fields and filters left out come from the schema (Zod 4 first).
 */
export function defineResource<T>() {
  return function define<Id = string, F = Record<string, unknown>, const R extends Relations = {}>(
    options: DefineResourceOptions<T, Id, F, R>,
  ): Resource<T & RelationRows<R>, Id, F> {
    // Workaround: a row read with its relations is `T` with each relation's record added under its name; the
    // options describe `T`, which every such row still is.
    return createResource(assumeType<ResourceOptions<T & RelationRows<R>, Id, F>>(options))
  }
}

function createResource<T, Id, F>(options: ResourceOptions<T, Id, F>): Resource<T, Id, F> {
  let cachedProperties: readonly SchemaProperty[] | undefined
  const properties = () => {
    cachedProperties ??= options.schema ? ((options.introspect ?? zodIntrospect)(options.schema) ?? []) : []
    return cachedProperties
  }
  const label = (count = 1) =>
    isFunction(options.label) ? options.label(count) : count === 1 ? options.label.one : options.label.other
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
    create: segment(options.routes?.create ?? "new"),
    edit: segment(options.routes?.edit ?? "edit"),
  }
  const idKey = (id: Id) => String(id)
  const numericIds = properties().find((property) => property.key === "id")
  const parseId = (raw: string): Id => {
    const decoded = decodeURIComponent(raw)
    const asNumber = numericIds?.type === JsonType.number || numericIds?.type === JsonType.integer
    // Workaround: an id read from a URL is text; the schema says whether the service's `Id` is a number.
    return assumeType<Id>(
      asNumber && decoded.trim() !== "" && !Number.isNaN(Number(decoded)) ? Number(decoded) : decoded,
    )
  }
  const auditKeys = new Set<string>(Object.values(options.audit ?? {}).filter(isString))
  const relations: Relations = options.relations ?? {}
  const { relationAt, relationField } = relationTools<T>({
    relations,
    properties,
    introspect: options.introspect,
  })

  function declaredKind(key: string) {
    const declared = (options.fields ?? []).flatMap((entry) => (isGroup(entry) ? entry.fields : [entry]))
    const field = declared.find((entry) => entry.key === key)
    if (field?.as !== undefined) return field.as
    const property = propertyAt(properties(), key)
    return property ? fieldKindOf(property) : undefined
  }

  const valueLabelsOf = (key: string) => valueLabelsIn(options, key)

  function columns(): ResolvedColumn<T>[] {
    const declared: readonly ColumnDef<T>[] =
      options.columns ??
      properties()
        .filter(
          (property) =>
            property.type !== JsonType.object &&
            !(property.type === JsonType.array && property.items?.type === JsonType.object),
        )
        .filter((property) => property.key !== "id" || !numericIds)
        .map((property) => ({ key: property.key, ...(auditKeys.has(property.key) ? { hidden: true } : {}) }))
    return declared.map((column) => {
      const property = propertyAt(properties(), column.key)
      const sortField = column.sortable === true ? column.key : isString(column.sortable) ? column.sortable : undefined
      const enumOptions = optionsOfEnum(property, column.valueLabels ?? valueLabelsOf(column.key))
      const field = declaredKind(column.key)
      const reached = relationAt(column.key)
      const related = reached?.relation.target()
      const relatedLabel = reached
        ? reached.rest === undefined
          ? related?.label(reached.relation.kind === RelationKind.belongsTo ? 1 : 2)
          : `${related?.label(1) ?? reached.relation.name} · ${
              propertyAt(related?.properties() ?? [], reached.rest)?.title ?? reached.rest
            }`
        : undefined
      const sortable =
        reached === undefined || (reached.rest !== undefined && options.service.capabilities.relationSort === true)
      const inherited = inheritedColumn(related, reached?.rest)
      const tones = column.tones ?? inherited.tones
      const inheritedKind = inherited.kind(tones !== undefined)
      const align = column.align ?? inherited.align
      const relatedOptions = inherited.options
      return {
        key: column.key,
        label: column.label ?? relatedLabel ?? property?.title ?? column.key,
        kind:
          column.as ??
          (reached
            ? (inheritedKind ?? ColumnKind.text)
            : property
              ? columnKindOf(property, column.tones !== undefined)
              : ColumnKind.text),
        hidden: column.hidden ?? false,
        ...(tones ? { tones } : {}),
        ...(relatedOptions && !enumOptions ? { options: relatedOptions } : {}),
        ...(column.cell ? { cell: column.cell } : {}),
        ...(sortField === undefined || !sortable ? {} : { sortField }),
        ...(reached
          ? { relation: reached.relation, ...(reached.rest === undefined ? {} : { relationPath: reached.rest }) }
          : {}),
        ...(column.width === undefined ? {} : { width: column.width }),
        ...(align === undefined ? {} : { align }),
        ...(column.mobile === undefined ? {} : { mobile: column.mobile }),
        ...(enumOptions ? { options: enumOptions } : {}),
        ...(field === undefined ? {} : { field }),
      }
    })
  }

  function resolveField(field: FieldDef<T>, group?: FieldGroup<T>): ResolvedField<T> {
    if (field.as === undefined || field.as === FieldKind.resource || field.as === FieldKind.rows) {
      const related = relationField(field, group)
      if (related) return related
    }
    const property = propertyAt(properties(), field.key)
    const readOnly = field.readOnly
    const hidden = field.hidden
    const fieldOptions = field.options ?? optionsOfEnum(property, field.valueLabels ?? valueLabelsOf(field.key))
    const description = field.description ?? property?.description
    return {
      key: field.key,
      label: field.label ?? property?.title ?? field.key,
      kind: field.as ?? (field.resource ? FieldKind.resource : fieldKindOf(property)),
      required: property?.required ?? false,
      multiple: field.multiple ?? property?.type === JsonType.array,
      readOnly: isFunction(readOnly) ? readOnly : readOnly === true || property?.readOnly === true ? always : never,
      hidden: isFunction(hidden) ? hidden : hidden === true ? always : never,
      colSpan: field.colSpan ?? 1,
      ...(description === undefined ? {} : { description }),
      ...(field.placeholder === undefined ? {} : { placeholder: field.placeholder }),
      ...(field.resource ? { resource: field.resource } : {}),
      ...(field.create === undefined ? {} : { create: field.create }),
      ...(fieldOptions ? { options: fieldOptions } : {}),
      ...(field.render ? { render: field.render } : {}),
      ...(property?.minimum === undefined ? {} : { min: property.minimum }),
      ...(property?.maximum === undefined ? {} : { max: property.maximum }),
      ...(property?.type === undefined ? {} : { valueType: property.type }),
      ...(group
        ? { group: group.group, ...(group.description === undefined ? {} : { groupDescription: group.description }) }
        : {}),
    }
  }

  function fields(stage: FormStage): ResolvedField<T>[] {
    const declared: readonly (FieldDef<T> | FieldGroup<T>)[] =
      options.fields ??
      properties()
        .filter(
          (property) =>
            property.key !== "id" &&
            !auditKeys.has(property.key) &&
            property.type !== JsonType.object &&
            !(property.type === JsonType.array && property.items?.type === JsonType.object),
        )
        .map((property): FieldDef<T> => ({ key: property.key }))
        .concat(
          Object.entries(relations).flatMap(([name, relation]): FieldDef<T>[] =>
            relation.kind === RelationKind.embeds ||
            (relation.kind === RelationKind.hasMany && relation.mode === RowsMode.inline)
              ? [{ key: name }]
              : [],
          ),
        )
    const flat = declared.flatMap((entry) =>
      isGroup(entry) ? entry.fields.map((field) => resolveField(field, entry)) : [resolveField(entry)],
    )
    const only = new Map<string, FormStage | undefined>(
      declared.flatMap((entry) => (isGroup(entry) ? entry.fields : [entry])).map((field) => [field.key, field.only]),
    )
    return flat.filter((field) => {
      const wanted = only.get(field.key)
      if (wanted !== undefined && wanted !== stage) return false
      return !(stage === FormStage.create && propertyAt(properties(), field.key)?.readOnly === true)
    })
  }

  function filters(): ResolvedFilter[] {
    return (options.filters ?? []).map((filter): ResolvedFilter => {
      const reached = relationAt(filter.key)
      if (reached && reached.rest === undefined && reached.relation.kind !== RelationKind.hasMany) {
        const target = reached.relation.target()
        return {
          key: reached.relation.key,
          label: filter.label ?? target.label(1),
          kind: FilterKind.resource,
          resource: reached.relation.target,
          ...(filter.default === undefined ? {} : { default: filter.default }),
        }
      }
      const property = propertyAt(properties(), filter.key)
      const kind =
        filter.as ??
        (filter.resource
          ? FilterKind.resource
          : property?.enum
            ? FilterKind.select
            : property?.type === JsonType.boolean
              ? FilterKind.boolean
              : FilterKind.search)
      const filterOptions = filter.options ?? optionsOfEnum(property, valueLabelsOf(filter.key))
      return {
        key: filter.key,
        label: filter.label ?? property?.title ?? filter.key,
        kind,
        ...(filterOptions ? { options: filterOptions } : {}),
        ...(filter.resource ? { resource: filter.resource } : {}),
        ...(filter.default === undefined ? {} : { default: filter.default }),
      }
    })
  }

  // Workaround: a filter that crossed a boundary (URL, agent, table) is a record the service validates as its `F`.
  const filterOf = (value: unknown) => assumeType<F & { q?: string | undefined }>(isRecord(value) ? value : {})
  const softDelete = options.softDelete ?? options.service.capabilities.restore === true
  const queryKey = ["app-sdk", options.key] as const
  const sources = new WeakMap<Session, PageSourceLike<T, F & { q?: string | undefined }>>()

  async function listWith(query: Query<F>, context: RelationContext, paths: readonly string[] = []) {
    const include = includeOf(relations, paths)
    const page = await options.service.list(include.length > 0 ? { ...query, include } : query, context)
    if (include.length === 0) return page
    return { ...page, items: await resolveRelations(resource, page.items, paths, context) }
  }

  function sourceFor(
    session: Session | undefined,
    reading?: { paths: readonly string[]; context?: Omit<RelationContext, "signal" | "session"> },
  ): PageSourceLike<T, F & { q?: string | undefined }> {
    if (reading && includeOf(relations, reading.paths).length > 0) {
      const plain = sourceFor(session)
      return {
        ...plain,
        key: [...queryKey, "with", includeOf(relations, reading.paths).toSorted().join(",")],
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
      key: queryKey,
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
              const { [searchKey]: _search, ...rest } = isRecord(filter) ? filter : {}
              return options.service.count!(filterOf(rest), context(signal))
            },
          }
        : {}),
    }
    if (session) sources.set(session, source)
    return source
  }

  const resource: Resource<T, Id, F> = {
    key: options.key,
    options,
    service: options.service,
    schema: options.schema,
    icon: options.icon,
    staleTime: options.staleTime ?? 30_000,
    exportLimit: options.exportLimit ?? 10_000,
    shortcuts: options.shortcuts ?? {},
    searchable: options.searchable ?? true,
    softDelete,
    defaultSort: options.defaultSort ?? [],
    queryKey,
    label,
    createLabel: isFunction(options.label) ? undefined : options.label.create,
    title,
    titleField: firstText?.key,
    // Workaround: the title field is one of `T`'s text properties, so a text in it is part of a `T`.
    inputFromText: (text) => (firstText ? assumeType<Partial<T>>({ [firstText.key]: text }) : undefined),
    description: (row) => options.description?.(row),
    idOf,
    idKey,
    parseId,
    source: sourceFor(undefined),
    sourceFor,
    listWith,
    columns,
    fields,
    filters,
    properties,
    filterOf,
    // Workaround: as above, the values passed the resource's schema before they reach here.
    inputOf: (value) => assumeType<Partial<T>>(isRecord(value) ? value : {}),
    check(action, row, session, notAllowed = "") {
      if (action === ResourceAction.restore && !softDelete)
        return { allowed: false, reason: "this resource has no soft delete" }
      return firstRefusal(
        toAllowed(options.can?.(action, row), notAllowed),
        toAllowed(session?.can(action, { resource: options.key, row }), notAllowed),
      )
    },
    routes,
    paths: {
      list: () => `/${routes.base}`,
      create: () => `/${routes.base}/${routes.create}`,
      detail: (id) => `/${routes.base}/${encodeURIComponent(idKey(id))}`,
      edit: (id) => `/${routes.base}/${encodeURIComponent(idKey(id))}/${routes.edit}`,
      tab: (id, relation) => `/${routes.base}/${encodeURIComponent(idKey(id))}/${encodeURIComponent(relation)}`,
    },
    relations,
    match(pathname) {
      const parts = segment(pathname).split("/").filter(Boolean)
      const baseParts = routes.base.split("/").filter(Boolean)
      if (baseParts.some((part, index) => parts[index] !== part)) return undefined
      const [first, second, ...extra] = parts.slice(baseParts.length)
      if (extra.length > 0) return undefined
      if (first === undefined) return { screen: ResourceScreen.list }
      if (first === routes.create && second === undefined) return { screen: ResourceScreen.create }
      if (second === undefined) return { screen: ResourceScreen.detail, id: decodeURIComponent(first) }
      if (second === routes.edit) return { screen: ResourceScreen.edit, id: decodeURIComponent(first) }
      const tab = decodeURIComponent(second)
      if (relations[tab]?.kind === RelationKind.hasMany)
        return { screen: ResourceScreen.detail, id: decodeURIComponent(first), tab }
      return undefined
    },
    actions: () => (isFunction(options.actions) ? options.actions() : (options.actions ?? [])),
    audit: options.audit,
  }
  if (Object.keys(relations).length > 0) defined.add(resource)
  registerResource(resource)
  return resource
}
