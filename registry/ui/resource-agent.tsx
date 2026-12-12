"use client"

import {
  ExportFormat,
  ExportOutcomeKind,
  FormStage,
  permitted,
  RelationKind,
  ResourceAction,
  SortDirection,
  isEditConflictError,
  TargetKind,
  failedError,
  formSchemaOf,
  issueText,
  refusedError,
  toServiceError,
  unavailableError,
  resolveRelations,
  sessionScope,
  validate,
  valueAt,
  type DataLabels,
  type Export,
  type Locale,
  type Resource,
  type Target,
} from "@eskais/app-sdk"
import {
  invalidateResource,
  resourceDetailKey,
  resourceRecordKey,
  useDataLayer,
  useResourceLayer,
  writeRow,
} from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, type ReactNode } from "react"

import {
  resourceAgent,
  resourceRemove,
  type ResourceAgentHandle,
  type ResourceRemoveHandle,
} from "@/components/ui/resource-primitive"
import { exporterOf, isExportFormat, tableCells, type ExporterOption } from "@/components/ui/resource-export"
import { reasonOf, relationContext } from "@/components/ui/resource-kit"
import { isOneOf, isRecord, isStringArray, stringOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: AgentRoot } = createParts(resourceAgent, { root: "div" })
const { Root: RemoveRoot } = createParts(resourceRemove, { root: "span" })

const agentActions = [
  ResourceAction.list,
  ResourceAction.get,
  ResourceAction.create,
  ResourceAction.update,
  ResourceAction.restore,
  ResourceAction.export,
] as const

type Context = {
  client: QueryClient
  router: ReturnType<typeof useDataLayer>["router"]
  session: ReturnType<typeof useDataLayer>["session"]
  notAllowed: string
  refusal: DataLabels["refusal"]
  i18n: Locale
  localeCode: string
}

const signal = () => new AbortController().signal

function idsOf<Id>(resource: { parseId(raw: string): Id }, args: unknown): Id[] | undefined {
  if (!isRecord(args)) return undefined
  if (args.id !== undefined) return [resource.parseId(stringOf(args.id))]
  if (Array.isArray(args.ids)) return args.ids.map((id: unknown) => resource.parseId(String(id)))
  return undefined
}

async function fetchRow<T, Id, F>(resource: Resource<T, Id, F>, id: Id, context: Context): Promise<T> {
  try {
    return await context.client.query({
      queryKey: resourceDetailKey(resource, resource.idKey(id), sessionScope(context.session)),
      queryFn: ({ signal: aborted }) => resource.service.get(id, { signal: aborted, session: context.session }),
      staleTime: resource.staleTime,
    })
  } catch (error) {
    throw failedError("get", toServiceError(error).message, error)
  }
}

/** Validates an agent's values with the resource's form schema, failing the step with every field's message. */
async function checked<T, Id, F>(resource: Resource<T, Id, F>, stage: FormStage, values: unknown) {
  const keys = resource.fields(stage).map((field) => field.key)
  const schema = formSchemaOf(resource, stage, keys)
  if (!schema) return values
  const result = await validate(schema, values)
  if (result.issues !== undefined)
    throw new Error(`${stage === FormStage.create ? "create" : "update"} isn't valid: ${issueText(result.issues)}.`)
  return result.value
}

async function withTitles<T, Id, F>(resource: Resource<T, Id, F>, row: T, context: Context) {
  const names = Object.entries(resource.relations).flatMap(([name, relation]) =>
    relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany ? [name] : [],
  )
  if (names.length === 0) return row
  const [resolved] = await resolveRelations(resource, [row], names, {
    signal: signal(),
    session: context.session,
    known: (target, id) => context.client.getQueryData(resourceDetailKey(target, id, sessionScope(context.session))),
    canRead: (target) => target.check(ResourceAction.get, undefined, { session: context.session }) === true,
  })
  const related = Object.fromEntries(
    names.flatMap((name): [string, string | string[]][] => {
      const relation = resource.relations[name]
      if (!relation || relation.kind === RelationKind.embeds || relation.kind === RelationKind.hasMany) return []
      const value = valueAt(resolved, name)
      const target = relation.target()
      if (Array.isArray(value)) return [[name, value.map((entry: unknown) => target.title(entry))]]
      return isRecord(value) ? [[name, target.title(value)]] : []
    }),
  )
  return { ...(isRecord(row) ? row : {}), related }
}

const textFormats = [ExportFormat.csv, ExportFormat.json]
const sortDirections = [SortDirection.asc, SortDirection.desc] as const

function exportOptions(args: unknown, context: Context) {
  const options = isRecord(args) ? args : {}
  if (options.format !== undefined && !isExportFormat(options.format))
    throw unavailableError("export", `no format named "${stringOf(options.format)}"`, context.refusal)
  return options
}

async function exportFile<T, Id, F>(exporter: Export<T, Id, F>, options: Record<string, unknown>, context: Context) {
  const { resource } = exporter
  const outcome = await exporter.run(
    {
      filter: resource.filterOf(options.filter),
      search: typeof options.search === "string" ? options.search : undefined,
      sort: Array.isArray(options.sort) ? options.sort.filter(isSort) : resource.defaultSort,
    },
    {
      ...(isExportFormat(options.format) ? { format: options.format } : {}),
      ...(isStringArray(options.columns) ? { columns: options.columns } : {}),
      cell: tableCells(resource.columns(), context.localeCode),
      context: relationContext(context.client, context.session),
      session: context.session,
      locale: context.i18n,
      notAllowed: context.notAllowed,
    },
  )
  if (outcome.kind === ExportOutcomeKind.job) return { job: outcome.id, status: outcome.run?.status }
  if (outcome.kind === ExportOutcomeKind.link)
    return {
      url: new URL(outcome.url, document.baseURI).href,
      filename: outcome.filename,
      mediaType: outcome.mediaType,
    }
  const text = textFormats.some((format) => outcome.filename.endsWith(`.${format}`))
  return {
    url: URL.createObjectURL(outcome.file),
    filename: outcome.filename,
    mediaType: outcome.mediaType,
    rows: outcome.rows,
    ...(text ? { content: await outcome.file.text() } : {}),
  }
}

function isSort(value: unknown): value is { field: string; direction: SortDirection } {
  return isRecord(value) && typeof value.field === "string" && isOneOf(sortDirections, value.direction)
}

function resourceHandle<T, Id, F>(
  resource: Resource<T, Id, F>,
  exporter: Export<T, Id, F> | undefined,
  context: Context,
): ResourceAgentHandle {
  const call = () => ({ signal: signal(), session: context.session })
  return {
    refusal: context.refusal,
    gate(action) {
      return isOneOf(agentActions, action)
        ? reasonOf(resource.check(action, undefined, { session: context.session, notAllowed: context.notAllowed }))
        : undefined
    },
    async list(args) {
      const options = isRecord(args) ? args : {}
      const page = typeof options.page === "number" ? options.page : 1
      const size = typeof options.size === "number" ? Math.min(options.size, 100) : 25
      const result = await resource.service.list(
        {
          filter: resource.filterOf(options.filter),
          search: typeof options.search === "string" ? options.search : undefined,
          sort: Array.isArray(options.sort) ? options.sort : resource.defaultSort,
          size,
          position: { page },
        },
        call(),
      )
      return { rows: result.items, total: result.total, page }
    },
    async get(args) {
      const [id] = idsOf(resource, args) ?? []
      if (id === undefined) throw failedError("get", "it needs an id")
      return withTitles(resource, await fetchRow(resource, id, context), context)
    },
    async openRelated(args) {
      const [id] = idsOf(resource, args) ?? []
      const name = isRecord(args) && typeof args.relation === "string" ? args.relation : undefined
      if (id === undefined || name === undefined) throw failedError("openRelated", "it needs an id and a relation")
      const relation = resource.relations[name]
      if (!relation || relation.kind === RelationKind.embeds)
        throw unavailableError("openRelated", `no relation named "${name}"`)
      if (!context.router) throw unavailableError("openRelated", "there is no router")
      if (relation.kind === RelationKind.hasMany) {
        context.router.navigate(resource.paths.tab(id, name))
        return { to: resource.paths.tab(id, name) }
      }
      const target = relation.target()
      const allowed = target.check(ResourceAction.get, undefined, {
        session: context.session,
        notAllowed: context.notAllowed,
      })
      if (allowed !== true) throw unavailableError("openRelated", allowed.reason, context.refusal)
      const related = valueAt(await fetchRow(resource, id, context), relation.key)
      const first: unknown = Array.isArray(related) ? related[0] : related
      if (first === undefined || first === null) throw unavailableError("openRelated", `the record has no ${name}`)
      const to = target.paths.detail(target.parseId(stringOf(first)))
      context.router.navigate(to)
      return { to }
    },
    async create(args) {
      const values = await checked(resource, FormStage.create, isRecord(args) ? args.values : undefined)
      const row = await resource.service.create(resource.inputOf(values), call())
      void invalidateResource(context.client, resource)
      return row
    },
    async update(args) {
      const [id] = idsOf(resource, args) ?? []
      if (id === undefined) throw failedError("update", "it needs an id")
      const current = await fetchRow(resource, id, context)
      const allowed = resource.check(ResourceAction.update, current, {
        session: context.session,
        notAllowed: context.notAllowed,
      })
      if (allowed !== true) throw unavailableError("update", allowed.reason, context.refusal)
      const values = await checked(resource, FormStage.edit, {
        ...(isRecord(current) ? current : {}),
        ...(isRecord(args) && isRecord(args.values) ? args.values : {}),
      })
      const version = resource.versionOf(current)
      try {
        const row = await resource.service.update(id, resource.inputOf(values), { ...call(), version })
        writeRow(context.client, resource, row, { scope: sessionScope(context.session) })
        void invalidateResource(context.client, resource)
        return row
      } catch (error) {
        const failure = toServiceError(error)
        if (isEditConflictError(failure, version !== undefined))
          throw refusedError("update", "the record changed since it was read")
        throw failedError("update", failure.message, error)
      }
    },
    async restore(args) {
      const ids = idsOf(resource, args)
      if (!ids || !resource.service.restore) throw failedError("restore", "it needs an id or ids")
      await resource.service.restore({ kind: TargetKind.ids, ids }, call())
      void invalidateResource(context.client, resource)
      return { restored: ids.length }
    },
    export(args) {
      if (!exporter) throw unavailableError("export", "this list offers no export", context.refusal)
      return exportFile(exporter, exportOptions(args, context), context)
    },
  }
}

function removeHandle<T, Id, F>(resource: Resource<T, Id, F>, context: Context): ResourceRemoveHandle {
  return {
    refusal: context.refusal,
    gate: () => undefined,
    async remove(args) {
      const ids = idsOf(resource, args)
      let target: Target<Id, F>
      if (ids) {
        const rows = await Promise.all(ids.map((id) => fetchRow(resource, id, context)))
        for (const row of rows) {
          const allowed = resource.check(ResourceAction.remove, row, {
            session: context.session,
            notAllowed: context.notAllowed,
          })
          if (allowed !== true) throw unavailableError("remove", allowed.reason, context.refusal)
        }
        target = { kind: TargetKind.ids, ids }
      } else if (isRecord(args) && isRecord(args.query)) {
        const allowed = resource.check(ResourceAction.remove, undefined, {
          session: context.session,
          notAllowed: context.notAllowed,
        })
        if (allowed !== true) throw unavailableError("remove", allowed.reason, context.refusal)
        target = { kind: TargetKind.query, filter: resource.filterOf(args.query), except: [] }
      } else throw failedError("remove", "it needs an id, ids or a query")
      await resource.service.remove(target, { signal: signal(), session: context.session })
      for (const id of ids ?? [])
        context.client.removeQueries({ queryKey: resourceRecordKey(resource, resource.idKey(id)) })
      void invalidateResource(context.client, resource)
      return { removed: ids?.length }
    },
  }
}

type ResourceAgentProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /**
   * What `export` writes: a `defineExport` of the resource or the formats a table offers; CSV of the shown columns by
   * default, also beside a table without an Export button.
   */
  exporter?: ExporterOption<T, Id, F>
  className?: string
  children?: ReactNode
}

/**
 * The resource for agents: a group named "Customer records" whose actions list, read, create, update, restore and
 * export through the service, each checked against `can` first; and "Remove customers", whose `remove` needs a
 * person's approval (`data-agent-confirm`).
 */
function ResourceAgent<T, Id, F>({
  resource: resourceProp,
  exporter: exporterProp,
  className,
  children,
}: ResourceAgentProps<T, Id, F>) {
  const { session, labels, localeCode: locale, router, resource } = useResourceLayer(resourceProp)
  const { i18n } = useDataLayer()
  const client = useQueryClient()
  const other = resource.label(2)
  const context = useMemo<Context>(
    () => ({
      client,
      router,
      session,
      notAllowed: labels.notAllowed,
      refusal: labels.refusal,
      i18n,
      localeCode: locale,
    }),
    [client, router, session, labels, locale, i18n],
  )
  const exporter = useMemo(
    () =>
      exporterOf(
        resource,
        exporterProp === undefined || exporterProp === false ? true : exporterProp,
        permitted(resource.columns(), session, resource).filter((column) => !column.hidden),
      ),
    [resource, exporterProp, session],
  )
  const handle = useMemo(() => resourceHandle(resource, exporter, context), [resource, exporter, context])
  const remove = useMemo(() => removeHandle(resource, context), [resource, context])
  const canRemove =
    reasonOf(resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed })) === undefined
  return (
    <AgentRoot
      handle={handle}
      resourceKey={resource.key}
      aria-label={labels.records(other)}
      data-slot="resource-agent"
      className={cn("flex min-w-0 flex-col gap-group", className)}
    >
      {children}
      {canRemove ? (
        <RemoveRoot
          handle={remove}
          aria-label={labels.removeRecords(other)}
          data-agent-confirm={labels.removeAgentConfirm(other.toLocaleLowerCase())}
          data-slot="resource-remove"
          className="sr-only"
        />
      ) : null}
    </AgentRoot>
  )
}

export { checked as checkedValues, ResourceAgent }
export type { ResourceAgentProps }
