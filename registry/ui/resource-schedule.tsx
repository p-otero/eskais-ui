"use client"

import {
  DecisionKind,
  FieldKind,
  FormStage,
  ResourceAction,
  ResourceFormMode,
  type Option,
  type PlainDate,
  type Resource,
  type ResourceInputs,
} from "@eskais/app-sdk"
import { valueAt } from "@eskais/app-sdk/blocks"
import { scheduleLabelsOf } from "@eskais/app-sdk"
import { useLabels, useResourceLayer, useResourceOptions } from "@eskais/app-sdk/react"
import { useState } from "react"

import { DaySchedule, type DayScheduleBooking, type DayScheduleSlot } from "@/components/ui/day-schedule"
import { instantOf, timeText, type TimeOfDay } from "@/components/ui/day-schedule-time"
import { ErrorState } from "@/components/ui/error-state"
import { ResourceForm } from "@/components/ui/resource-form"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

type ScheduleDay =
  | { defaultDay: PlainDate; day?: undefined }
  | {
      day: PlainDate
      defaultDay?: undefined
    }

type ResourceScheduleProps<T, Id, F, Create = Partial<T>> = ScheduleDay & {
  resource: Resource<T, Id, F> & ResourceInputs<Create, unknown>
  /** Called with the day the previous and next buttons move to; with `day`, it shows them. */
  onDayChange?: (day: PlainDate) => void
  /** The field a booking starts at: an instant (a datetime field) or a time of day (`"09:30"`). */
  start: string
  /** The field a booking ends at, the same kind as `start`. */
  end: string
  /** The field that names a booking's column, like `placeId`. */
  column?: string
  /** The columns, in order, as `useResourceOptions(places).options` gives them: `value` is the id's key. */
  columns?: readonly Option[]
  /** The rows of a day; `{ [start]: { from: day, to: day } }` by default, a `FilterKind.dateRange`. */
  filter?: (day: PlainDate) => Partial<F>
  /** The new record's values for a slot; the start, end and column fields by default. */
  defaults?: (slot: DayScheduleSlot) => Partial<T> | Partial<Create>
  /** A press on a booking; its edit form in a dialog by default. */
  onOpen?: (row: T) => void
  /** Names the schedule; the resource's plural label by default. */
  label?: string
  tone?: (row: T) => Tone
  startHour?: number
  endHour?: number
  slotMinutes?: number
  /** The clock instants are read on; the DataLayer's, else the browser's. */
  timeZone?: string
  isSlotDisabled?: (slot: DayScheduleSlot) => boolean
  className?: string
}

const isTimeOfDay = (value: unknown): value is TimeOfDay =>
  typeof value === "string" || typeof value === "number" || value instanceof Date

const keyOf = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : undefined)

/**
 * A resource's records of one day on a `DaySchedule`, by their start and end fields and side by side by a column
 * field (a room, a person). A press on a free slot opens the resource's create form with that slot's start, end and
 * column; a press on a booking opens its edit form. Saving refreshes the day.
 */
function ResourceSchedule<T, Id, F, Create = Partial<T>>({
  resource: resourceProp,
  day: dayProp,
  defaultDay,
  onDayChange,
  start,
  end,
  column,
  columns,
  filter,
  defaults,
  onOpen,
  label,
  tone,
  startHour,
  endHour,
  slotMinutes,
  timeZone: timeZoneProp,
  isSlotDisabled,
  className,
}: ResourceScheduleProps<T, Id, F, Create>) {
  const { labels, localeCode, session, resource, timeZone: layerZone } = useResourceLayer(resourceProp)
  const scheduleLabels = useLabels(scheduleLabelsOf, resourceProp)
  const [ownDay, setOwnDay] = useState(defaultDay)
  const day = dayProp ?? ownDay ?? defaultDay
  const moves = dayProp === undefined || onDayChange !== undefined
  const timeZone = timeZoneProp ?? layerZone
  const rows: Resource<T, Id, F> = resource
  const read = useResourceOptions(rows, {
    filter: filter?.(day) ?? resource.filterOf({ [start]: { from: day, to: day } }),
  })
  const [creating, setCreating] = useState<DayScheduleSlot | null>(null)
  const [editing, setEditing] = useState<T | null>(null)
  const fields = resource.formFields(FormStage.create)
  const kindOf = (key: string) => fields.find((field) => field.key === key)
  const canCreate = resource.check(ResourceAction.create, undefined, { session }).kind === DecisionKind.allowed

  const byId = new Map(read.rows.map((row) => [resource.idKey(resource.idOf(row)), row]))
  const bookings: DayScheduleBooking[] = read.rows.flatMap((row) => {
    const from = valueAt(row, start)
    const to = valueAt(row, end)
    if (!isTimeOfDay(from) || !isTimeOfDay(to)) return []
    const toneOf = tone?.(row)
    const where = column === undefined ? undefined : keyOf(valueAt(row, column))
    return [
      {
        id: resource.idKey(resource.idOf(row)),
        title: resource.title(row),
        start: from,
        end: to,
        ...(where === undefined ? {} : { column: where }),
        ...(toneOf === undefined ? {} : { tone: toneOf }),
      },
    ]
  })

  const timeValue = (key: string, minutes: number) =>
    kindOf(key)?.kind === FieldKind.time ? timeText(minutes) : instantOf(day, minutes, timeZone)
  const columnValue = (key: string): unknown => {
    const field = column === undefined ? undefined : kindOf(column)
    if (field?.resource) {
      const id: unknown = field.resource().parseId(key)
      return id
    }
    return field?.kind === FieldKind.number ? Number(key) : key
  }
  const defaultsOf = (slot: DayScheduleSlot): Partial<T> | Partial<Create> =>
    defaults?.(slot) ??
    rows.inputOf({
      [start]: timeValue(start, slot.start),
      [end]: timeValue(end, slot.end),
      ...(column === undefined || slot.column === undefined ? {} : { [column]: columnValue(slot.column) }),
    })

  return (
    <div data-slot="resource-schedule" className={cn("flex min-w-0 flex-col gap-items", className)}>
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
      <DaySchedule
        label={label ?? resource.label(2)}
        day={day}
        onDayChange={
          moves
            ? (next) => {
                setOwnDay(next)
                onDayChange?.(next)
              }
            : undefined
        }
        bookings={bookings}
        columns={columns?.map((option) => ({ id: option.value, label: option.label }))}
        startHour={startHour}
        endHour={endHour}
        slotMinutes={slotMinutes}
        timeZone={timeZone}
        locale={localeCode}
        isSlotDisabled={read.isLoading ? () => true : isSlotDisabled}
        labels={scheduleLabels}
        aria-busy={read.isLoading || undefined}
        onCreate={
          canCreate
            ? (slot) => {
                setCreating(slot)
              }
            : undefined
        }
        onOpen={(booking) => {
          const row = byId.get(booking.id)
          if (row === undefined) return
          if (onOpen) onOpen(row)
          else setEditing(row)
        }}
      />
      {creating ? (
        <ResourceForm
          resource={resource}
          mode={ResourceFormMode.dialog}
          open
          draft={false}
          defaults={defaultsOf(creating)}
          onSaved={() => {
            setCreating(null)
          }}
          onOpenChange={(open) => {
            if (!open) setCreating(null)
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

export { ResourceSchedule }
export type { ResourceScheduleProps }
