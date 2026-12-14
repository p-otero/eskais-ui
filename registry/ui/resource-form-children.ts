"use client"

import {
  childChanges,
  FieldKind,
  FormStage,
  formSchemaOf,
  issuePath,
  RelationKind,
  ResourceAction,
  resourceWriter,
  TargetKind,
  validate,
  type AnyResource,
  type ResolvedField,
  type ResourceService,
} from "@eskais/app-sdk"
import { invalidateResource, useDataLayer, type DataLayerValue } from "@eskais/app-sdk/react"
import { useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { FormServerError } from "@/components/ui/form"
import { issueFromSchema, resolveFormMessage, type FormMessages } from "@/components/ui/form-messages"
import { isRecord } from "@/lib/narrow"

type Row = Record<string, unknown>

type InlineChildren = { field: Pick<ResolvedField<unknown>, "key" | "fields">; target: AnyResource; foreignKey: string }

function inlineOf<T>(fields: readonly ResolvedField<T>[]): InlineChildren[] {
  return fields.flatMap((field) =>
    field.kind === FieldKind.rows && field.relation?.kind === RelationKind.hasMany
      ? [{ field, target: field.relation.target(), foreignKey: field.relation.key }]
      : [],
  )
}

const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRecord) : [])

/**
 * The records of the form's inline `hasMany` fields (an order's lines): read for a record being edited, checked
 * with their resource's schema before the parent saves, and created, changed or removed after it.
 */
function useResourceChildren<T>(fields: readonly ResolvedField<T>[], parentId: unknown) {
  const layer = useDataLayer()
  const { session, labels } = layer
  const client = useQueryClient()
  const inline = inlineOf(fields)
  const results = useQueries({
    queries: inline.map(({ target, foreignKey }) => ({
      queryKey: [...target.queryKey, "children", foreignKey, parentId],
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Row[]> => {
        const service: ResourceService<unknown, unknown, unknown> = target.service
        const page = await service.list(
          { filter: { [foreignKey]: parentId }, sort: [], size: 1000, position: { page: 1 } },
          { signal, session },
        )
        return page.items.filter(isRecord)
      },
      enabled: parentId !== undefined,
      staleTime: target.staleTime,
    })),
  })
  const loading = parentId !== undefined && results.some((result) => result.isPending)
  const previous: Record<string, Row[]> = Object.fromEntries(
    inline.map((entry, index) => [entry.field.key, results[index]?.data ?? []]),
  )
  return {
    keys: inline.map((entry) => entry.field.key),
    loading,
    previous,
    check: (values: Row, record: Row) => checkChildren(inline, values, record, labels.issues),
    save: (savedId: unknown, values: Row) => saveChildren(client, layer, inline, savedId, values, previous),
  }
}

async function checkChildren(inline: readonly InlineChildren[], values: Row, record: Row, messages: FormMessages) {
  const parent = { ...record, ...values }
  const checks = inline.flatMap(({ field, target, foreignKey }) => {
    const keys = (field.fields ?? []).map((child) => child.key).filter((key) => key !== foreignKey)
    const schema = formSchemaOf(target, FormStage.create, keys, { fields: field.fields, parent })
    if (!schema) return []
    return rowsOf(values[field.key]).map(async (row, index) => {
      const result = await validate(schema, row)
      return (result.issues ?? []).map((issue) => {
        const path = `${field.key}.${String(index)}.${issuePath(issue)}`
        return [path, resolveFormMessage({ ...issueFromSchema(issue, row), field: path }, messages)] as const
      })
    })
  })
  const errors = Object.fromEntries((await Promise.all(checks)).flat())
  if (Object.keys(errors).length > 0) throw new FormServerError(Object.values(errors)[0] ?? "", errors)
}

async function saveChildren(
  client: QueryClient,
  layer: Pick<DataLayerValue, "session" | "errors" | "audit" | "labels">,
  inline: readonly InlineChildren[],
  parentId: unknown,
  values: Row,
  previous: Record<string, Row[]>,
) {
  await Promise.all(
    inline.map(async ({ field, target, foreignKey }) => {
      const rows = rowsOf(values[field.key]).map((row) => ({ ...row, [foreignKey]: parentId }))
      const changes = childChanges(rows, previous[field.key] ?? [], (row) => row.id)
      const write = resourceWriter(target, layer)
      const create = (row: Row) => {
        const input = target.inputOf(row)
        return write(ResourceAction.create, {}, (context) => target.service.create(input, context), { ids: [], input })
      }
      const update = (row: Row) => {
        const input = target.inputOf(row)
        const recorded = { ids: [row.id], input }
        return write(ResourceAction.update, {}, (context) => target.service.update(row.id, input, context), recorded)
      }
      const remove = (ids: readonly unknown[]) =>
        write(ResourceAction.remove, {}, (context) => target.service.remove({ kind: TargetKind.ids, ids }, context), {
          ids,
        })
      await Promise.all([
        ...changes.create.map(create),
        ...changes.update.map(update),
        ...(changes.remove.length > 0 ? [remove(changes.remove)] : []),
      ])
      await invalidateResource(client, target)
    }),
  )
}

export { useResourceChildren }
