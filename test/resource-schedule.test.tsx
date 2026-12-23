import { featureLabelsEs } from "@eskais/app-sdk/testing"
import { defineLocale, defineResource, memoryService } from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer, useResourceOptions } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ReactNode } from "react"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { data as dataField, text, relation, datetime } from "@/components/ui/fields"
import { ResourceSchedule } from "@/components/ui/resource-schedule"
import { ToastStack } from "@/components/ui/toast"

import { axeViolations } from "./axe"

afterEach(cleanup)

const agent = createAgent()

const place = z.object({ id: z.number(), name: z.string() })
const booking = z.object({
  id: z.number(),
  title: z.string().min(1),
  placeId: z.number(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
})
function data() {
  const places = defineResource("schedule-places", {
    one: "Room",
    other: "Rooms",
    service: memoryService(place, {
      rows: [
        { id: 1, name: "Room A" },
        { id: 2, name: "Room B" },
      ],
    }),
    title: (row) => row.name,
    fields: {
      id: dataField(z.number()),
      name: text({ label: "Name" }),
    },
  })
  const service = memoryService(booking, {
    rows: [
      {
        id: 1,
        title: "Team sync",
        placeId: 1,
        startsAt: "2026-12-10T09:00:00.000Z",
        endsAt: "2026-12-10T10:00:00.000Z",
      },
      { id: 2, title: "Review", placeId: 2, startsAt: "2026-12-10T09:30:00.000Z", endsAt: "2026-12-10T10:30:00.000Z" },
      {
        id: 3,
        title: "Tomorrow",
        placeId: 1,
        startsAt: "2026-12-11T09:00:00.000Z",
        endsAt: "2026-12-11T10:00:00.000Z",
      },
    ],
  })
  const bookings = defineResource("schedule-bookings", {
    one: "Booking",
    other: "Bookings",
    service,
    title: (row) => row.title,
    fields: {
      id: dataField(z.number()),
      title: text({ label: "Title", required: true }),
      placeId: relation(() => places, { label: "Room", required: true, show: "name", load: true }),
      startsAt: datetime({ label: "Starts", required: true }),
      endsAt: datetime({ label: "Ends", required: true }),
    },
  })
  return { places, bookings, service }
}

function Layer({ children, spanish = false }: { children: ReactNode; spanish?: boolean }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <DataLayer client={client} {...(spanish ? { locale: defineLocale("es", { base: es }) } : { locale: "en-GB" })}>
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

function Rooms({ resources, onDay }: { resources: ReturnType<typeof data>; onDay?: boolean }) {
  const rooms = useResourceOptions(resources.places)
  return (
    <ResourceSchedule
      resource={resources.bookings}
      {...(onDay === false ? { day: "2026-12-10" } : { defaultDay: "2026-12-10" })}
      start="startsAt"
      end="endsAt"
      column="placeId"
      columns={rooms.options}
      startHour={9}
      endHour={12}
      timeZone="UTC"
    />
  )
}

const cell = (name: string | RegExp) => screen.getByRole("gridcell", { name })

test("shows a day's bookings by room, and the next day's after Next day", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <Layer>
      <Rooms resources={data()} />
    </Layer>,
  )
  expect(await screen.findByRole("gridcell", { name: "Team sync, Room A, 9:00 to 10:00" })).toBeTruthy()
  expect(cell("Review, Room B, 9:30 to 10:30")).toBeTruthy()
  expect(screen.queryByRole("gridcell", { name: /Tomorrow/ })).toBeNull()
  await user.click(screen.getByRole("button", { name: "Next day" }))
  expect(await screen.findByRole("gridcell", { name: "Tomorrow, Room A, 9:00 to 10:00" })).toBeTruthy()
})

test("a press on a free slot opens the create form with its times and room, and the saved booking shows", async () => {
  const user = userEvent.setup({ delay: null })
  const resources = data()
  render(
    <Layer>
      <Rooms resources={resources} />
    </Layer>,
  )
  await user.click(await screen.findByRole("gridcell", { name: "Room B, 11:00 to 11:30, free" }))
  const dialog = await screen.findByRole("dialog")
  fireEvent.input(within(dialog).getByRole("textbox", { name: "Title" }), { target: { value: "Planning" } })
  await user.click(within(dialog).getByRole("button", { name: "Create booking" }))
  await waitFor(() => expect(resources.service.rows()).toHaveLength(4))
  expect(resources.service.rows().at(-1)).toMatchObject({
    title: "Planning",
    placeId: 2,
    startsAt: "2026-12-10T11:00:00.000Z",
    endsAt: "2026-12-10T11:30:00.000Z",
  })
  expect(await screen.findByRole("gridcell", { name: "Planning, Room B, 11:00 to 11:30" })).toBeTruthy()
})

test("a press on a booking opens its edit form", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <Layer>
      <Rooms resources={data()} />
    </Layer>,
  )
  await user.click(await screen.findByRole("gridcell", { name: "Team sync, Room A, 9:00 to 10:00" }))
  const dialog = await screen.findByRole("dialog")
  await waitFor(() =>
    expect(within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Title" }).value).toBe("Team sync"),
  )
})

test("an agent creates a booking at a slot through the form", async () => {
  render(
    <Layer>
      <Rooms resources={data()} onDay={false} />
    </Layer>,
  )
  await screen.findByRole("gridcell", { name: "Team sync, Room A, 9:00 to 10:00" })
  const result = await act(() => agent.act({ steps: [{ ref: "Bookings", action: "book", args: ["10:30", "Room A"] }] }))
  expect(result.ok, result.error?.message).toBe(true)
  expect(await screen.findByRole("dialog")).toBeTruthy()
  const refused = await act(() => agent.act({ steps: [{ ref: "Bookings", action: "nextDay", args: [] }] }))
  expect(refused.error?.message).toContain("nextDay isn't available")
})

test("words come from the DataLayer's language", async () => {
  render(
    <Layer spanish>
      <Rooms resources={data()} />
    </Layer>,
  )
  expect(await screen.findByRole("gridcell", { name: "Room A, 10:00 a 10:30, libre" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Día siguiente" })).toBeTruthy()
  expect(featureLabelsEs.schedule.free({ start: "9:00", end: "9:30", column: undefined })).toBe("9:00 a 9:30, libre")
})

test("no axe violations", async () => {
  const { container } = render(
    <main>
      <Layer>
        <Rooms resources={data()} />
      </Layer>
    </main>,
  )
  await screen.findByRole("gridcell", { name: "Team sync, Room A, 9:00 to 10:00" })
  expect(await axeViolations(container)).toEqual([])
})
