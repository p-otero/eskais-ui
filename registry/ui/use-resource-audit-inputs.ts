"use client"

import { ResourceAction, sessionScope, type AnyResource, type Session } from "@eskais/app-sdk"
import { amountFieldsOf, historyPaths, amountRecords, shownValues, whenKnown } from "@eskais/app-sdk/blocks"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import { auditRedacted, type AuditEntry } from "@eskais/app-sdk/history"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { isRecord } from "@/lib/narrow"

type Values = Readonly<Record<string, unknown>>

function hiddenAsRedacted(resource: AnyResource, input: Values, session: Session | undefined): Values {
  const { hidden } = historyPaths(resource, { session })
  const seen = (value: unknown, path: string): unknown => {
    if (hidden.has(path)) return auditRedacted
    if (Array.isArray(value)) return value.map((each) => seen(each, path))
    if (!isRecord(value)) return value
    return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, seen(held, `${path}.${key}`)]))
  }
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, seen(value, key)]))
}

const byResource = (entries: readonly AuditEntry[], resources: readonly AnyResource[]) =>
  resources.flatMap((resource) => {
    const own = entries.filter((entry) => entry.resource === resource.key && isRecord(entry.input))
    return own.length === 0 || amountFieldsOf(resource).length === 0 ? [] : [{ resource, own }]
  })

function changeOf({ input, ids = [], operation }: AuditEntry) {
  const [id] = ids
  const isOne = ids.length === 1 && operation !== ResourceAction.create
  return { values: input, ...(isOne ? { id } : {}) }
}

/**
 * What each entry of an audit log was given, its amounts in minor units as people read them, in the currency of the
 * record it changed. Where no record says it, the amount's own words do.
 */
function useResourceAuditInputs(entries: readonly AuditEntry[], resources: readonly AnyResource[] = []) {
  const client = useQueryClient()
  const { session } = useDataLayer()
  const groups = byResource(entries, resources)
  const { data, isLoading } = useQuery({
    queryKey: ["audit", "records", sessionScope(session), groups.flatMap(({ own }) => own.map(({ id }) => id))],
    queryFn: ({ signal }) =>
      whenKnown(session, signal, async () => {
        const context = { ...relationContext(client, session), signal, session }
        // Spec: a resource whose records can't be read leaves its own amounts unknown, not the others'.
        const read = await Promise.allSettled(
          groups.map(({ resource, own }) => amountRecords(resource, own.map(changeOf), context)),
        )
        return Object.fromEntries(
          groups.flatMap(({ own }, at) => {
            const records = read[at]
            return own.map(({ id }, index) => [id, records?.status === "fulfilled" ? records.value[index] : undefined])
          }),
        )
      }),
    enabled: groups.length > 0,
    placeholderData: (previous) => previous,
  })
  const inputOf = (entry: AuditEntry): unknown => {
    const resource = resources.find((candidate) => candidate.key === entry.resource)
    if (resource === undefined || !isRecord(entry.input)) return entry.input
    return shownValues(amountFieldsOf(resource), hiddenAsRedacted(resource, entry.input, session), data?.[entry.id])
  }
  return { inputOf, isLoading }
}

export { useResourceAuditInputs }
