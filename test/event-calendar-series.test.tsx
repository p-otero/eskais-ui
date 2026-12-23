import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { afterEach, expect, test } from "vitest"

import {
  applySeriesChange,
  EventCalendar,
  type CalendarEvent,
  type CalendarSeriesChange,
} from "@/components/ui/event-calendar"

const standUp: CalendarEvent = {
  id: "standup",
  title: "Stand-up",
  start: "2026-12-07T09:00",
  end: "2026-12-07T09:15",
  timeZone: "Europe/Madrid",
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"],
}
const review: CalendarEvent = { id: "review", title: "Review", start: "2026-12-16T12:00", end: "2026-12-16T13:00" }

let approve = false
let cancels = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })
const changes: CalendarSeriesChange[] = []

afterEach(() => {
  approve = false
  cancels = false
  changes.length = 0
})

const office = [standUp, review]
const removeAll = () =>
  act(() => agent.act({ steps: [{ ref: "Office", action: "remove", args: ["standup@20261216T0900", "all"] }] }))

function Office({ seed = office }: { seed?: CalendarEvent[] }) {
  const [events, setEvents] = useState<readonly CalendarEvent[]>(seed)
  return (
    <>
      <EventCalendar
        label="Office"
        events={events}
        timeZone="Europe/Madrid"
        locale="en-GB"
        defaultDate="2026-12-16"
        defaultView="week"
        now="2026-12-16T08:00:00Z"
        onEventChange={(change) => {
          setEvents((list) => list.map((event) => (event.id === change.event.id ? { ...event, ...change } : event)))
        }}
        onRemove={(event) => {
          setEvents((list) => list.filter(({ id }) => id !== event.id))
        }}
        onSeriesChange={(change, details) => {
          if (cancels) {
            details.cancel()
            return
          }
          changes.push(change)
          setEvents((list) => applySeriesChange(list, change))
        }}
      />
      <output data-testid="events">{JSON.stringify(events)}</output>
    </>
  )
}

const saved = (): CalendarEvent[] => {
  const parsed: unknown = JSON.parse(screen.getByTestId("events").textContent || "[]")
  return Array.isArray(parsed) ? parsed.filter((event): event is CalendarEvent => typeof event === "object") : []
}
const byId = (id: string) => saved().find((event) => event.id === id)
const named = (name: RegExp) => screen.queryAllByRole("button", { name })
const shown = (name: RegExp) => screen.queryAllByRole("button", { name, hidden: true })
const step = (action: string, ...args: unknown[]) => act(() => agent.act({ steps: [{ ref: "Office", action, args }] }))

test("shows the dates of a series in the days on screen, each its own event with a repeat mark", () => {
  render(<Office />)
  expect(named(/^Stand-up, 9:00 to .*, Monday 14 December/)).toHaveLength(1)
  expect(named(/^Stand-up, 9:00 to .*, Wednesday 16 December/)).toHaveLength(1)
  expect(named(/^Stand-up, /)).toHaveLength(2)
})

test("an agent that moves a date of a series without a scope fails and says which scopes there are", async () => {
  render(<Office />)
  const result = await step("move", "standup@20261216T0900", "2026-12-16T10:00")
  expect(result.ok).toBe(false)
  expect(result.error?.message).toMatch(/repeats; pass which dates it reaches: single, following or all/)
  expect(byId("standup")?.recurrence).toEqual(standUp.recurrence)
  const wrong = await step("move", "standup@20261216T0900", "2026-12-16T10:00", "some")
  expect(wrong.error?.message).toMatch(/single, following, all, not "some"/)
})

test("single skips the date in the series and adds it on its own, and undo puts the series back", async () => {
  render(<Office />)
  expect((await step("move", "standup@20261216T0900", "2026-12-16T10:00", "single")).ok).toBe(true)
  expect(byId("standup")?.recurrence).toEqual([
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
    "EXDATE;TZID=Europe/Madrid:20261216T090000",
  ])
  expect(byId("standup@20261216T0900")).toMatchObject({
    seriesId: "standup",
    originalStart: "2026-12-16T08:00:00.000Z",
    start: "2026-12-16T09:00:00.000Z",
    end: "2026-12-16T09:15:00.000Z",
  })
  expect(named(/^Stand-up, 10:00 to .*, Wednesday 16 December/)).toHaveLength(1)
  expect(named(/^Stand-up, /)).toHaveLength(2)
  expect((await step("undo")).ok).toBe(true)
  expect(byId("standup")?.recurrence).toEqual(standUp.recurrence)
  expect(byId("standup@20261216T0900")).toBeUndefined()
  expect(named(/^Stand-up, 9:00 to .*, Wednesday 16 December/)).toHaveLength(1)
})

test("following ends the series before the date and starts a new one there", async () => {
  render(<Office />)
  expect((await step("move", "standup@20261216T0900", "2026-12-17T09:30", "following")).ok).toBe(true)
  expect(byId("standup")?.recurrence).toEqual(["RRULE:FREQ=WEEKLY;UNTIL=20261216T075959Z;BYDAY=MO,WE"])
  expect(byId("standup@20261216T0900")).toMatchObject({
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH"],
    start: "2026-12-17T08:30:00.000Z",
  })
  expect(named(/^Stand-up, 9:30 to .*, Thursday 17 December/)).toHaveLength(1)
  expect(named(/^Stand-up, 9:00 to .*, Monday 14 December/)).toHaveLength(1)
  expect(named(/^Stand-up, .*Wednesday 16 December/)).toHaveLength(0)
})

test("all moves the whole series, and a resize of all changes every date's length", async () => {
  render(<Office />)
  expect((await step("move", "standup@20261216T0900", "2026-12-16T09:30", "all")).ok).toBe(true)
  expect(byId("standup")).toMatchObject({ start: "2026-12-07T08:30:00.000Z", end: "2026-12-07T08:45:00.000Z" })
  expect(named(/^Stand-up, 9:30 to .*, Monday 14 December/)).toHaveLength(1)
  const resized = await step("resize", "standup@20261214T0930", "2026-12-14T10:00", "all")
  expect(resized.ok, resized.error?.message).toBe(true)
  expect(named(/^Stand-up, 9:30 to 10:00, Wednesday 16 December/)).toHaveLength(1)
})

test("a change the app cancels fails with why and leaves the series", async () => {
  render(<Office />)
  cancels = true
  const result = await step("move", "standup@20261216T0900", "2026-12-16T10:00", "all")
  expect(result.ok).toBe(false)
  expect(result.error?.message).toMatch(/refused by the app/)
  expect(byId("standup")).toEqual(standUp)
})

test("removing a whole series needs a person's yes", async () => {
  render(<Office />)
  expect((await removeAll()).ok).toBe(false)
  expect(byId("standup")).toBeDefined()
  approve = true
  expect((await removeAll()).ok).toBe(true)
  expect(byId("standup")).toBeUndefined()
  expect(named(/^Stand-up, /)).toHaveLength(0)
})

test("a person deleting a date is asked which dates go, and following keeps the ones before", async () => {
  const user = userEvent.setup()
  render(<Office />)
  await user.click(named(/^Stand-up, .*Wednesday 16 December/)[0]!)
  await user.click(await screen.findByRole("button", { name: /^Delete event: Stand-up/ }))
  const dialog = await screen.findByRole("dialog", { name: "Delete recurring event" })
  await user.click(within(dialog).getByRole("radio", { name: "This and following events" }))
  await user.click(within(dialog).getByRole("button", { name: "Delete" }))
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Delete recurring event" })).toBeNull()
  })
  expect(changes[0]?.scope).toBe("following")
  expect(named(/^Stand-up, .*Monday 14 December/)).toHaveLength(1)
  expect(named(/^Stand-up, .*Wednesday 16 December/)).toHaveLength(0)
})

test("cancelling the question leaves the series as it was", async () => {
  const user = userEvent.setup()
  render(<Office />)
  await user.click(named(/^Stand-up, .*Monday 14 December/)[0]!)
  await user.click(await screen.findByRole("button", { name: /^Delete event: Stand-up/ }))
  const dialog = await screen.findByRole("dialog", { name: "Delete recurring event" })
  expect(named(/^Stand-up, .*Monday 14 December/)).toHaveLength(0)
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
  await waitFor(() => {
    expect(named(/^Stand-up, .*Monday 14 December/)).toHaveLength(1)
  })
  expect(changes).toHaveLength(0)
})

test("while it asks, the calendar shows what the chosen scope does to the series", async () => {
  const user = userEvent.setup()
  render(<Office />)
  await user.click(named(/^Stand-up, .*Wednesday 16 December/)[0]!)
  await user.click(await screen.findByRole("button", { name: /^Delete event: Stand-up/ }))
  const dialog = await screen.findByRole("dialog", { name: "Delete recurring event" })
  expect(shown(/^Stand-up, .*Wednesday 16 December/)).toHaveLength(0)
  expect(shown(/^Stand-up, .*Monday 14 December/)).toHaveLength(1)
  await user.click(within(dialog).getByRole("radio", { name: "All events" }))
  expect(shown(/^Stand-up, /)).toHaveLength(0)
  await user.click(within(dialog).getByRole("radio", { name: "This and following events" }))
  expect(shown(/^Stand-up, .*Monday 14 December/)).toHaveLength(1)
  expect(shown(/^Stand-up, .*Wednesday 16 December/)).toHaveLength(0)
  await user.click(within(dialog).getByRole("radio", { name: "All events" }))
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
  await waitFor(() => {
    expect(named(/^Stand-up, /)).toHaveLength(2)
  })
  expect(changes).toHaveLength(0)
})
