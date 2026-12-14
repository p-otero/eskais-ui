"use client"

import {
  AppActionRefusedError,
  ExportFormat,
  ExportOutcomeKind,
  failedError,
  formSchemaOf,
  FormStage,
  isEditConflict,
  issueText,
  listPage,
  permitted,
  refusalReason,
  RefusalSubject,
  refusedError,
  refuseUnknown,
  RelationKind,
  resolveRelations,
  ResourceAction,
  sessionScope,
  shownRecord,
  SortDirection,
  storedFilter,
  storedRecord,
  TargetKind,
  unavailableError,
  validate,
  valueAt,
  type Allowed,
  type DataLabels,
  type Export,
  type Locale,
  type Resource,
  type Target,
} from "@eskais/app-sdk"
import {
  relationContext,
  resourceDetailKey,
  resourceRecordKey,
  useAgentSession,
  useResourceLayer,
  useResourceMutations,
  type ResourceMutations,
  type useDataLayer,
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
  /** The agent's, acting for the person: its grant limits it and the audit log names it. */
  session: ReturnType<typeof useAgentSession>
  errors: ReturnType<typeof useDataLayer>["errors"]
  labels: DataLabels
  locale: Locale
  localeCode: string
}

const lacks = (action: string, why: string) => failedError(action, `it needs ${why}`)

function failure(action: string, error: unknown, { errors, locale, labels }: Context) {
  if (error instanceof AppActionRefusedError) return error
  if (isEditConflict(error)) return refusedError(action, labels.refusals.recordChanged, labels.refusal)
  return failedError(action, errors.text(errors.classify(error), locale, labels.errors), error)
}

function assertAllowed(action: string, allowed: Allowed, { labels }: Context) {
  if (allowed !== true) throw unavailableError(action, allowed.reason, labels.refusal)
}

const checkContext = ({ session, labels }: Context) => ({ session, notAllowed: labels.notAllowed })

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
    throw failure(ResourceAction.get, error, context)
  }
}

/** Validates values with the resource's form schema, failing the step with every field's message. */
async function checked<T, Id, F>(resource: Resource<T, Id, F>, stage: FormStage, values: unknown, record?: unknown) {
  const keys = resource.fields(stage).map((field) => field.key)
  const schema = formSchemaOf(resource, stage, keys, { record })
  if (!schema) return values
  const result = await validate(schema, values)
  if (result.issues !== undefined)
    throw new Error(`${stage === FormStage.create ? "create" : "update"} isn't valid: ${issueText(result.issues)}.`)
  return result.value
}

const shownTo = <T, Id, F>(resource: Resource<T, Id, F>, row: unknown): unknown =>
  isRecord(row) ? shownRecord(resource, row) : row

const givenFilter = <T, Id, F>(resource: Resource<T, Id, F>, filter: unknown) =>
  resource.filterOf(isRecord(filter) ? storedFilter(resource, filter) : filter)

async function withTitles<T, Id, F>(resource: Resource<T, Id, F>, row: T, context: Context) {
  const names = Object.entries(resource.relations).flatMap(([name, relation]) =>
    relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany ? [name] : [],
  )
  if (names.length === 0) return shownTo(resource, row)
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
  return { ...(isRecord(row) ? shownRecord(resource, row) : {}), related }
}

const textFormats = [ExportFormat.csv, ExportFormat.json]

function exportOptions(args: unknown, context: Context) {
  const options = isRecord(args) ? args : {}
  if (options.format !== undefined && !isExportFormat(options.format))
    throw unavailableError(
      ResourceAction.export,
      refuseUnknown(RefusalSubject.format, stringOf(options.format), context.locale).reason,
      context.labels.refusal,
    )
  return options
}

async function exportFile<T, Id, F>(exporter: Export<T, Id, F>, options: Record<string, unknown>, context: Context) {
  const { resource } = exporter
  const outcome = await exporter.run(
    {
      filter: givenFilter(resource, options.filter),
      search: typeof options.search === "string" ? options.search : undefined,
      sort: Array.isArray(options.sort) ? options.sort.filter(isSort) : resource.defaultSort,
    },
    {
      ...(isExportFormat(options.format) ? { format: options.format } : {}),
      ...(isStringArray(options.columns) ? { columns: options.columns } : {}),
      cell: tableCells(resource.columns(), context.localeCode),
      context: relationContext(context.client, context.session),
      session: context.session,
      locale: context.locale,
      notAllowed: context.labels.notAllowed,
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
  return isRecord(value) && typeof value.field === "string" && isOneOf(Object.values(SortDirection), value.direction)
}

function resourceHandle<T, Id, F>(
  resource: Resource<T, Id, F>,
  mutations: ResourceMutations<T, Id, F>,
  exporter: Export<T, Id, F> | undefined,
  context: Context,
): ResourceAgentHandle {
  const { session, labels } = context
  return {
    refusal: labels.refusal,
    gate(action) {
      return isOneOf(agentActions, action)
        ? refusalReason(resource.check(action, undefined, checkContext(context)))
        : undefined
    },
    async list(args) {
      const options = isRecord(args) ? args : {}
      const page = typeof options.page === "number" ? options.page : 1
      const size = typeof options.size === "number" ? Math.min(options.size, 100) : 25
      const result = await listPage(
        resource,
        {
          filter: givenFilter(resource, options.filter),
          search: typeof options.search === "string" ? options.search : undefined,
          sort: Array.isArray(options.sort) ? options.sort : resource.defaultSort,
          size,
          position: { page },
        },
        { signal: signal(), session },
      )
      return {
        rows: result.items.map((row) => shownTo(resource, row)),
        total: result.total,
        page,
        ...(isRecord(result.summary) ? { summary: resource.summary()?.shown(result.summary) } : {}),
      }
    },
    async get(args) {
      const [id] = idsOf(resource, args) ?? []
      if (id === undefined) throw lacks(ResourceAction.get, "an id")
      return withTitles(resource, await fetchRow(resource, id, context), context)
    },
    async openRelated(args) {
      const [id] = idsOf(resource, args) ?? []
      const name = isRecord(args) && typeof args.relation === "string" ? args.relation : undefined
      if (id === undefined || name === undefined) throw lacks("openRelated", "an id and a relation")
      const relation = resource.relations[name]
      if (!relation || relation.kind === RelationKind.embeds)
        throw unavailableError(
          "openRelated",
          refuseUnknown(RefusalSubject.relation, name, context.locale).reason,
          labels.refusal,
        )
      if (!context.router) throw unavailableError("openRelated", "there is no router")
      if (relation.kind === RelationKind.hasMany) {
        context.router.navigate(resource.paths.tab(id, name))
        return { to: resource.paths.tab(id, name) }
      }
      const target = relation.target()
      assertAllowed("openRelated", target.check(ResourceAction.get, undefined, checkContext(context)), context)
      const related = valueAt(await fetchRow(resource, id, context), relation.key)
      const first: unknown = Array.isArray(related) ? related[0] : related
      if (first === undefined || first === null)
        throw unavailableError(
          "openRelated",
          labels.refusals.recordLacks(target.in(context.locale).label(1)),
          labels.refusal,
        )
      const to = target.paths.detail(target.parseId(stringOf(first)))
      context.router.navigate(to)
      return { to }
    },
    async create(args) {
      const given = isRecord(args) ? args.values : undefined
      const values = await checked(resource, FormStage.create, isRecord(given) ? storedRecord(resource, given) : given)
      try {
        return shownTo(resource, await mutations.create(resource.inputOf(values), { session }))
      } catch (error) {
        throw failure(ResourceAction.create, error, context)
      }
    },
    async update(args) {
      const [id] = idsOf(resource, args) ?? []
      if (id === undefined) throw lacks(ResourceAction.update, "an id")
      const current = await fetchRow(resource, id, context)
      assertAllowed(
        ResourceAction.update,
        resource.check(ResourceAction.update, current, checkContext(context)),
        context,
      )
      const values = await checked(resource, FormStage.edit, {
        ...(isRecord(current) ? current : {}),
        ...(isRecord(args) && isRecord(args.values) ? storedRecord(resource, args.values, current) : {}),
      })
      try {
        const saved = await mutations.update(id, resource.inputOf(values), {
          session,
          version: resource.versionOf(current),
          base: current,
        })
        return shownTo(resource, saved)
      } catch (error) {
        throw failure(ResourceAction.update, error, context)
      }
    },
    async restore(args) {
      const ids = idsOf(resource, args)
      if (!ids) throw lacks(ResourceAction.restore, "an id or ids")
      try {
        await mutations.restore({ kind: TargetKind.ids, ids }, { session })
      } catch (error) {
        throw failure(ResourceAction.restore, error, context)
      }
      return { restored: ids.length }
    },
    export(args) {
      if (!exporter) throw unavailableError(ResourceAction.export, labels.refusals.noExport, labels.refusal)
      return exportFile(exporter, exportOptions(args, context), context)
    },
  }
}

function removeHandle<T, Id, F>(
  resource: Resource<T, Id, F>,
  mutations: ResourceMutations<T, Id, F>,
  context: Context,
): ResourceRemoveHandle {
  const assertRemovable = (row?: T) => {
    assertAllowed(ResourceAction.remove, resource.check(ResourceAction.remove, row, checkContext(context)), context)
  }
  return {
    refusal: context.labels.refusal,
    gate: () => undefined,
    async remove(args) {
      const ids = idsOf(resource, args)
      let target: Target<Id, F>
      if (ids) {
        const rows = await Promise.all(ids.map((id) => fetchRow(resource, id, context)))
        rows.forEach(assertRemovable)
        target = { kind: TargetKind.ids, ids }
      } else if (isRecord(args) && isRecord(args.query)) {
        assertRemovable()
        target = { kind: TargetKind.query, filter: givenFilter(resource, args.query), except: [] }
      } else throw lacks(ResourceAction.remove, "an id, ids or a query")
      try {
        await mutations.remove(target, { session: context.session })
      } catch (error) {
        throw failure(ResourceAction.remove, error, context)
      }
      for (const id of ids ?? [])
        context.client.removeQueries({ queryKey: resourceRecordKey(resource, resource.idKey(id)) })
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
 * export through the service as the `DataLayer`'s agent for the person (its grant applies and the audit log names
 * it), each checked against `can` first, with amounts in minor units given and read as people see them; and "Remove customers", whose `remove` needs a person's approval
 * (`data-agent-confirm`).
 */
function ResourceAgent<T, Id, F>({
  resource: resourceProp,
  exporter: exporterProp,
  className,
  children,
}: ResourceAgentProps<T, Id, F>) {
  const { labels, localeCode, router, errors, locale, resource } = useResourceLayer(resourceProp)
  const session = useAgentSession()
  const mutations = useResourceMutations(resource)
  const client = useQueryClient()
  const other = resource.label(2)
  const context = useMemo<Context>(
    () => ({ client, router, session, errors, labels, locale, localeCode }),
    [client, router, session, errors, labels, localeCode, locale],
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
  const handle = useMemo(
    () => resourceHandle(resource, mutations, exporter, context),
    [resource, mutations, exporter, context],
  )
  const remove = useMemo(() => removeHandle(resource, mutations, context), [resource, mutations, context])
  const canRemove =
    refusalReason(resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed })) ===
    undefined
  return (
    <AgentRoot
      handle={handle}
      resourceKey={resource.key}
      aria-label={labels.records(other)}
      className={cn("flex min-w-0 flex-col gap-group", className)}
    >
      {canRemove ? (
        <RemoveRoot
          handle={remove}
          aria-label={labels.removeRecords(other)}
          data-agent-confirm={labels.removeAgentConfirm(other.toLocaleLowerCase())}
          className="sr-only"
        />
      ) : null}
      {children}
    </AgentRoot>
  )
}

export { checked as checkedValues, ResourceAgent }
export type { ResourceAgentProps }
