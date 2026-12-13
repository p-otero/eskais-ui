import { useState } from "react"

import { Button } from "@/components/ui/button"
import { DaySchedule, type DayScheduleBooking } from "@/components/ui/day-schedule"
import { addDays, timeText } from "@/components/ui/day-schedule-time"

const firstDay = "2026-12-10"

const rooms = [
  { id: "atlas", label: "Atlas" },
  { id: "borealis", label: "Borealis" },
  { id: "cygnus", label: "Cygnus" },
]

const seed: Record<string, DayScheduleBooking[]> = {
  [firstDay]: [
    { id: "standup", title: "Stand-up", start: "09:00", end: "09:30", column: "atlas" },
    { id: "design", title: "Design review", start: "10:00", end: "11:30", column: "atlas", tone: "violet" },
    { id: "pairing", title: "Pairing", start: "10:30", end: "12:00", column: "atlas", tone: "success" },
    { id: "interview", title: "Interview", start: "09:30", end: "10:30", column: "borealis", tone: "warning" },
    { id: "planning", title: "Sprint planning", start: "13:00", end: "14:30", column: "cygnus" },
  ],
  [addDays(firstDay, 1)]: [{ id: "retro", title: "Retro", start: "15:00", end: "16:00", column: "borealis" }],
}

function DayScheduleDemo() {
  const [day, setDay] = useState(firstDay)
  const [bookings, setBookings] = useState(seed)
  const [opened, setOpened] = useState("")
  return (
    <div className="flex w-full max-w-3xl flex-col gap-items">
      <DaySchedule
        label="Room bookings"
        day={day}
        onDayChange={setDay}
        columns={rooms}
        bookings={bookings[day] ?? []}
        startHour={8}
        endHour={17}
        locale="en-US"
        isSlotDisabled={(slot) => slot.day === firstDay && slot.start < 9 * 60}
        toolbar={
          <Button variant="outline" size="sm" onClick={() => setDay(firstDay)}>
            First day
          </Button>
        }
        onCreate={(slot) => {
          const booking: DayScheduleBooking = {
            id: `${slot.day}-${slot.key}`,
            title: "New booking",
            start: slot.start,
            end: slot.end,
            ...(slot.column === undefined ? {} : { column: slot.column }),
          }
          setBookings((all) => ({ ...all, [slot.day]: [...(all[slot.day] ?? []), booking] }))
          setOpened(`Booked ${timeText(slot.start)} in ${slot.column ?? "the room"}.`)
        }}
        onOpen={(booking) => setOpened(`Opened ${booking.title}.`)}
      />
      <p className="min-h-lh text-body-sm text-muted-foreground" aria-live="polite">
        {opened}
      </p>
    </div>
  )
}

export { DayScheduleDemo }
