import { useState } from "react"

import { EventCalendar, type CalendarEvent } from "@/components/ui/event-calendar"
import { calendarEvents, crowd, timeZone } from "../event-calendar-events"

const seed = [...calendarEvents, ...crowd]

export function EventCalendarDemo() {
  const [events, setEvents] = useState<readonly CalendarEvent[]>(seed)
  return (
    <EventCalendar
      label="Bakery"
      events={events}
      timeZone={timeZone}
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView="week"
      className="w-full"
      allow={({ event, start }) =>
        event?.id === "deliveries" && start >= "2026-12-18" ? "the van is booked until Thursday" : true
      }
      onEventChange={({ event, start, end }) => {
        setEvents((list) => list.map((item) => (item.id === event.id ? { ...item, start, end } : item)))
      }}
      onCreate={(draft) => {
        setEvents((list) => [...list, { ...draft, id: `added-${String(list.length)}` }])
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
