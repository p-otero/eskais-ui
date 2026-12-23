"use client"

import { ActorKind, type GovernanceLabels } from "@eskais/app-sdk"
import { actorsName, isOneOf, valuesOf } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, governanceLabelsOf } from "@eskais/app-sdk"
import { AuditOutcome, auditRedacted, type Audit, type AuditEntry } from "@eskais/app-sdk/history"
import { useAuditLog } from "@eskais/app-sdk/history/react"
import { useDataLayer, useFormat, useLabels } from "@eskais/app-sdk/react"
import { useDeferredValue, useState } from "react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { SearchField } from "@/components/ui/search-field"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { StatusPill } from "@/components/ui/status-pill"
import { useResourceAuditInputs } from "@/components/ui/use-resource-audit-inputs"
import { isRecord, stringOf } from "@/lib/narrow"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

type ResourceAuditLogProps = {
  /** The `DataLayer`'s `audit` by default. */
  audit?: Audit
  /** Only this resource's entries, by key; every resource's by default. */
  resource?: string
  /** Entries per read; "Load more" reads as many again. Default 50. */
  size?: number
  className?: string
}

const toneOf = {
  [AuditOutcome.done]: "success",
  [AuditOutcome.refused]: "warning",
  [AuditOutcome.failed]: "destructive",
  [AuditOutcome.pending]: "info",
  [AuditOutcome.rejected]: "neutral",
} as const satisfies Record<AuditOutcome, Tone>

const outcomes = valuesOf(AuditOutcome)
const Anyone = { any: "any", ...ActorKind } as const
type Anyone = (typeof Anyone)[keyof typeof Anyone]
const anyones = valuesOf(Anyone)

function inputOf(input: unknown, text: GovernanceLabels): string | undefined {
  if (input === undefined || input === null) return undefined
  if (!isRecord(input)) return input === auditRedacted ? text.redacted : stringOf(input)
  const pairs = Object.entries(input).map(([key, value]) => {
    const shown = value === auditRedacted ? text.redacted : isRecord(value) ? JSON.stringify(value) : stringOf(value)
    return `${key}: ${shown.replaceAll(`"${auditRedacted}"`, text.redacted)}`
  })
  return pairs.length === 0 ? undefined : pairs.join(" · ")
}

/**
 * The audit log: who (a person, or an agent for one) did what and when, and how it ended, newest first. Filter by
 * outcome and by people or agents, search it, and read older entries with "Load more". Secret values show as hidden, and
 * amounts in minor units as people read them where the audit's `resources` has their resource.
 */
function ResourceAuditLog({ audit, resource, size, className }: ResourceAuditLogProps) {
  const { errors, locale, audit: layerAudit } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const governanceLabels = useLabels(governanceLabelsOf)
  const fmt = useFormat()
  const text = governanceLabels
  const [outcome, setOutcome] = useState<AuditOutcome | null>(null)
  const [actor, setActor] = useState<Anyone>(Anyone.any)
  const [search, setSearch] = useState("")
  const deferred = useDeferredValue(search.trim())
  const log = useAuditLog(audit, {
    ...(outcome === null ? {} : { outcome }),
    ...(actor === Anyone.any ? {} : { actor }),
    ...(deferred === "" ? {} : { search: deferred }),
    ...(resource === undefined ? {} : { resource }),
    ...(size === undefined ? {} : { size }),
  })

  const inputs = useResourceAuditInputs(log.entries, (audit ?? layerAudit)?.options.resources)

  const row = (entry: AuditEntry) => {
    const input = inputOf(inputs.inputOf(entry), text)
    return (
      <li
        key={entry.id}
        data-slot="audit-entry"
        data-outcome={entry.outcome}
        className="flex flex-col gap-inline border-b px-inset-item py-inset-item last:border-b-0"
      >
        <div className="flex flex-wrap items-center gap-x-items gap-y-inline">
          <span className="text-body font-medium">{entry.label ?? entry.operation}</span>
          <span className="min-w-0 flex-1 text-body-sm text-muted-foreground narrow:order-1 narrow:basis-full">
            {[actorsName(entry.actors, locale), entry.resource, entry.tenant]
              .filter((part) => part !== undefined)
              .join(" · ")}
          </span>
          <span className="text-caption text-muted-foreground narrow:order-1">{fmt.dateTime(entry.at)}</span>
          <StatusPill tone={toneOf[entry.outcome]} className="ms-auto">
            {text.outcome(entry.outcome)}
          </StatusPill>
        </div>
        {entry.detail === undefined ? null : <p className="text-body-sm">{entry.detail}</p>}
        {input === undefined ? null : (
          <p className="font-mono text-caption break-all text-muted-foreground">
            <span className="sr-only">{text.input}: </span>
            {input}
          </p>
        )}
      </li>
    )
  }

  const body = () => {
    if (!log.listable)
      return (
        <Empty size="panel">
          <EmptyHeader>
            <EmptyDescription>{text.auditNotListed}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    if (log.isLoading || inputs.isLoading) return <LoadingState label={labels.loading} variant="skeleton" />
    if (log.error)
      return (
        <p className="text-body-sm text-destructive">
          {errors.text(errors.classify(log.error), locale, labels.errors)}
        </p>
      )
    if (log.entries.length === 0)
      return (
        <Empty size="panel">
          <EmptyHeader>
            <EmptyDescription>{text.auditEmpty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    return <ol className="flex flex-col rounded-surface border bg-card">{log.entries.map(row)}</ol>
  }

  return (
    <section
      aria-label={text.auditLog}
      aria-busy={log.isLoading ? "true" : undefined}
      data-slot="resource-audit-log"
      className={cn("flex min-w-0 flex-col gap-items", className)}
    >
      {log.listable ? (
        <fieldset aria-label={text.auditLog} className="flex min-w-0 flex-wrap items-center gap-items">
          <SearchField
            label={text.searchLog}
            placeholder={text.searchLog}
            labels={{ clear: labels.controls.combobox.clear }}
            value={search}
            onValueChange={setSearch}
            className="min-w-48 flex-1"
          />
          <div className="w-44">
            <Select
              aria-label={text.outcomeFilter}
              emptyOption={text.anyOutcome}
              placeholder={text.anyOutcome}
              value={outcome}
              onValueChange={(next) => {
                setOutcome(isOneOf(outcomes, next) ? next : null)
              }}
              options={outcomes.map((value) => ({ value, label: text.outcome(value) }))}
            />
          </div>
          <SegmentedControl<Anyone>
            aria-label={text.actorFilter}
            value={actor}
            onValueChange={(next) => {
              if (isOneOf(anyones, next)) setActor(next)
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value={Anyone.any}>{text.anyone}</SegmentedControlItem>
            <SegmentedControlItem value={Anyone.person}>{text.people}</SegmentedControlItem>
            <SegmentedControlItem value={Anyone.agent}>{text.agents}</SegmentedControlItem>
          </SegmentedControl>
        </fieldset>
      ) : null}
      {body()}
      {log.listable && log.hasMore ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            log.loadMore()
          }}
        >
          {text.loadMore}
        </Button>
      ) : null}
    </section>
  )
}

export { ResourceAuditLog }
export type { ResourceAuditLogProps }
