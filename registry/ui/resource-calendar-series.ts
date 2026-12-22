"use client"

import { type AnyAction, type PlainDate } from "@eskais/app-sdk"
import { runAction } from "@eskais/app-sdk/blocks/react"
import { throwIfFailed } from "@eskais/app-sdk/react"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"

import type { CalendarSeriesChange, CalendarTime } from "@/components/ui/event-calendar"
import { parseOccurrenceId } from "@/components/ui/event-calendar-occurrences"
import { isoDay, minutesPerDay } from "@/lib/recurrence-days"
import type { SeriesScope } from "@/lib/recurrence-series"

/**
 * The App SDK actions a change to one date of a repeating record runs, on that record, once a person or an agent says
 * how far it reaches. Each takes a `scope` field, `input: { scope: choice(seriesScopes, { required: true }) }`.
 */
type ResourceSeriesActions = {
  /** A date moved or resized: `{ scope, date, start, end }`, `date` the day it was on. Undo runs it back. */
  change?: AnyAction
  /** A date removed: `{ scope, date }`. */
  remove?: AnyAction
}

/** What a series action gets. */
type SeriesActionInput = { scope: SeriesScope; date: PlainDate; start?: string; end?: string }

const timeText = (time: CalendarTime) =>
  typeof time === "string" ? time : new Date(time instanceof Date ? time.getTime() : time).toISOString()

function dayOf(change: CalendarSeriesChange): PlainDate {
  const wall = parseOccurrenceId(change.occurrence.id)?.wall
  return wall === undefined ? timeText(change.occurrence.start).slice(0, 10) : isoDay(Math.floor(wall / minutesPerDay))
}

/**
 * Runs a series change as the resource's action: it checks the session and refuses with why, as any action does, and
 * fails when the resource offers none for it.
 */
function useSeriesActions(actions: ResourceSeriesActions | undefined, rowOf: (id: string) => unknown) {
  const layer = useDataLayer()
  const client = useQueryClient()
  if (!actions) return undefined
  return async (change: CalendarSeriesChange) => {
    const row = rowOf(change.series.id)
    const action = change.to ? actions.change : actions.remove
    if (row === undefined || action === undefined) {
      throw new Error(`"${change.series.title}" can't change only some of its dates here.`)
    }
    const input: SeriesActionInput = {
      scope: change.scope,
      date: dayOf(change),
      ...(change.to ? { start: timeText(change.to.start), end: timeText(change.to.end) } : {}),
    }
    const { session, errors, audit, locale } = layer
    throwIfFailed(
      await runAction<unknown, unknown, unknown>(
        client,
        action.in(locale),
        { on: row, input },
        {
          session,
          errors,
          audit,
          locale,
        },
      ),
    )
  }
}

export { useSeriesActions }
export type { ResourceSeriesActions, SeriesActionInput }
