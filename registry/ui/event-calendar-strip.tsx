import { usePart } from "@ui-sdk/react/primitive"
import { memo } from "react"

import { plainDay, type ZoneDay } from "@/components/ui/event-calendar-clock"
import { CalendarView } from "@/components/ui/event-calendar-period"
import { dayNumberClassName, pickedNumberClassName } from "@/components/ui/event-calendar-month"
import type { CalendarScope } from "@/components/ui/use-event-calendar-state"
import { cssVars } from "@/lib/utils"

type DaysProps = CalendarScope & { days: readonly ZoneDay[]; today: number | null }

/** The days over their hours; pressing one opens it, where the calendar offers a day's view. */
const CalendarDayNames = memo(function CalendarDayNames({ days, today, handle, model }: DaysProps) {
  const { text, views } = model
  const opens = days.length > 1 && views.includes(CalendarView.day)
  return (
    <div
      data-slot="event-calendar-day-names"
      aria-hidden="true"
      className="flex border-b border-border ps-(--calendar-gutter)"
    >
      {days.map(({ day }) => (
        <span
          key={day}
          className="flex min-w-0 flex-1 items-center gap-inline py-inline ps-inline text-caption text-muted-foreground"
        >
          <span className="truncate">{text.weekday(day, "short")}</span>
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- a pointer's shortcut: Enter on a day of the month, the view switch and agents' goTo do the same */}
          <span
            onClick={
              opens
                ? (event) => {
                    handle.api.showDay(plainDay(day), event.nativeEvent)
                  }
                : undefined
            }
            className={`text-foreground ${dayNumberClassName(day === today)} ${opens ? "cursor-pointer" : ""} ${opens && day !== today ? "hover:bg-accent" : ""}`}
          >
            {text.dayOfMonth(day)}
          </span>
        </span>
      ))}
    </div>
  )
})

type StripDayProps = CalendarScope & { day: number; isToday: boolean }

function StripDay({ handle, model: { text }, day, isToday }: StripDayProps) {
  const letter = text.weekday(day, "narrow")
  return usePart(
    handle,
    "day",
    { value: plainDay(day), picks: true },
    {
      "aria-label": text.dayLong(day),
      "aria-current": isToday ? "date" : undefined,
      className:
        "group/day flex min-h-(--control-height-touch) min-w-0 flex-1 cursor-pointer flex-col items-center gap-px rounded-control py-inset-chip text-caption text-muted-foreground outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      children: (
        <>
          {/* Spec: the letter is drawn, not text, since the day's name says it whole (WCAG 2.5.3). */}
          <span style={cssVars({ "--weekday": JSON.stringify(letter) })} className="before:content-(--weekday)" />
          <span className={`text-foreground ${pickedNumberClassName(isToday)}`}>{text.dayOfMonth(day)}</span>
        </>
      ),
    },
  )
}

/** A phone's week: its days in a row, and the hours below show the one pressed. */
const CalendarDayStrip = memo(function CalendarDayStrip({
  days,
  today,
  label,
  ...scope
}: DaysProps & { label: string }) {
  return (
    <div role="grid" aria-label={label} className="border-b border-border px-inline">
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow */}
      <div role="row" className="flex">
        {days.map(({ day }) => (
          <StripDay key={day} {...scope} day={day} isToday={day === today} />
        ))}
      </div>
    </div>
  )
})

export { CalendarDayNames, CalendarDayStrip }
