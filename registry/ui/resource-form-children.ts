"use client"

import {
  childChanges,
  FieldKind,
  FormStage,
  formSchemaOf,
  issuePath,
  RelationKind,
  TargetKind,
  validate,
  type AnyResource,
  type ResolvedField,
  type ResourceService,
  type Session,
} from "@eskais/app-sdk"
import { invalidateResource, useDataLayer } from "@eskais/app-sdk/react"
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
  const { session, labels } = useDataLayer()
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
    check: (values: Row) => checkChildren(inline, values, labels.issues),
    save: (savedId: unknown, values: Row) => saveChildren(client, session, inline, savedId, values, previous),
  }
}

async function checkChildren(inline: readonly InlineChildren[], values: Row, messages: FormMessages) {
  const checks = inline.flatMap(({ field, target, foreignKey }) => {
    const keys = (field.fields ?? []).map((child) => child.key).filter((key) => key !== foreignKey)
    const schema = formSchemaOf(target, FormStage.create, keys)
    if (!schema) return []
    return rowsOf(values[field.key]).map(async (row, index) => {
      const result = await validate(schema, row)
      return (result.issues ?? []).map(
        (issue) =>
          [
            `${field.key}.${String(index)}.${issuePath(issue)}`,
            resolveFormMessage(issueFromSchema(issue, row), messages),
          ] as const,
      )
    })
  })
  const errors = Object.fromEntries((await Promise.all(checks)).flat())
  if (Object.keys(errors).length > 0) throw new FormServerError(Object.values(errors)[0] ?? "", errors)
}

async function saveChildren(
  client: QueryClient,
  session: Session | undefined,
  inline: readonly InlineChildren[],
  parentId: unknown,
  values: Row,
  previous: Record<string, Row[]>,
) {
  const context = { signal: new AbortController().signal, session }
  await Promise.all(
    inline.map(async ({ field, target, foreignKey }) => {
      const rows = rowsOf(values[field.key]).map((row) => ({ ...row, [foreignKey]: parentId }))
      const changes = childChanges(rows, previous[field.key] ?? [], (row) => row.id)
      await Promise.all([
        ...changes.create.map((row) => target.service.create(target.inputOf(row), context)),
        ...changes.update.map((row) => target.service.update(row.id, target.inputOf(row), context)),
        ...(changes.remove.length > 0
          ? [target.service.remove({ kind: TargetKind.ids, ids: changes.remove }, context)]
          : []),
      ])
      await invalidateResource(client, target)
    }),
  )
}

export { useResourceChildren }
