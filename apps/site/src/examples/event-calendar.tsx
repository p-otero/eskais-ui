import { useState } from "react"

import { applySeriesChange, EventCalendar, type CalendarEvent } from "@/components/ui/event-calendar"

const timeZone = "Europe/Madrid"

const standUp: CalendarEvent = {
  id: "stand-up",
  title: "Stand-up",
  start: "2026-12-14T09:00",
  end: "2026-12-14T09:30",
  timeZone,
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
}

const seed: CalendarEvent[] = [
  standUp,
  { id: "fair", title: "Trade fair", start: "2026-12-08", end: "2026-12-10", tone: "warning" },
  { id: "roadmap", title: "Roadmap", start: "2026-12-14T11:00", end: "2026-12-14T12:30", tone: "violet" },
  { id: "lunch", title: "Lunch with Kestrel", start: "2026-12-15T12:00", end: "2026-12-15T13:00", tone: "success" },
  { id: "design", title: "Design review", start: "2026-12-16T10:00", end: "2026-12-16T11:30", tone: "violet" },
  {
    id: "supplier",
    title: "Supplier call",
    start: "2026-12-16T10:15",
    end: "2026-12-16T11:15",
    tone: "success",
    description: "Flour prices for January",
  },
  { id: "deliveries", title: "Deliveries", start: "2026-12-16T13:00", end: "2026-12-16T14:00", tone: "warning" },
  {
    id: "payroll",
    title: "Payroll",
    start: "2026-12-16T15:30",
    end: "2026-12-16T16:30",
    tone: "success",
    locked: true,
  },
  { id: "retro", title: "Retro", start: "2026-12-16T17:00", end: "2026-12-16T18:00" },
  { id: "count", title: "Stock count", start: "2026-12-17T10:00", end: "2026-12-17T12:00", tone: "warning" },
  { id: "workshop", title: "Workshop", start: "2026-12-18T14:00", end: "2026-12-18T16:00", tone: "violet" },
  { id: "holidays", title: "Closed for the holidays", start: "2026-12-24", end: "2027-01-02", tone: "destructive" },
]

export default function EventCalendarDemo() {
  const [events, setEvents] = useState(seed)
  return (
    <EventCalendar
      label="Bakery"
      events={events}
      timeZone={timeZone}
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView="week"
      now="2026-12-16T10:42:00Z"
      className="h-160 w-full"
      onEventChange={({ event, start, end }) => {
        setEvents((list) => list.map((item) => (item.id === event.id ? { ...item, start, end } : item)))
      }}
      onSeriesChange={(change) => {
        setEvents((list) => applySeriesChange(list, change))
      }}
      onCreate={(draft) => {
        setEvents((list) => [...list, { ...draft, id: `event-${String(list.length)}` }])
      }}
      onRemove={(event) => {
        setEvents((list) => list.filter(({ id }) => id !== event.id))
      }}
      onRestore={(event) => {
        setEvents((list) => [...list, event])
      }}
    />
  )
}
