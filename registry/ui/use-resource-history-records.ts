"use client"

import { sessionScope, type AnyResource } from "@eskais/app-sdk"
import { amountRelations, amountRecords, relatedIdOf, whenKnown } from "@eskais/app-sdk/blocks"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import type { ChangeRecords, HistoryChange } from "@eskais/app-sdk/history"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { recordsOfHistory } from "@/components/ui/resource-change-rows"
import { isRecord } from "@/lib/narrow"

/**
 * The record before and after each entry of a history, with the related records its amounts take their currency from
 * read as they were named then: a payment moved to another invoice was in the first one's currency.
 */
function useResourceHistoryRecords(
  resource: AnyResource,
  entries: readonly { changes: readonly HistoryChange[] }[],
  latest: unknown,
): { records: ChangeRecords[]; isLoading: boolean } {
  const client = useQueryClient()
  const { session } = useDataLayer()
  const own = recordsOfHistory(entries, latest)
  const relations = amountRelations(resource)
  const sides = own.flatMap(({ before, after }) => [before, after])
  const ids = sides.map((side) =>
    relations.map(({ relation }) =>
      isRecord(side) && relation.key in side ? side[relation.key] : relatedIdOf(relation, side),
    ),
  )
  const { data, isLoading } = useQuery({
    queryKey: [...resource.queryKey, "currencies", sessionScope(session), "history", ids],
    queryFn: ({ signal }) =>
      whenKnown(session, signal, () =>
        amountRecords(
          resource,
          sides.map((side) => ({ values: undefined, record: side })),
          { ...relationContext(client, session), signal, session },
        ),
      ),
    enabled: relations.length > 0 && sides.length > 0,
    placeholderData: (previous) => previous,
    staleTime: resource.staleTime,
  })
  if (relations.length === 0) return { records: own, isLoading: false }
  const unread = (side: unknown) =>
    isRecord(side)
      ? Object.fromEntries(Object.entries(side).filter(([key]) => relations.every(({ name }) => name !== key)))
      : side
  return {
    records: own.map(({ before, after }, index) => ({
      before: data?.[index * 2] ?? unread(before),
      after: data?.[index * 2 + 1] ?? unread(after),
    })),
    isLoading,
  }
}

export { useResourceHistoryRecords }
