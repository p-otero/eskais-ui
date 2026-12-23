import { defineResource, memoryService } from "@eskais/app-sdk"
import { z } from "zod"

import { datetime, number, recurrence, text } from "@/components/ui/fields"
import { ResourceCalendar } from "@/components/ui/resource-calendar"

import { Backoffice } from "./app-sdk-backoffice"

const meeting = z.object({
  id: z.number(),
  title: z.string().min(1),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  repeat: z
    .object({
      frequency: z.enum(["daily", "weekly"]),
      interval: z.number().optional(),
      until: z.string().optional(),
      count: z.number().optional(),
    })
    .optional(),
})

const meetings = defineResource<z.infer<typeof meeting>>()("docs-calendar-meetings", {
  one: "Meeting",
  other: "Meetings",
  schema: meeting,
  service: memoryService(meeting, {
    rows: [
      {
        id: 1,
        title: "Stand-up",
        startsAt: "2026-12-14T08:00:00.000Z",
        endsAt: "2026-12-14T08:15:00.000Z",
        repeat: { frequency: "daily", count: 5 },
      },
      { id: 2, title: "Design review", startsAt: "2026-12-15T09:00:00.000Z", endsAt: "2026-12-15T10:30:00.000Z" },
      { id: 3, title: "Supplier call", startsAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T13:00:00.000Z" },
      { id: 4, title: "Retro", startsAt: "2026-12-17T15:00:00.000Z", endsAt: "2026-12-17T16:00:00.000Z" },
    ],
  }),
  title: (row) => row.title,
  fields: {
    id: number(),
    title: text({ label: "Title", required: true }),
    startsAt: datetime({ label: "Starts", required: true }),
    endsAt: datetime({ label: "Ends", required: true }),
    repeat: recurrence({ label: "Repeats", column: false, series: { start: "startsAt" } }),
  },
})

export default function ResourceCalendarDemo() {
  return (
    <Backoffice>
      {() => (
        <ResourceCalendar
          resource={meetings}
          start="startsAt"
          end="endsAt"
          defaultDate="2026-12-16"
          timeZone="Europe/Madrid"
          className="h-160 w-full"
        />
      )}
    </Backoffice>
  )
}
