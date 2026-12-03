"use client"

import {
  FileFormat,
  FormStage,
  ResourceAction,
  ServiceErrorKind,
  TargetKind,
  exportCsv,
  failedError,
  formSchemaOf,
  issueText,
  refusedError,
  toServiceError,
  unavailableError,
  validate,
  type Resource,
  type Target,
} from "@eskais/app-sdk"
import { invalidateResource, resourceDetailKey, useDataLayer, writeRow } from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, type ReactNode } from "react"

import {
  resourceAgent,
  resourceRemove,
  type ResourceAgentHandle,
  type ResourceRemoveHandle,
} from "@/components/ui/resource-primitive"
import { reasonOf } from "@/components/ui/resource-kit"
import { assumeType, isOneOf, isRecord } from "@/lib/narrow"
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
  session: ReturnType<typeof useDataLayer>["session"]
  notAllowed: string
  tooLarge: (count: number, limit: number) => string
}

const signal = () => new AbortController().signal

function idsOf<Id>(resource: { parseId(raw: string): Id }, args: unknown): Id[] | undefined {
  if (!isRecord(args)) return undefined
  if (args.id !== undefined) return [resource.parseId(String(args.id))]
  if (Array.isArray(args.ids)) return args.ids.map((id: unknown) => resource.parseId(String(id)))
  return undefined
}

async function fetchRow<T, Id, F>(resource: Resource<T, Id, F>, id: Id, context: Context): Promise<T> {
  try {
    return await context.client.fetchQuery({
      queryKey: resourceDetailKey(resource, resource.idKey(id)),
      queryFn: ({ signal: aborted }) => resource.service.get(id, { signal: aborted, session: context.session }),
      staleTime: resource.staleTime,
    })
  } catch (error) {
    throw failedError("get", toServiceError(error).message, error)
  }
}

async function checked<T, Id, F>(resource: Resource<T, Id, F>, stage: FormStage, values: unknown) {
  const keys = resource.fields(stage).map((field) => field.key)
  const schema = formSchemaOf(resource, stage, keys)
  if (!schema) return values
  const result = await validate(schema, values)
  if (result.issues !== undefined)
    throw new Error(`${stage === FormStage.create ? "create" : "update"} isn't valid: ${issueText(result.issues)}.`)
  return result.value
}

function resourceHandle<T, Id, F>(resource: Resource<T, Id, F>, context: Context): ResourceAgentHandle {
  const call = () => ({ signal: signal(), session: context.session })
  return {
    gate(action) {
      return isOneOf(agentActions, action)
        ? reasonOf(resource.check(action, undefined, context.session, context.notAllowed))
        : undefined
    },
    async list(args) {
      const options = isRecord(args) ? args : {}
      const page = typeof options.page === "number" ? options.page : 1
      const size = typeof options.size === "number" ? Math.min(options.size, 100) : 25
      const result = await resource.service.list(
        {
          // Workaround: an agent's filter is checked by the service against its own fields.
          filter: assumeType<F>(isRecord(options.filter) ? options.filter : {}),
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
      return fetchRow(resource, id, context)
    },
    async create(args) {
      const values = await checked(resource, FormStage.create, isRecord(args) ? args.values : undefined)
      // Workaround: the values passed the resource's create schema.
      const row = await resource.service.create(assumeType<Partial<T>>(values), call())
      void invalidateResource(context.client, resource)
      return row
    },
    async update(args) {
      const [id] = idsOf(resource, args) ?? []
      if (id === undefined) throw failedError("update", "it needs an id")
      const current = await fetchRow(resource, id, context)
      const allowed = resource.check(ResourceAction.update, current, context.session, context.notAllowed)
      if (allowed !== true) throw unavailableError("update", allowed.reason)
      const values = await checked(resource, FormStage.edit, {
        ...(isRecord(current) ? current : {}),
        ...(isRecord(args) && isRecord(args.values) ? args.values : {}),
      })
      const version = resource.service.versionOf?.(current)
      try {
        // Workaround: the values passed the resource's update schema.
        const row = await resource.service.update(id, assumeType<Partial<T>>(values), { ...call(), version })
        writeRow(context.client, resource, row)
        void invalidateResource(context.client, resource)
        return row
      } catch (error) {
        const failure = toServiceError(error)
        if (failure.kind === ServiceErrorKind.conflict)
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
    async export(args) {
      const options = isRecord(args) ? args : {}
      if (options.format !== undefined && options.format !== FileFormat.csv)
        throw unavailableError("export", "only CSV exports in the browser")
      const csv = await exportCsv(
        resource,
        // Workaround: an agent's filter is checked by the service against its own fields.
        { filter: assumeType<F>(isRecord(options.filter) ? options.filter : {}), sort: resource.defaultSort },
        {
          columns: resource
            .columns()
            .filter((column) => !column.hidden)
            .map((column) => ({ key: column.key, label: column.label })),
          context: call(),
        },
        context.tooLarge,
      )
      if (typeof csv !== "string") throw unavailableError("export", csv.reason)
      return csv
    },
  }
}

function removeHandle<T, Id, F>(resource: Resource<T, Id, F>, context: Context): ResourceRemoveHandle {
  return {
    gate: () => undefined,
    async remove(args) {
      const ids = idsOf(resource, args)
      let target: Target<Id, F>
      if (ids) {
        const rows = await Promise.all(ids.map((id) => fetchRow(resource, id, context)))
        for (const row of rows) {
          const allowed = resource.check(ResourceAction.remove, row, context.session, context.notAllowed)
          if (allowed !== true) throw unavailableError("remove", allowed.reason)
        }
        target = { kind: TargetKind.ids, ids }
      } else if (isRecord(args) && isRecord(args.query)) {
        const allowed = resource.check(ResourceAction.remove, undefined, context.session, context.notAllowed)
        if (allowed !== true) throw unavailableError("remove", allowed.reason)
        // Workaround: an agent's filter is checked by the service against its own fields.
        target = { kind: TargetKind.query, filter: assumeType<F>(args.query), except: [] }
      } else throw failedError("remove", "it needs an id, ids or a query")
      await resource.service.remove(target, { signal: signal(), session: context.session })
      for (const id of ids ?? [])
        context.client.removeQueries({ queryKey: resourceDetailKey(resource, resource.idKey(id)) })
      void invalidateResource(context.client, resource)
      return { removed: ids?.length }
    },
  }
}

type ResourceAgentProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  className?: string
  children?: ReactNode
}

/**
 * The resource for agents: a group named "Customer records" whose actions list, read, create, update, restore and
 * export through the service, each checked against `can` first; and "Remove customers", whose `remove` needs a
 * person's approval (`data-agent-confirm`).
 */
function ResourceAgent<T, Id, F>({ resource, className, children }: ResourceAgentProps<T, Id, F>) {
  const { session, labels, locale } = useDataLayer()
  const client = useQueryClient()
  const other = resource.label(2)
  const context = useMemo<Context>(
    () => ({
      client,
      session,
      notAllowed: labels.notAllowed,
      tooLarge: (count, limit) => labels.exportTooLarge(count, limit, locale),
    }),
    [client, session, labels, locale],
  )
  const handle = useMemo(() => resourceHandle(resource, context), [resource, context])
  const remove = useMemo(() => removeHandle(resource, context), [resource, context])
  const canRemove = reasonOf(resource.check(ResourceAction.remove, undefined, session, labels.notAllowed)) === undefined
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

export { ResourceAgent }
export type { ResourceAgentProps }
