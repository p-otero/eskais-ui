import { EventCalendar, type CalendarEvent } from "@/components/ui/event-calendar"
import type { CalendarView } from "@/components/ui/event-calendar-period"

const titles = ["Stand-up", "Design review", "Supplier call", "Deliveries", "Interview", "Workshop", "Retro", "Lunch"]
const tones = ["info", "success", "violet", "warning", "neutral"] as const
const twoDigits = (value: number) => String(value).padStart(2, "0")

const events: CalendarEvent[] = Array.from({ length: 2000 }, (_, at) => {
  const day = new Date(Date.UTC(2026, 10, 2 + (at % 90)))
  const minutes = 7 * 60 + ((at * 37) % (12 * 4)) * 15
  const date = day.toISOString().slice(0, 10)
  const length = 30 + (at % 4) * 30
  const wall = (total: number) => `${date}T${twoDigits(Math.floor(total / 60))}:${twoDigits(total % 60)}`
  return {
    id: `event-${String(at)}`,
    title: titles[at % titles.length]!,
    start: wall(minutes),
    end: wall(Math.min(minutes + length, 23 * 60 + 45)),
    tone: tones[at % tones.length]!,
  }
})

function EventCalendarScenario({ view }: { view: typeof CalendarView.week | typeof CalendarView.month }) {
  return (
    <EventCalendar
      label="Bakery"
      events={events}
      timeZone="Europe/Madrid"
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView={view}
      now="2026-12-16T10:42:00Z"
      onEventChange={() => undefined}
    />
  )
}

export { EventCalendarScenario }
