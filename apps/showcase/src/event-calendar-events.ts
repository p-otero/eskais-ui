import type { CalendarEvent } from "@/components/ui/event-calendar"

const timeZone = "Europe/Madrid"

const standUps: CalendarEvent[] = ["01", "08", "14", "15", "16", "18", "22", "29"].map((day) => ({
  id: `stand-up-${day}`,
  title: "Stand-up",
  start: `2026-12-${day}T09:00`,
  end: `2026-12-${day}T09:30`,
  repeats: true,
}))

const bakery: CalendarEvent[] = [
  { id: "interview", title: "Interview", start: "2026-12-03T11:30", end: "2026-12-03T12:30", tone: "violet" },
  { id: "fair", title: "Trade fair", start: "2026-12-08", end: "2026-12-10", tone: "warning" },
  { id: "supplier-call", title: "Supplier call", start: "2026-12-10T10:00", end: "2026-12-10T11:00", tone: "success" },
  { id: "count-10", title: "Stock count", start: "2026-12-10T16:00", end: "2026-12-10T18:00", tone: "warning" },
  { id: "roadmap", title: "Roadmap", start: "2026-12-14T11:00", end: "2026-12-14T12:30", tone: "violet" },
  { id: "lunch", title: "Lunch with Kestrel", start: "2026-12-15T12:00", end: "2026-12-15T13:00", tone: "success" },
  { id: "design", title: "Design review", start: "2026-12-16T10:00", end: "2026-12-16T11:30", tone: "violet" },
  {
    id: "supplier",
    title: "Supplier call",
    start: "2026-12-16T10:15",
    end: "2026-12-16T11:15",
    tone: "success",
    timeZone,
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
  { id: "dinner", title: "Team dinner", start: "2026-12-18T20:00", end: "2026-12-18T22:30", tone: "violet" },
  { id: "holidays", title: "Closed for the holidays", start: "2026-12-24", end: "2027-01-02", tone: "destructive" },
]

const jobs = [
  "Oven check",
  "Menu tasting",
  "Van inspection",
  "Photo session",
  "Hiring call",
  "Window display",
  "Flour delivery",
  "Allergen labels",
  "Till training",
  "Christmas orders",
  "Landlord visit",
  "Coffee supplier",
]
const tones = ["info", "success", "violet", "warning", "neutral"] as const

/** A day when everything happens at once. */
const crowd: CalendarEvent[] = jobs.map((title, at) => {
  const minutes = 10 * 60 + (at % 6) * 15
  const start = `2026-12-16T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
  const end = `2026-12-16T${String(Math.floor(minutes / 60) + 1).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
  return { id: `crowd-${String(at)}`, title, start, end, tone: tones[at % tones.length]! }
})

const calendarEvents = [...standUps, ...bakery]

export { calendarEvents, crowd, timeZone }
