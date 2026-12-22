"use client"

import type { PrimitiveHandle } from "@ui-sdk/react/primitive"
import { useId, useMemo } from "react"

import type { RecurrenceFieldLabels } from "@/components/ui/recurrence-field-labels"
import type { SeriesStart } from "@/components/ui/recurrence-field-model"
import type { recurrenceField } from "@/components/ui/recurrence-field-primitive"
import { Toggle } from "@/components/ui/toggle"
import { isoDay, minutesPerDay, weekdayOf, type WallZone } from "@/lib/recurrence-days"
import { occurrencesOf } from "@/lib/recurrence-expand"
import type { RecurrenceSet } from "@/lib/recurrence-rule"
import { localeWords } from "@/lib/recurrence-text"

type PreviewProps = {
  handle: PrimitiveHandle<typeof recurrenceField>
  set: RecurrenceSet
  start: SeriesStart
  zone: WallZone
  labels: RecurrenceFieldLabels
  locale: string | undefined
  count: number
  disabled: boolean
}

/** The first dates the repeat makes, and the ones it skips among them, each with a toggle that skips it or keeps it. */
function RecurrencePreview({ handle, set, start, zone, labels, locale, count, disabled }: PreviewProps) {
  const dates = useMemo(() => {
    const happening = occurrencesOf(set, start.wall, { zone, limit: count })
    const last = happening.at(-1)
    if (last === undefined || set.exdates.length === 0) return happening.map((wall) => ({ wall, skipped: false }))
    const kept = new Set(happening)
    return occurrencesOf({ ...set, exdates: [] }, start.wall, { zone, to: last + 1 }).map((wall) => ({
      wall,
      skipped: !kept.has(wall),
    }))
  }, [set, start.wall, zone, count])
  const words = localeWords(locale)
  const titleId = useId()
  const nameOf = (wall: number) =>
    start.allDay ? words.date(wall) : `${words.date(wall)}, ${words.time(wall % minutesPerDay)}`
  return (
    <div data-slot="recurrence-field-dates" className="flex flex-col gap-inline">
      <span id={titleId} className="text-meta tracking-meta text-muted-foreground uppercase">
        {labels.nextDates}
      </span>
      <ul aria-labelledby={titleId} className="flex flex-col">
        {dates.map(({ wall, skipped }) => {
          const name = nameOf(wall)
          return (
            <li
              key={wall}
              data-slot="recurrence-field-date"
              data-skipped={skipped ? "" : undefined}
              className="flex min-h-control-sm items-center justify-between gap-items text-body-sm tabular-nums pointer-coarse:min-h-(--control-height-touch) data-skipped:text-muted-foreground"
            >
              <span className="min-w-0 truncate in-data-skipped:line-through">
                {words.weekday(weekdayOf(Math.floor(wall / minutesPerDay)), "short")} {name}
              </span>
              <Toggle
                size="sm"
                variant="outline"
                disabled={disabled}
                pressed={skipped}
                aria-label={labels.skip(name)}
                tooltip={false}
                onPressedChange={(pressed, details) => {
                  const day = isoDay(Math.floor(wall / minutesPerDay))
                  if (pressed) handle.api.skip(day, details.event)
                  else handle.api.keep(day, details.event)
                }}
              >
                {labels.skipDate}
              </Toggle>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export { RecurrencePreview }
