import { useState } from "react"

import { applySeriesChange, type CalendarEvent, type CalendarView, EventCalendar } from "@/components/ui/event-calendar"
import { RecurrenceRuleField } from "@/components/ui/recurrence-field"
import { cn } from "@/lib/utils"

const timeZone = "Europe/Madrid"

const series: CalendarEvent[] = [
  {
    id: "planning",
    title: "Planning",
    start: "2026-12-15T09:00",
    end: "2026-12-15T10:00",
    timeZone,
    tone: "violet",
    recurrence: ["RRULE:FREQ=WEEKLY;BYMONTH=1,2,3,4,5,6,7,9,10,11,12;BYDAY=TU"],
  },
  {
    id: "stand-up",
    title: "Stand-up",
    start: "2026-12-14T09:30",
    end: "2026-12-14T09:45",
    timeZone,
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "EXDATE;TZID=Europe/Madrid:20261218T093000"],
  },
  {
    id: "one-to-one",
    title: "One to one",
    start: "2026-12-14T16:00",
    end: "2026-12-14T16:30",
    timeZone,
    tone: "success",
    recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630T215959Z;BYDAY=MO,TH"],
  },
  {
    id: "payroll",
    title: "Payroll",
    start: "2026-12-31",
    end: "2026-12-31",
    tone: "warning",
    recurrence: ["RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"],
  },
  { id: "launch", title: "Launch", start: "2026-12-17T11:00", end: "2026-12-17T12:00", timeZone },
]

type RecurrenceDemoProps = {
  defaultView?: CalendarView
  locale?: string
  /** The page's height for the calendar, in a check; a card's otherwise. */
  fill?: boolean
}

/** A series' rule in the field, and the calendar that shows it: each change of one shows in the other. */
export function RecurrenceDemo({ defaultView = "week", locale = "en-GB", fill = false }: RecurrenceDemoProps) {
  const [events, setEvents] = useState<readonly CalendarEvent[]>(series)
  const planning = events.find((event) => event.id === "planning")
  return (
    <div className={cn("flex w-full flex-col gap-section lg:flex-row lg:items-start", fill && "min-h-0 flex-1")}>
      {planning && (
        <RecurrenceRuleField
          aria-label="Planning repeats"
          className="shrink-0 lg:w-88"
          start={typeof planning.start === "string" ? planning.start : "2026-12-15T09:00"}
          timeZone={timeZone}
          locale={locale}
          value={planning.recurrence ?? []}
          onValueChange={(recurrence) => {
            setEvents((list) => list.map((event) => (event.id === "planning" ? { ...event, recurrence } : event)))
          }}
        />
      )}
      <EventCalendar
        label="Team"
        events={events}
        timeZone={timeZone}
        locale={locale}
        defaultDate="2026-12-16"
        defaultView={defaultView}
        now="2026-12-16T10:42:00Z"
        className={cn("min-w-0 flex-1", fill ? "h-auto min-h-0" : "h-176")}
        onEventChange={({ event, start, end }) => {
          setEvents((list) => list.map((item) => (item.id === event.id ? { ...item, start, end } : item)))
        }}
        onSeriesChange={(change) => {
          setEvents((list) => applySeriesChange(list, change))
        }}
        onRemove={(event) => {
          setEvents((list) => list.filter(({ id }) => id !== event.id))
        }}
      />
      <output hidden data-testid="events">
        {JSON.stringify(events)}
      </output>
    </div>
  )
}
