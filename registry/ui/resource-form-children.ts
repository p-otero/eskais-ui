"use client"

import {
  askedValues,
  childChanges,
  formSchemaOf,
  issuePath,
  RelationKind,
  resourceWriter,
  validate,
  whenKnown,
} from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { TargetKind } from "@eskais/app-sdk"
import { writesOf } from "@eskais/app-sdk"
import {
  type DataLabels,
  FieldKind,
  FormStage,
  ResourceAction,
  type AnyResource,
  type ResolvedField,
  type ResourceService,
  type Session,
} from "@eskais/app-sdk"
import { invalidateResource } from "@eskais/app-sdk/react"
import { useDataLayer, useLabels, type DataLayerValue } from "@eskais/app-sdk/react"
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
  const { session } = layer
  const labels = useLabels(dataLabelsOf)
  const client = useQueryClient()
  const inline = inlineOf(fields)
  const results = useQueries({
    queries: inline.map(({ target, foreignKey }) => ({
      queryKey: [...target.queryKey, "children", foreignKey, parentId],
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Row[]> => {
        const service: ResourceService<unknown, unknown, unknown> = target.service
        const page = await whenKnown(session, signal, () =>
          service.list(
            { filter: { [foreignKey]: parentId }, sort: [], size: 1000, position: { page: 1 } },
            { signal, session },
          ),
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
    check: (values: Row, record: Row) => checkChildren(inline, values, { record, session }, labels.issues),
    save: (savedId: unknown, values: Row, record: Row) =>
      saveChildren(
        client,
        { ...layer, labels },
        inline,
        savedId,
        askedRows(inline, values, { record, session, previous }),
        previous,
      ),
  }
}

type Asking = { record: Row; session: Session | undefined }

// Spec: each child goes as it's saved, so a field its rule hides is left out, or as the child had it.
function askedRows(
  inline: readonly InlineChildren[],
  values: Row,
  { record, session, previous }: Asking & { previous: Record<string, Row[]> },
): Row {
  const parent = { ...record, ...values }
  const asked = inline.map(({ field }): [string, unknown] => {
    const saved = (id: unknown) => (previous[field.key] ?? []).find((row) => row.id === id)
    const rows = rowsOf(values[field.key]).map(
      (row) => askedValues(field.fields ?? [], row, { record: parent, session, saved: saved(row.id) }).values,
    )
    return [field.key, rows]
  })
  return { ...values, ...Object.fromEntries(asked) }
}

async function checkChildren(
  inline: readonly InlineChildren[],
  values: Row,
  { record, session }: Asking,
  messages: FormMessages,
) {
  const parent = { ...record, ...values }
  const checks = inline.flatMap(({ field, target, foreignKey }) => {
    const keys = (field.fields ?? []).map((child) => child.key).filter((key) => key !== foreignKey)
    const schema = formSchemaOf(target, FormStage.create, keys, { fields: field.fields, parent, session })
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
  layer: Pick<DataLayerValue, "session" | "errors" | "audit"> & { labels: DataLabels },
  inline: readonly InlineChildren[],
  parentId: unknown,
  values: Row,
  previous: Record<string, Row[]>,
) {
  await Promise.all(
    inline.map(async ({ field, target, foreignKey }) => {
      const rows = rowsOf(values[field.key]).map((row) => ({ ...row, [foreignKey]: parentId }))
      const before = previous[field.key] ?? []
      const saved = new Set(before.map((row) => target.idKey(target.idOf(row))))
      const isIdWritten = target.formFields(FormStage.create).some((each) => each.key === target.idField)
      // Spec: an id a person writes names no record until it's one of those read.
      const childId = (row: Row) => {
        const id: unknown = target.idOf(row)
        return !isIdWritten || saved.has(target.idKey(id)) ? id : undefined
      }
      const changes = childChanges(rows, before, childId)
      const write = resourceWriter(target, layer)
      const writes = writesOf(target.service)
      const create = (row: Row) => {
        const input = target.inputOf(row)
        return write(ResourceAction.create, {}, (context) => writes.create(input, context), { ids: [], input })
      }
      const update = (row: Row) => {
        const input = target.inputOf(row)
        const recorded = { ids: [target.idOf(row)], input }
        return write(ResourceAction.update, {}, (context) => writes.update(target.idOf(row), input, context), recorded)
      }
      const remove = (ids: readonly unknown[]) =>
        write(ResourceAction.remove, {}, (context) => writes.remove({ kind: TargetKind.ids, ids }, context), {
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
