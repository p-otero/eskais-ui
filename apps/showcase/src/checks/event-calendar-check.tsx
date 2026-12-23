import { useState } from "react"

import { CalendarView, EventCalendar, type CalendarEvent } from "@/components/ui/event-calendar"
import { calendarEvents, crowd, timeZone } from "../event-calendar-events"

const params = new URLSearchParams(location.search)
const view = Object.values(CalendarView).find((name) => name === params.get("view")) ?? CalendarView.month
const locale = params.get("locale") ?? "en-GB"
const dir = params.get("dir") ?? undefined
const seed = params.has("crowd") ? [...calendarEvents, ...crowd] : calendarEvents

const refusesSaves = params.has("offline")
const fails = async () => {
  await new Promise((resolve) => setTimeout(resolve, 150))
  throw new Error("the server didn't answer")
}

/** Every state of the calendar in one page: its view, zone, language and crowd come from the address. */
function EventCalendarCheck() {
  const [events, setEvents] = useState<readonly CalendarEvent[]>(seed)
  return (
    <main dir={dir} className="flex h-dvh flex-col bg-background p-inset-surface">
      <EventCalendar
        label="Bakery"
        events={events}
        defaultDate={params.get("date") ?? "2026-12-16"}
        defaultView={view}
        timeZone={params.get("zone") ?? timeZone}
        locale={locale}
        now="2026-12-16T10:42:00Z"
        className="h-auto flex-1"
        allow={({ event, start }) =>
          event?.id === "deliveries" && start >= "2026-12-18" ? "the van is booked until Thursday" : true
        }
        onEventChange={({ event, start, end }) => {
          if (refusesSaves) return fails()
          setEvents((list) => list.map((item) => (item.id === event.id ? { ...item, start, end } : item)))
          return undefined
        }}
        onCreate={(draft) => {
          setEvents((list) => [...list, { ...draft, id: `added-${String(list.length)}` }])
        }}
        onCompose={() => {}}
        onRemove={(event) => {
          setEvents((list) => list.filter(({ id }) => id !== event.id))
        }}
        onRestore={(event) => {
          setEvents((list) => [...list, event])
        }}
      />
      <output hidden data-testid="events">
        {JSON.stringify(events)}
      </output>
    </main>
  )
}

export { EventCalendarCheck }
