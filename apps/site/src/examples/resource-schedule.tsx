import { defineResource, memoryService } from "@eskais/app-sdk"
import { useResourceOptions } from "@eskais/app-sdk/react"

import { datetime, number, relation, text } from "@/components/ui/fields"
import { ResourceSchedule } from "@/components/ui/resource-schedule"

import { Backoffice } from "./app-sdk-backoffice"

const placeFields = {
  id: number(),
  name: text({ label: "Name" }),
}

const places = defineResource("docs-schedule-places", {
  one: "Room",
  other: "Rooms",
  service: memoryService({
    rows: [
      { id: 1, name: "Atlas" },
      { id: 2, name: "Borealis" },
    ],
  }),
  title: (row) => row.name,
  fields: placeFields,
})

const bookingFields = {
  id: number(),
  title: text({ label: "Title", required: true }),
  placeId: relation(() => places, { label: "Room", required: true, show: "name", load: true }),
  startsAt: datetime({ label: "Starts", required: true }),
  endsAt: datetime({ label: "Ends", required: true }),
}

const bookings = defineResource("docs-schedule-bookings", {
  one: "Booking",
  other: "Bookings",
  service: memoryService({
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
  fields: bookingFields,
})

function Schedule() {
  const rooms = useResourceOptions(places)
  return (
    <ResourceSchedule
      resource={bookings}
      defaultDay="2026-12-10"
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
