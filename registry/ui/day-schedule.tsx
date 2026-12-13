"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useId, type ComponentProps, type ReactNode } from "react"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { dayScheduleLabels, type DayScheduleLabels } from "@/components/ui/day-schedule-labels"
import { cellName, ScheduleGrid, type DayScheduleHandle, type RenderBooking } from "@/components/ui/day-schedule-grid"
import {
  layoutDay,
  type DayScheduleBooking,
  type DayScheduleColumn,
  type DayScheduleSlot,
} from "@/components/ui/day-schedule-layout"
import { daySchedule, type DayScheduleOptions } from "@/components/ui/day-schedule-primitive"
import { formatDay, type PlainDay } from "@/components/ui/day-schedule-time"
import { cn } from "@/lib/utils"

type DayScheduleProps = Omit<ComponentProps<"div">, "children" | "defaultValue" | "onChange"> & {
  /** Names the schedule, like "Bookings". */
  label: string
  day: PlainDay
  /** Shows the previous and next day buttons; the app reads the bookings of the day it gets. */
  onDayChange?: DayScheduleOptions["onDayChange"]
  bookings?: readonly DayScheduleBooking[]
  /** Rooms, people or other resources, side by side; one column without them. */
  columns?: readonly DayScheduleColumn[]
  /** The first hour shown, 8 by default. */
  startHour?: number
  /** The hour the day shown ends, 18 by default. */
  endHour?: number
  slotMinutes?: number
  /** The clock bookings given as instants are read on; the runtime's without it. */
  timeZone?: string
  /** For times and the day's name; pass it when the page renders on a server too. */
  locale?: string
  /** How the day's name is written. */
  dayFormat?: Intl.DateTimeFormatOptions
  value?: string | null
  defaultValue?: string | null
  onValueChange?: DayScheduleOptions["onValueChange"]
  /** A press on a free slot: create a booking there. Without it, a press only selects the slot. */
  onCreate?: DayScheduleOptions["onCreate"]
  /** A press on a booking. */
  onOpen?: DayScheduleOptions["onOpen"]
  /** A free slot no one may take, like one in the past. */
  isSlotDisabled?: (slot: DayScheduleSlot) => boolean
  /** What a booking shows; its title and times by default. */
  renderBooking?: RenderBooking
  /** More controls beside the day's name, like a Today button. */
  toolbar?: ReactNode
  labels?: Partial<DayScheduleLabels>
}

/**
 * One day as rows of time slots, with bookings placed by their start and end, side by side by column (a room, a
 * person) and lane where they overlap. A press on a free slot selects it and calls `onCreate`; on a booking,
 * `onOpen`. Agents select slots, create and open bookings, and move between days.
 */
function DaySchedule({
  label,
  day,
  onDayChange,
  bookings,
  columns,
  startHour = 8,
  endHour = 18,
  slotMinutes = 30,
  timeZone,
  locale,
  dayFormat,
  value,
  defaultValue,
  onValueChange,
  onCreate,
  onOpen,
  isSlotDisabled,
  renderBooking,
  toolbar,
  labels: labelsProp,
  className,
  ...props
}: DayScheduleProps) {
  const labels = { ...dayScheduleLabels, ...labelsProp }
  const headingId = useId()
  const layout = layoutDay({ day, startHour, endHour, slotMinutes, columns, bookings, timeZone, isSlotDisabled })
  const handle = usePrimitive(daySchedule, {
    day,
    onDayChange,
    value,
    defaultValue,
    onValueChange,
    layout,
    cellLabel: (cell) => cellName(cell, { labels, locale, layout }),
    onCreate,
    onOpen,
  })
  const header = (
    <div data-slot="day-schedule-header" className="flex items-center gap-inline">
      {onDayChange ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.previousDay}
          onClick={(event) => handle.api.previousDay(event.nativeEvent)}
        >
          <ChevronLeftIcon className="rtl:rotate-180" />
        </Button>
      ) : null}
      <p id={headingId} aria-live="polite" className="min-w-0 flex-1 truncate text-title-sm tracking-tight">
        {formatDay(day, locale, dayFormat)}
      </p>
      {toolbar}
      {onDayChange ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.nextDay}
          onClick={(event) => handle.api.nextDay(event.nativeEvent)}
        >
          <ChevronRightIcon className="rtl:rotate-180" />
        </Button>
      ) : null}
    </div>
  )
  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": label,
      className: cn("flex min-w-0 flex-col gap-items", className),
      children: (
        <>
          {header}
          <ScheduleGrid
            handle={handle}
            layout={layout}
            labels={labels}
            locale={locale}
            headingId={headingId}
            creates={onCreate !== undefined}
            opens={onOpen !== undefined}
            renderBooking={renderBooking}
          />
        </>
      ),
    },
  )
}

export { DaySchedule }
export type {
  DayScheduleBooking,
  DayScheduleColumn,
  DayScheduleHandle,
  DayScheduleLabels,
  DayScheduleProps,
  DayScheduleSlot,
}
