import { useState } from "react"

import { DaySchedule, type DayScheduleBooking } from "@/components/ui/day-schedule"

const rooms = [
  { id: "atlas", label: "Atlas" },
  { id: "borealis", label: "Borealis" },
]

const seed: Record<string, DayScheduleBooking[]> = {
  "2026-12-10": [
    { id: "standup", title: "Stand-up", start: "09:00", end: "09:30", column: "atlas" },
    { id: "design", title: "Design review", start: "10:00", end: "11:30", column: "atlas", tone: "violet" },
    { id: "pairing", title: "Pairing", start: "10:30", end: "12:00", column: "atlas", tone: "success" },
    { id: "interview", title: "Interview", start: "09:30", end: "10:30", column: "borealis", tone: "warning" },
  ],
}

export default function DayScheduleDemo() {
  const [day, setDay] = useState("2026-12-10")
  const [bookings, setBookings] = useState(seed)
  return (
    <DaySchedule
      label="Room bookings"
      day={day}
      onDayChange={setDay}
      columns={rooms}
      bookings={bookings[day] ?? []}
      startHour={9}
      endHour={13}
      locale="en-US"
      className="w-full max-w-xl"
      onCreate={(slot) => {
        const booking: DayScheduleBooking = {
          id: `${slot.day} ${slot.key}`,
          title: "New booking",
          start: slot.start,
          end: slot.end,
          ...(slot.column === undefined ? {} : { column: slot.column }),
        }
        setBookings((all) => ({ ...all, [slot.day]: [...(all[slot.day] ?? []), booking] }))
      }}
    />
  )
}
