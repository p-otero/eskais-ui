import { defineResource, memoryService } from "@eskais/app-sdk"
import { useResourceOptions } from "@eskais/app-sdk/react"
import { useState } from "react"
import { z } from "zod"

import { ResourceSchedule } from "@/components/ui/resource-schedule"

import { Backoffice } from "./app-sdk-backoffice"

const place = z.object({ id: z.number(), name: z.string().meta({ title: "Name" }) })

const places = defineResource<z.infer<typeof place>>()({
  key: "docs-schedule-places",
  label: { one: "Room", other: "Rooms" },
  schema: place,
  service: memoryService(place, {
    rows: [
      { id: 1, name: "Atlas" },
      { id: 2, name: "Borealis" },
    ],
  }),
  title: (row) => row.name,
})

const booking = z.object({
  id: z.number(),
  title: z.string().min(1).meta({ title: "Title" }),
  placeId: z.number().meta({ title: "Room" }),
  startsAt: z.iso.datetime().meta({ title: "Starts" }),
  endsAt: z.iso.datetime().meta({ title: "Ends" }),
})

const bookings = defineResource<z.infer<typeof booking>>()({
  key: "docs-schedule-bookings",
  label: { one: "Booking", other: "Bookings" },
  schema: booking,
  service: memoryService(booking, {
    rows: [
      {
        id: 1,
        title: "Stand-up",
        placeId: 1,
        startsAt: "2026-12-10T09:00:00.000Z",
        endsAt: "2026-12-10T09:30:00.000Z",
      },
      {
        id: 2,
        title: "Interview",
        placeId: 2,
        startsAt: "2026-12-10T10:00:00.000Z",
        endsAt: "2026-12-10T11:00:00.000Z",
      },
    ],
  }),
  title: (row) => row.title,
  fields: [{ key: "title" }, { key: "placeId", resource: () => places }, { key: "startsAt" }, { key: "endsAt" }],
})

function Schedule() {
  const [day, setDay] = useState("2026-12-10")
  const rooms = useResourceOptions(places)
  return (
    <ResourceSchedule
      resource={bookings}
      day={day}
      onDayChange={setDay}
      start="startsAt"
      end="endsAt"
      column="placeId"
      columns={rooms.options}
      startHour={9}
      endHour={13}
      timeZone="UTC"
      className="w-full max-w-xl"
    />
  )
}

export default function ResourceScheduleDemo() {
  return <Backoffice>{() => <Schedule />}</Backoffice>
}
