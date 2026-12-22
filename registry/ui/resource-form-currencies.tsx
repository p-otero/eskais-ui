"use client"

import { dataLabelsOf, sessionScope, type AnyResource } from "@eskais/app-sdk"
import { amountRecords, amountRelations, relatedIdOf, whenKnown } from "@eskais/app-sdk/blocks"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState, type ReactNode } from "react"
import { useWatch } from "react-hook-form"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useFormInstance } from "@/components/ui/form"
import { useFormContext } from "@/components/ui/form-context"
import { LoadingState } from "@/components/ui/loading-state"
import { useFormReason, useReportChange } from "@/components/ui/use-form-sync"
import { isRecord } from "@/lib/narrow"
import { Tone } from "@/lib/tone"

/** The related records a form's amounts are in the currency of, by their relation's name. */
type CurrencyRecords = Readonly<Record<string, unknown>>

type FormCurrenciesProps = {
  resource: AnyResource
  /** The saved record under the form's values. */
  record: unknown
  /** The records last given to `onRead`, once the form's `record` holds them. */
  records: CurrencyRecords | undefined
  onRead: (records: CurrencyRecords) => void
  children: ReactNode
}

function RelatedCurrencies({ resource, record, records, onRead, children }: FormCurrenciesProps) {
  const form = useFormInstance()
  const client = useQueryClient()
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const ids: CurrencyRecords = useWatch({
    control: form.control,
    compute: (all: unknown) =>
      Object.fromEntries(
        amountRelations(resource).map(({ relation }) => [
          relation.key,
          isRecord(all) && relation.key in all ? all[relation.key] : relatedIdOf(relation, record),
        ]),
      ),
  })
  const { data, errorUpdateCount, isFetching, refetch } = useQuery({
    queryKey: [...resource.queryKey, "currencies", sessionScope(session), ids],
    queryFn: ({ signal }) =>
      whenKnown(session, signal, async () => {
        const values = { ...(isRecord(record) ? record : {}), ...ids }
        const [read] = await amountRecords(resource, [{ values }], {
          ...relationContext(client, session),
          signal,
          session,
        })
        return isRecord(read) ? read : {}
      }),
    staleTime: resource.staleTime,
  })
  // Spec: trying again keeps the button, and the focus on it, until the record is here.
  const isFailed = data === undefined && errorUpdateCount > 0
  useReportChange(data, (read) => {
    if (read !== undefined) onRead(read)
  })
  const isRead = data !== undefined && records === data
  const [isDrawn, setIsDrawn] = useState(isRead)
  if (isRead && !isDrawn) setIsDrawn(true)
  useFormReason(
    useFormContext("ResourceForm").setWaiting,
    isRead ? undefined : isFailed && !isFetching ? labels.failed : labels.loading,
  )
  return (
    <>
      {isFailed ? (
        <Alert tone={Tone.destructive} live>
          <AlertDescription className="flex flex-wrap items-center gap-items">
            {labels.failed}
            <Button type="button" variant="outline" size="sm" loading={isFetching} onClick={() => void refetch()}>
              {labels.retry}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {isDrawn ? children : isFailed ? null : <LoadingState label={labels.loading} />}
    </>
  )
}

/**
 * Reads the record a form's amounts take their currency from (a payment's invoice) as the person chooses it, and holds
 * the submit meanwhile: 12.34 stored in the wrong currency's units is another amount.
 */
function ResourceFormCurrencies(props: FormCurrenciesProps) {
  const { resource, children } = props
  const isAsking = useMemo(() => amountRelations(resource).length > 0, [resource])
  return isAsking ? <RelatedCurrencies {...props} /> : children
}

export { ResourceFormCurrencies }
export type { CurrencyRecords }
