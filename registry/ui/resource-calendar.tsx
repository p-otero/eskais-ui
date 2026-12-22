"use client"

import {
  DecisionKind,
  FieldKind,
  FormStage,
  plainDate,
  ResourceAction,
  ResourceFormMode,
  type PlainDate,
  type Resource,
  type ResourceInputs,
} from "@eskais/app-sdk"
import { TargetKind } from "@eskais/app-sdk"
import {
  useDataLayer,
  useErrorText,
  useResourceLayer,
  useResourceMutations,
  useResourceOptions,
} from "@eskais/app-sdk/react"
import { firstDayOfWeek } from "@ui-sdk/core/date"
import { useState, type ReactNode } from "react"

import {
  CalendarView,
  EventCalendar,
  type CalendarDraft,
  type CalendarEventChange,
  type EventCalendarProps,
} from "@/components/ui/event-calendar"
import { plainDay } from "@/components/ui/event-calendar-clock"
import { periodOf } from "@/components/ui/event-calendar-period"
import { ErrorState } from "@/components/ui/error-state"
import { ResourceForm } from "@/components/ui/resource-form"
import { eventsOfRows, type CalendarFields } from "@/components/ui/resource-calendar-events"
import { useSeriesActions, type ResourceSeriesActions } from "@/components/ui/resource-calendar-series"
import { useTimeZone } from "@/lib/locale"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

/** The days a calendar shows, first and last included. */
type CalendarRange = { from: PlainDate; to: PlainDate }

type ResourceCalendarProps<T, Id, F> = Pick<
  EventCalendarProps,
  "weekStart" | "startTime" | "slotMinutes" | "maxLanes" | "toolbar" | "header" | "labels" | "allow"
> & {
  resource: Resource<T, Id, F> & ResourceInputs<Partial<T>, Partial<T>>
  /** The field an event starts at: an instant (a datetime field), or a day (a date field) for one that lasts all day. */
  start: string
  /** The field it ends at, the same kind as `start`; a day is its last, included. */
  end: string
  /** The rows of the days shown; `{ [start]: { from, to } }` by default, a `FilterKind.dateRange`. */
  filter?: (range: CalendarRange) => Partial<F>
  /** A record that is one of a series stored one record per date: it shows a repeat mark. */
  inSeries?: (row: T) => boolean
  /**
   * The actions that change one date of a record with a recurrence rule: with them each date moves, resizes and is
   * removed on its own, after asking how far it reaches (this date, this and the following, all). Without them only
   * the record's own date moves.
   */
  seriesActions?: ResourceSeriesActions
  tone?: (row: T) => Tone
  /** A press on an event; its edit form in a dialog by default. */
  onOpen?: (row: T) => void
  /** More about a record in its event's details. */
  renderDetails?: (row: T) => ReactNode
  /** Names the calendar; the resource's plural label by default. */
  label?: string
  /** The views it switches between; `defaultView` alone by default, with no switch. */
  views?: readonly CalendarView[]
  /** `CalendarView.week` by default, else the first of `views`. */
  defaultView?: CalendarView
  defaultDate?: PlainDate
  /** The clock it shows; the DataLayer's, else the browser's. */
  timeZone?: string
  className?: string
}

const recurrenceFieldOf = (fields: readonly { key: string; kind: string }[]) =>
  fields.find((field) => field.kind === FieldKind.recurrence)?.key

function useFailureInDataLayerWords() {
  const { errors } = useDataLayer()
  const errorText = useErrorText()
  return (error: unknown) => new Error(errorText(errors.classify(error)))
}

/**
 * A resource's records on an `EventCalendar`, read for the days it shows. A drag saves the new times at once with the
 * record's version, and a refusal or a newer record puts the event back and says why. A record with a recurrence rule
 * shows on each of its dates. A press on empty time adds a record named in place, "More options" opens the create
 * form with those times, and a press on an event opens its edit form.
 */
function ResourceCalendar<T, Id, F>({
  resource: resourceProp,
  start,
  end,
  filter,
  inSeries,
  seriesActions,
  tone,
  onOpen,
  renderDetails,
  label,
  views: viewsProp,
  defaultView = viewsProp?.[0] ?? CalendarView.week,
  defaultDate,
  timeZone: timeZoneProp,
  weekStart,
  className,
  ...calendar
}: ResourceCalendarProps<T, Id, F>) {
  const { labels, localeCode, session, resource, timeZone: layerZone } = useResourceLayer(resourceProp)
  const pageZone = useTimeZone(timeZoneProp ?? layerZone)
  const timeZone = pageZone ?? "UTC"
  const rows: Resource<T, Id, F> = resource
  const mutations = useResourceMutations(resource)
  const failure = useFailureInDataLayerWords()
  const [view, setView] = useState<CalendarView>(defaultView)
  const [date, setDate] = useState<PlainDate>(() => defaultDate ?? plainDate.today(timeZone))
  const [composing, setComposing] = useState<CalendarDraft | null>(null)
  const [editing, setEditing] = useState<T | null>(null)

  const views = viewsProp ?? [defaultView]
  const period = periodOf(view, date, weekStart ?? firstDayOfWeek(localeCode))
  const range: CalendarRange = { from: plainDay(period.first), to: plainDay(period.first + period.count - 1) }
  const read = useResourceOptions(rows, {
    filter: filter?.(range) ?? resource.filterOf({ [start]: range }),
  })
  const formFields = resource.formFields(FormStage.create)
  const fields: CalendarFields = {
    start,
    end,
    allDay: formFields.find((field) => field.key === start)?.kind === FieldKind.date,
    recurrence: recurrenceFieldOf(formFields),
  }
  const can = (action: ResourceAction, row?: T) =>
    resource.check(action, row, { session }).kind === DecisionKind.allowed
  const { events, rowOf } = eventsOfRows(resource, read.rows, {
    fields,
    ...range,
    timeZone,
    tone,
    inSeries,
    movable: (row) => can(ResourceAction.update, row),
    series: seriesActions !== undefined,
  })
  const rowFor = (id: string) => rowOf.get(id)
  const runSeries = useSeriesActions(seriesActions, rowFor)
  const valuesOf = ({ title, ...times }: { title?: string; start: string; end: string }) =>
    rows.inputOf({
      ...(title === undefined || resource.titleField === undefined ? {} : { [resource.titleField]: title }),
      [start]: times.start,
      [end]: times.end,
    })

  const save = async ({ event, ...times }: CalendarEventChange) => {
    const row = rowFor(event.id)
    if (row === undefined) return
    try {
      await mutations.update(resource.idOf(row), valuesOf(times), {
        version: resource.versionOf(row),
        optimistic: true,
      })
    } catch (error) {
      throw failure(error)
    }
  }
  const create = async (draft: CalendarDraft) => {
    try {
      await mutations.create(valuesOf(draft))
    } catch (error) {
      throw failure(error)
    }
  }
  const remove = async (id: string) => {
    const row = rowFor(id)
    if (row === undefined) return
    try {
      await mutations.remove({ kind: TargetKind.ids, ids: [resource.idOf(row)] }, { version: resource.versionOf(row) })
    } catch (error) {
      throw failure(error)
    }
  }
  const restore = async (id: string) => {
    const row = rowFor(id)
    if (row === undefined) return
    try {
      await mutations.restore({ kind: TargetKind.ids, ids: [resource.idOf(row)] })
    } catch (error) {
      throw failure(error)
    }
  }

  return (
    <div data-slot="resource-calendar" className={cn("flex min-h-0 min-w-0 flex-col gap-items", className)}>
      {read.error ? (
        <ErrorState
          size="inline"
          title={labels.errorTitle(resource.label(2))}
          onRetry={() => {
            read.refetch()
          }}
          labels={{ retry: labels.retry }}
        />
      ) : null}
      <EventCalendar
        {...calendar}
        label={label ?? resource.label(2)}
        events={events}
        views={views}
        view={view}
        onViewChange={setView}
        date={date}
        onDateChange={setDate}
        timeZone={timeZone}
        locale={localeCode}
        weekStart={weekStart}
        aria-busy={read.isLoading || undefined}
        className="h-auto min-h-0 flex-1"
        onEventChange={save}
        onCreate={can(ResourceAction.create) ? create : undefined}
        onCompose={can(ResourceAction.create) ? setComposing : undefined}
        onRemove={can(ResourceAction.remove) ? (event) => remove(event.id) : undefined}
        onSeriesChange={
          runSeries &&
          (async (change) => {
            try {
              await runSeries(change)
            } catch (error) {
              throw failure(error)
            }
          })
        }
        onRestore={resource.softDelete ? (event) => restore(event.id) : undefined}
        onOpen={(event) => {
          const row = rowFor(event.id)
          if (row === undefined) return
          if (onOpen) onOpen(row)
          else setEditing(row)
        }}
        renderDetails={
          renderDetails
            ? (event) => {
                const row = rowFor(event.id)
                return row === undefined ? null : renderDetails(row)
              }
            : undefined
        }
      />
      {composing ? (
        <ResourceForm
          resource={resource}
          mode={ResourceFormMode.dialog}
          open
          draft={false}
          defaults={valuesOf(composing)}
          onSaved={() => {
            setComposing(null)
          }}
          onOpenChange={(open) => {
            if (!open) setComposing(null)
          }}
        />
      ) : null}
      {editing === null ? null : (
        <ResourceForm
          resource={resource}
          id={resource.idOf(editing)}
          mode={ResourceFormMode.dialog}
          open
          draft={false}
          onSaved={() => {
            setEditing(null)
          }}
          onOpenChange={(open) => {
            if (!open) setEditing(null)
          }}
        />
      )}
    </div>
  )
}

export { ResourceCalendar }
export type { CalendarRange, ResourceCalendarProps, ResourceSeriesActions }
