import { defineAction, defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ReactNode } from "react"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { CalendarView } from "@/components/ui/event-calendar"
import { ResourceCalendar } from "@/components/ui/resource-calendar"
import { eventsOfRows } from "@/components/ui/resource-calendar-events"
import { choice, data, datetime, recurrence, text } from "@/components/ui/fields"

afterEach(cleanup)

const agent = createAgent()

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
type Meeting = z.infer<typeof meeting>

const seed: Meeting[] = [
  { id: 1, title: "Retro", startsAt: "2026-12-16T16:00:00.000Z", endsAt: "2026-12-16T17:00:00.000Z" },
  {
    id: 2,
    title: "Stand-up",
    startsAt: "2026-12-14T08:00:00.000Z",
    endsAt: "2026-12-14T08:15:00.000Z",
    repeat: { frequency: "daily", count: 5 },
  },
  { id: 3, title: "Next month", startsAt: "2027-01-20T08:00:00.000Z", endsAt: "2027-01-20T09:00:00.000Z" },
]

function meetings(update?: (id: number, patch: unknown) => Promise<Meeting>) {
  const service = memoryService(meeting, { rows: seed })
  return {
    service,
    resource: defineResource<Meeting>()("calendar-meetings", {
      one: "Meeting",
      other: "Meetings",
      schema: meeting,
      service: update ? { ...service, update } : service,
      title: (row) => row.title,
      fields: {
        id: data(z.number()),
        title: text({ label: "Title", required: true }),
        startsAt: datetime({ label: "Starts", required: true }),
        endsAt: datetime({ label: "Ends", required: true }),
        repeat: recurrence({ label: "Repeats", column: false, series: { start: "startsAt" } }),
      },
    }),
  }
}

function Layer({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <DataLayer client={client} locale="en-GB" timeZone="Europe/Madrid">
      {children}
    </DataLayer>
  )
}

const step = (action: string, ...args: unknown[]) =>
  act(() => agent.act({ steps: [{ ref: "Meetings", action, args }] }))

test("the week shows its records, a rule's dates in it, and not the records of other days", async () => {
  const { resource } = meetings()
  render(
    <Layer>
      <ResourceCalendar resource={resource} start="startsAt" end="endsAt" defaultDate="2026-12-16" />
    </Layer>,
  )
  expect(await screen.findByRole("button", { name: /^Retro, 17:00 to 18:00, Wednesday 16 December/ })).toBeTruthy()
  expect(screen.getAllByRole("button", { name: /^Stand-up, / })).toHaveLength(5)
  expect(
    screen.getByRole("button", { name: /^Stand-up, 9:00 to 9:15, Friday 18 December, Repeats, Locked$/ }),
  ).toBeTruthy()
  expect(screen.queryByRole("button", { name: /^Next month/ })).toBeNull()
})

test("switches between the views it declares, and has no switch without them", async () => {
  const { resource } = meetings()
  const { rerender } = render(
    <Layer>
      <ResourceCalendar resource={resource} start="startsAt" end="endsAt" defaultDate="2026-12-16" />
    </Layer>,
  )
  await screen.findByRole("button", { name: /^Retro,/ })
  expect(screen.queryByRole("radio", { name: "Week" })).toBeNull()
  rerender(
    <Layer>
      <ResourceCalendar
        resource={resource}
        start="startsAt"
        end="endsAt"
        defaultDate="2026-12-16"
        views={[CalendarView.week, CalendarView.month]}
      />
    </Layer>,
  )
  expect(screen.getAllByRole("radio").map((view) => view.textContent)).toEqual(["Week", "Month"])
})

test("an agent's move saves the record's new times", async () => {
  const { resource, service } = meetings()
  render(
    <Layer>
      <ResourceCalendar resource={resource} start="startsAt" end="endsAt" defaultDate="2026-12-16" />
    </Layer>,
  )
  await screen.findByRole("button", { name: /^Retro,/ })
  const moved = await step("move", "Retro", "2026-12-17T10:00")
  expect(moved.ok, moved.error?.message).toBe(true)
  await waitFor(async () => {
    expect(await service.get(1, { signal: new AbortController().signal })).toMatchObject({
      startsAt: "2026-12-17T09:00:00.000Z",
      endsAt: "2026-12-17T10:00:00.000Z",
    })
  })
  const repeated = await step("move", "Stand-up", "2026-12-18T10:00")
  expect(repeated.ok).toBe(false)
})

test("a save the server refuses puts the event back and says why", async () => {
  const { resource } = meetings(() => Promise.reject(new Error("The room is taken")))
  render(
    <Layer>
      <ResourceCalendar resource={resource} start="startsAt" end="endsAt" defaultDate="2026-12-16" />
    </Layer>,
  )
  await screen.findByRole("button", { name: /^Retro,/ })
  await step("move", "Retro", "2026-12-17T10:00")
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /^Retro, 17:00 to .*, Wednesday 16 December/ })).toBeTruthy()
  })
  expect(screen.getByText(/Retro/, { selector: "[data-slot=event-calendar-notice] *" })).toBeTruthy()
})

test("a rule's dates keep their wall time across a change of daylight saving", () => {
  const { resource } = meetings()
  const row: Meeting = {
    id: 9,
    title: "Choir",
    startsAt: "2026-03-22T18:00:00.000Z",
    endsAt: "2026-03-22T19:00:00.000Z",
    repeat: { frequency: "weekly", count: 2 },
  }
  const { events } = eventsOfRows(resource, [row], {
    fields: { start: "startsAt", end: "endsAt", allDay: false, recurrence: "repeat" },
    from: "2026-03-23",
    to: "2026-03-29",
    timeZone: "Europe/Madrid",
    tone: undefined,
    inSeries: undefined,
    movable: () => true,
    series: false,
  })
  expect(events).toEqual([
    expect.objectContaining({ id: "9@2026-03-29", start: "2026-03-29T19:00", end: "2026-03-29T20:00", locked: true }),
  ])
})

test("with series actions, a rule's date is changed through its scope as the resource's action", async () => {
  const { resource } = meetings()
  const runs: unknown[] = []
  const change = defineAction(resource, {
    id: "meetings.change-date",
    label: "Change date",
    input: {
      scope: choice(defineValues({ single: "Single", following: "Following", all: "All" }), { required: true }),
      date: text(),
      start: text(),
      end: text(),
    },
    run: async (row, input) => {
      runs.push({ id: row.id, ...input })
    },
  })
  const remove = defineAction(resource, {
    id: "meetings.remove-date",
    label: "Remove date",
    input: {
      scope: choice(defineValues({ single: "Single", following: "Following", all: "All" }), { required: true }),
      date: text(),
      start: text(),
      end: text(),
    },
    run: async (row, input) => {
      runs.push({ id: row.id, removed: true, ...input })
    },
  })
  render(
    <Layer>
      <ResourceCalendar
        resource={resource}
        start="startsAt"
        end="endsAt"
        defaultDate="2026-12-16"
        seriesActions={{ change, remove }}
      />
    </Layer>,
  )
  await screen.findByRole("button", { name: /^Retro,/ })
  expect(screen.getAllByRole("button", { name: /^Stand-up, .*Repeats$/ })).toHaveLength(5)
  const unscoped = await step("move", "2@20261216T0900", "2026-12-16T10:00")
  expect(unscoped.error?.message).toMatch(/single, following or all/)
  const moved = await step("move", "2@20261216T0900", "2026-12-16T10:00", "following")
  expect(moved.ok, moved.error?.message).toBe(true)
  const approving = createAgent({ allow: () => true })
  const removed = await act(() =>
    approving.act({ steps: [{ ref: "Meetings", action: "remove", args: ["2@20261218T0900", "single"] }] }),
  )
  expect(removed.ok, removed.error?.message).toBe(true)
  await waitFor(() => {
    expect(runs).toEqual([
      {
        id: 2,
        scope: "following",
        date: "2026-12-16",
        start: "2026-12-16T09:00:00.000Z",
        end: "2026-12-16T09:15:00.000Z",
      },
      { id: 2, removed: true, scope: "single", date: "2026-12-18" },
    ])
  })
})
