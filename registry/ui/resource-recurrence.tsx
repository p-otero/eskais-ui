"use client"

import {
  RecurrenceEnd,
  RecurrenceFrequency,
  recurrenceDates,
  type Recurrence,
  type ResolvedField,
  type SeriesConflict,
  type SeriesCreated,
  seriesConflictsOf,
  seriesCreatedOf,
  skipConflicts,
} from "@eskais/app-sdk"
import { useDataLayer, useFormat } from "@eskais/app-sdk/react"
import { useRef, useState, type ReactNode } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { FormServerError, useFormWatch, type FormFieldState } from "@/components/ui/form"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { dateLabels } from "@/components/ui/resource-field-controls"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { isOneOf, isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const never = "never"
const frequencies = [RecurrenceFrequency.daily, RecurrenceFrequency.weekly] as const
const firstCount = 2

function draftOf(value: unknown): Recurrence | undefined {
  if (!isRecord(value) || !isOneOf(frequencies, value.frequency)) return undefined
  return {
    frequency: value.frequency,
    ...(typeof value.interval === "number" ? { interval: value.interval } : {}),
    ...(typeof value.until === "string" ? { until: value.until } : {}),
    ...(typeof value.count === "number" ? { count: value.count } : {}),
  }
}

type RecurrenceFieldProps = {
  /** `{ frequency, interval?, until? | count? }`, or nothing for a record that doesn't repeat. */
  value: unknown
  onValueChange: (value: Recurrence | undefined) => void
  /** The series' first day, for the dates under the field. */
  start?: unknown
  disabled?: boolean
  className?: string
}

/**
 * Whether a record repeats, every day or week, and until when: a last date or a number of dates. With `start`, it
 * says how many dates that makes and the last one. The value is App SDK's `Recurrence`.
 */
function RecurrenceField({ value, onValueChange, start, disabled = false, className }: RecurrenceFieldProps) {
  const { labels } = useDataLayer()
  const fmt = useFormat()
  const text = labels.series
  const draft = draftOf(value)
  const [chosenEnd, setEnd] = useState<RecurrenceEnd>(RecurrenceEnd.count)
  const end =
    draft?.until !== undefined ? RecurrenceEnd.until : draft?.count !== undefined ? RecurrenceEnd.count : chosenEnd
  const change = (next: Recurrence | undefined) => {
    onValueChange(next)
  }
  const dates = draft === undefined ? [] : recurrenceDates(start, draft)
  const last = dates.at(-1)
  return (
    <div data-slot="recurrence-field" className={cn("flex flex-col gap-items", className)}>
      <div className="flex flex-wrap items-center gap-items">
        <Select
          aria-label={text.frequency}
          disabled={disabled}
          value={draft?.frequency ?? never}
          onValueChange={(next) => {
            if (!isOneOf(frequencies, next)) change(undefined)
            else change({ ...(draft ?? { count: firstCount }), frequency: next })
          }}
          options={[
            { value: never, label: text.never },
            { value: RecurrenceFrequency.daily, label: text.daily },
            { value: RecurrenceFrequency.weekly, label: text.weekly },
          ]}
        />
        {draft === undefined ? null : (
          <SegmentedControl<RecurrenceEnd>
            aria-label={text.ends}
            disabled={disabled}
            value={end}
            onValueChange={(next) => {
              if (next === null) return
              setEnd(next)
              change({
                frequency: draft.frequency,
                interval: draft.interval,
                ...(next === RecurrenceEnd.count ? { count: firstCount } : {}),
              })
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value={RecurrenceEnd.until}>{text.until}</SegmentedControlItem>
            <SegmentedControlItem value={RecurrenceEnd.count}>{text.count}</SegmentedControlItem>
          </SegmentedControl>
        )}
      </div>
      {draft === undefined ? null : end === RecurrenceEnd.until ? (
        <DatePicker
          label={text.untilDate}
          labels={dateLabels(labels)}
          disabled={disabled}
          value={draft.until ?? null}
          onValueChange={(next) => {
            change({
              frequency: draft.frequency,
              interval: draft.interval,
              ...(typeof next === "string" ? { until: next } : {}),
            })
          }}
        />
      ) : (
        <NumberInput
          min={1}
          disabled={disabled}
          value={draft.count ?? null}
          onValueChange={(next) => {
            change({ frequency: draft.frequency, interval: draft.interval, ...(next === null ? {} : { count: next }) })
          }}
        >
          <NumberInputGroup>
            <NumberInputControl aria-label={text.times} />
          </NumberInputGroup>
        </NumberInput>
      )}
      {last === undefined ? null : (
        <p data-slot="recurrence-field-summary" className="text-body-sm text-muted-foreground">
          {text.summary(dates.length, fmt.day(last))}
        </p>
      )}
    </div>
  )
}

type RecurrenceControlProps<T> = { field: ResolvedField<T>; state: FormFieldState; readOnly: boolean }

function WatchedStart({ name, render }: { name: string; render: (start: unknown) => ReactNode }) {
  return render(useFormWatch(name))
}

/** A `FieldKind.recurrence` field in a resource form, its dates counted from the field its `series.start` names. */
function RecurrenceControl<T>({ field, state, readOnly }: RecurrenceControlProps<T>) {
  const control = (start: unknown) => (
    <RecurrenceField
      value={state.value}
      onValueChange={(next) => {
        state.onChange(next)
      }}
      start={start}
      disabled={readOnly || state.disabled}
    />
  )
  const start = field.series?.start
  return start === undefined ? control(undefined) : <WatchedStart name={start} render={control} />
}

type SeriesConflictAlertProps = {
  conflicts: readonly SeriesConflict[]
  /** Runs as the skip button is pressed, before its form submits: the submit sends the series without these dates. */
  onSkip: () => void
  pending?: boolean
  className?: string
}

/** The dates a series create found taken, and a submit button that saves the free ones only. */
function SeriesConflictAlert({ conflicts, onSkip, pending = false, className }: SeriesConflictAlertProps) {
  const { labels, localeCode: locale } = useDataLayer()
  const fmt = useFormat()
  return (
    <Alert tone="warning" live data-slot="series-conflict-alert" className={className}>
      <AlertTitle>{labels.series.conflicts(conflicts.length, locale)}</AlertTitle>
      <AlertDescription className="flex flex-col gap-items">
        <ul className="m-0 flex list-none flex-wrap gap-inline p-0">
          {conflicts.map((conflict) => (
            <li key={conflict.date} data-slot="series-conflict-date" className="text-body-sm">
              {conflict.reason === undefined
                ? fmt.day(conflict.date)
                : `${fmt.day(conflict.date)} (${conflict.reason})`}
            </li>
          ))}
        </ul>
        <Button type="submit" size="sm" className="self-start" loading={pending} onClick={onSkip}>
          {labels.series.skip}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/**
 * A create form's series: `body` adds the skip flag when the alert's button sent it, `failed` turns a 409's taken
 * dates into the alert, `created` reads an `{ items, skipped }` answer, and `alert` is the alert to render.
 */
function useSeriesCreate<T>(series: ResolvedField<T> | undefined) {
  const [taken, setTaken] = useState<readonly SeriesConflict[]>()
  const skipping = useRef(false)
  return {
    takeSkip: () => {
      const skip = skipping.current
      skipping.current = false
      return skip
    },
    body: (body: Record<string, unknown>, skip: boolean) =>
      series && skip ? skipConflicts(body, series.series?.skip) : body,
    failed: (error: unknown) => {
      const conflicts = series ? seriesConflictsOf(error) : undefined
      if (!conflicts) return undefined
      setTaken(conflicts)
      return new FormServerError()
    },
    created: (saved: unknown): SeriesCreated<T> | undefined => {
      setTaken(undefined)
      return series ? seriesCreatedOf<T>(saved) : undefined
    },
    alert: taken ? (
      <SeriesConflictAlert
        conflicts={taken}
        onSkip={() => {
          skipping.current = true
        }}
      />
    ) : null,
  }
}

export { RecurrenceControl, RecurrenceField, SeriesConflictAlert, useSeriesCreate }
export type { RecurrenceFieldProps, SeriesConflictAlertProps }
