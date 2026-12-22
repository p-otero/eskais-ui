"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import {
  amountRecords,
  failedError,
  fieldValueOf,
  isNamedTo,
  listPage,
  RefusalSubject,
  refuseUnknown,
  relatedTitleOf,
  RelationKind,
  resolveRelations,
  storedRecord,
  valueAt,
} from "@eskais/app-sdk/blocks"
import { sessionScope, TargetKind } from "@eskais/app-sdk"
import {
  conflictText,
  DecisionKind,
  FormStage,
  isEditConflict,
  RefusalKind,
  ResourceAction,
  type Decision,
  type Resource,
  type Target,
} from "@eskais/app-sdk"
import { relationContext, resourceDetailKey, resourceRecordKey } from "@eskais/app-sdk/blocks/react"
import { useAgentSession } from "@eskais/app-sdk/react"
import { useResourceLayer, useResourceMutations, type ResourceMutations } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, type ReactNode } from "react"

import {
  askedList,
  assertNamed,
  exportOptions,
  givenFilter,
  isExportFormat,
  refusal,
  type AgentContext as Context,
} from "@/components/ui/resource-agent-asked"
import { checked, currencyContext, seenRows, signal } from "@/components/ui/resource-agent-records"
import { agentExporter, type AgentExporter } from "@/components/ui/resource-agent-export"
import {
  resourceAgent,
  resourceRemove,
  type ResourceAgentHandle,
  type ResourceRemoveHandle,
} from "@/components/ui/resource-primitive"
import type { ExporterOption } from "@/components/ui/resource-export"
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

const lacks = (action: string, why: string) => failedError(action, `it needs ${why}`)

function failure<T, Id, F>(resource: Resource<T, Id, F>, action: string, error: unknown, context: Context) {
  const { errors, locale, labels } = context
  if (error instanceof ActionRefusedError) return error
  if (isEditConflict<T>(error))
    return refusal(
      action,
      conflictText(resource, error, context, labels.refusals.recordChanged),
      labels.refusal,
      RefusalKind.refused,
    )
  return failedError(action, errors.text(errors.classify(error), locale, labels.errors), error)
}

function assertAllowed(action: string, allowed: Decision, { labels }: Context) {
  if (allowed.kind !== DecisionKind.allowed) throw refusal(action, allowed.reason, labels.refusal)
}

const checkContext = ({ session, labels }: Context) => ({ session, notAllowed: labels.notAllowed })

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
    throw failure(resource, ResourceAction.get, error, context)
  }
}

async function withTitles<T, Id, F>(resource: Resource<T, Id, F>, row: T, context: Context) {
  const names = Object.entries(resource.relations).flatMap(([name, relation]) =>
    relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany
      ? [name].filter(() => isNamedTo(resource, relation.key, context.session))
      : [],
  )
  const [seen] = await seenRows(resource, [row], context)
  if (names.length === 0) return seen
  const [resolved] = await resolveRelations(resource, [row], names, {
    signal: signal(),
    session: context.session,
    known: (target, id) => context.client.getQueryData(resourceDetailKey(target, id, sessionScope(context.session))),
    canRead: (target) =>
      target.check(ResourceAction.get, undefined, { session: context.session }).kind === DecisionKind.allowed,
  })
  const columns = resource.recordColumns()
  const related = Object.fromEntries(
    names.flatMap((name): [string, string | string[]][] => {
      const relation = resource.relations[name]
      if (!relation || relation.kind === RelationKind.embeds || relation.kind === RelationKind.hasMany) return []
      const value = valueAt(resolved, name)
      const shown = columns.find((column) => column.relation?.name === name)?.relation
      const titleOf = (record: unknown) => relatedTitleOf(shown ?? relation, record, context)
      if (Array.isArray(value)) return [[name, value.map(titleOf)]]
      return isRecord(value) ? [[name, titleOf(value)]] : []
    }),
  )
  return { ...(isRecord(seen) ? seen : {}), related }
}

function resourceHandle<T, Id, F>(
  resource: Resource<T, Id, F>,
  mutations: ResourceMutations<T, Id, F>,
  exporter: AgentExporter<T, Id, F>,
  context: Context,
): ResourceAgentHandle {
  const { session, labels } = context
  return {
    refusal: labels.refusal,
    gate(action) {
      if (!isOneOf(agentActions, action)) return undefined
      const decision = resource.check(action, undefined, checkContext(context))
      return decision.kind === DecisionKind.allowed ? undefined : decision.reason
    },
    async list(args) {
      const options = isRecord(args) ? args : {}
      const page = typeof options.page === "number" ? options.page : 1
      const size = typeof options.size === "number" ? Math.min(options.size, 100) : 25
      const result = await listPage(
        resource,
        {
          ...askedList(resource, ResourceAction.list, options, context),
          size,
          position: { page },
        },
        { signal: signal(), session },
      )
      return {
        rows: await seenRows(resource, result.items, context),
        total: result.total,
        page,
        ...(isRecord(result.summary) ? { summary: resource.summary({ session })?.shown(result.summary) } : {}),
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
      const isUnseen =
        relation !== undefined && "key" in relation && !isNamedTo(resource, relation.key, context.session)
      if (!relation || isUnseen || relation.kind === RelationKind.embeds) {
        const unknown = refuseUnknown(RefusalSubject.relation, name, context.locale)
        throw refusal("openRelated", unknown.reason, labels.refusal)
      }
      if (!context.router) throw refusal("openRelated", "there is no router")
      if (relation.kind === RelationKind.hasMany) {
        context.router.navigate(resource.paths.tab(id, name))
        return { to: resource.paths.tab(id, name) }
      }
      const target = relation.target()
      assertAllowed("openRelated", target.check(ResourceAction.get, undefined, checkContext(context)), context)
      const related = valueAt(await fetchRow(resource, id, context), relation.key)
      const first: unknown = Array.isArray(related) ? related[0] : related
      if (first === undefined || first === null)
        throw refusal("openRelated", labels.refusals.recordLacks(target.in(context.locale).label(1)), labels.refusal)
      const to = target.paths.detail(target.parseId(stringOf(first)))
      context.router.navigate(to)
      return { to }
    },
    async create(args) {
      const given = isRecord(args) ? args.values : undefined
      assertNamed(
        resource,
        ResourceAction.create,
        RefusalSubject.column,
        Object.keys(isRecord(given) ? given : {}),
        context,
      )
      const [related = {}] = await amountRecords(resource, [{ values: given }], currencyContext(context))
      const input = isRecord(given) ? storedRecord(resource, given, related) : given
      const values = await checked(resource, FormStage.create, input, { ...context, record: related })
      try {
        const [created] = await seenRows(
          resource,
          [await mutations.create(resource.inputOf(values), { session })],
          context,
        )
        return created
      } catch (error) {
        throw failure(resource, ResourceAction.create, error, context)
      }
    },
    async update(args) {
      const [id] = idsOf(resource, args) ?? []
      if (id === undefined) throw lacks(ResourceAction.update, "an id")
      const given = isRecord(args) && isRecord(args.values) ? args.values : {}
      assertNamed(resource, ResourceAction.update, RefusalSubject.column, Object.keys(given), context)
      const current = await fetchRow(resource, id, context)
      assertAllowed(
        ResourceAction.update,
        resource.check(ResourceAction.update, current, checkContext(context)),
        context,
      )
      const [record] = await amountRecords(resource, [{ values: given, record: current }], currencyContext(context))
      const saved = Object.fromEntries(
        resource.formFields(FormStage.edit).map((field) => [field.key, fieldValueOf(field, current)]),
      )
      const values = await checked(
        resource,
        FormStage.edit,
        { ...(isRecord(record) ? record : {}), ...saved, ...storedRecord(resource, given, record) },
        { ...context, record, saved },
      )
      try {
        const updated = await mutations.update(id, resource.inputOf(values), {
          session,
          version: resource.versionOf(current),
          base: current,
        })
        const [seen] = await seenRows(resource, [updated], context)
        return seen
      } catch (error) {
        throw failure(resource, ResourceAction.update, error, context)
      }
    },
    async restore(args) {
      const ids = idsOf(resource, args)
      if (!ids) throw lacks(ResourceAction.restore, "an id or ids")
      try {
        await mutations.restore({ kind: TargetKind.ids, ids }, { session })
      } catch (error) {
        throw failure(resource, ResourceAction.restore, error, context)
      }
      return { restored: ids.length }
    },
    export(args) {
      const options = exportOptions(args, context)
      const query = askedList(resource, ResourceAction.export, options, context)
      const columns = isStringArray(options.columns) ? options.columns : []
      assertNamed(resource, ResourceAction.export, RefusalSubject.column, columns, context)
      return exporter().then(({ chosen, run }) => {
        if (!chosen) throw refusal(ResourceAction.export, labels.refusals.noExport, labels.refusal)
        return run(
          chosen,
          query,
          {
            ...(isExportFormat(options.format) ? { format: options.format } : {}),
            ...(isStringArray(options.columns) ? { columns: options.columns } : {}),
            context: relationContext(context.client, context.session),
            session: context.session,
            locale: context.locale,
            notAllowed: context.labels.notAllowed,
          },
          context.localeCode,
        )
      })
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
        assertNamed(resource, ResourceAction.remove, RefusalSubject.filter, Object.keys(args.query), context)
        target = { kind: TargetKind.query, filter: givenFilter(resource, args.query), except: [] }
      } else throw lacks(ResourceAction.remove, "an id, ids or a query")
      try {
        await mutations.remove(target, { session: context.session })
      } catch (error) {
        throw failure(resource, ResourceAction.remove, error, context)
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
  const exporter = useMemo(() => agentExporter(resource, exporterProp, session), [resource, exporterProp, session])
  const handle = useMemo(
    () => resourceHandle(resource, mutations, exporter, context),
    [resource, mutations, exporter, context],
  )
  const remove = useMemo(() => removeHandle(resource, mutations, context), [resource, mutations, context])
  const canRemove =
    resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed }).kind ===
    DecisionKind.allowed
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
