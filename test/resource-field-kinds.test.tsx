import {
  ColumnKind,
  data,
  defineResource,
  defineValues,
  FieldKind,
  ImageLook,
  memoryRouter,
  memoryService,
  TextFormat,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { instantOf, localOf } from "@/components/ui/field-datetime-control"
import { isoDurationOf } from "@/components/ui/field-duration-control"
import { choice, color, datetime, duration, file, image, text, time } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"

const TAGS = "tags"

afterEach(cleanup)

const event = z.object({
  id: z.number(),
  title: z.string(),
  startsAt: z.iso.datetime(),
  doorsAt: z.iso.time(),
  length: z.iso.duration(),
  color: z.string(),
  poster: z.string(),
  rider: z.string(),
  site: z.url(),
  host: z.string(),
})
type Event = z.infer<typeof event>

const row: Event = {
  id: 1,
  title: "Launch",
  startsAt: "2026-11-02T13:30:00.000Z",
  doorsAt: "18:45",
  length: "PT1H30M",
  color: "#3366ff",
  poster: "https://example.test/poster.png",
  rider: "https://example.test/files/rider%20v2.pdf",
  site: "https://example.test/",
  host: "https://example.test/ana.png",
}

function events() {
  return defineResource("events", {
    one: "Event",
    other: "Events",
    service: memoryService(event, { rows: [row] }),
    title: (entry) => entry.title,
    fields: {
      id: data(z.number()),
      title: text({ label: "Title", required: true, column: false }),
      startsAt: datetime({ label: "Starts" }),
      doorsAt: time({ label: "Doors", column: false }),
      length: duration({ label: "Length" }),
      color: color({ label: "Colour" }),
      poster: image({ label: "Poster" }),
      rider: file({ label: "Rider" }),
      site: text({ label: "Site", format: TextFormat.url, form: false }),
      host: image({ label: "Host", look: ImageLook.avatar, form: false }),
    },
  })
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/events/1")} locale="en">
      {children}
    </DataLayer>
  )
}

describe("field kinds", () => {
  test("the schema and the fields give each column its kind", () => {
    const columns = events().columns()
    const kinds = Object.fromEntries(columns.map((column) => [column.key, [column.kind, column.field]]))
    expect(kinds.startsAt).toEqual([ColumnKind.datetime, FieldKind.datetime])
    expect(kinds.length).toEqual([ColumnKind.text, FieldKind.duration])
    expect(kinds.color).toEqual([ColumnKind.text, FieldKind.color])
    expect(kinds.poster?.[1]).toBe(FieldKind.image)
    expect(kinds.site?.[0]).toBe(ColumnKind.link)
    const fields = Object.fromEntries(
      events()
        .formFields("edit")
        .map((field) => [field.key, field.kind]),
    )
    expect(fields).toMatchObject({
      startsAt: FieldKind.datetime,
      doorsAt: FieldKind.time,
      length: FieldKind.duration,
    })
  })

  test("the form has a control for every kind", async () => {
    render(
      <Layer>
        <ResourceForm resource={events()} id={1} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Edit Launch" })
    await waitFor(() => expect(within(form).getByRole("textbox", { name: /Length/u })).toBeTruthy())
    const starts = form.querySelectorAll<HTMLInputElement>('[data-slot="date-time-picker"] input[name="startsAt"]')
    expect([...starts].map((input) => input.value)).toContain(localOf(row.startsAt))
    expect(within(form).getByRole("group", { name: /Doors/u })).toBeTruthy()
    const length = within(form).getByRole("textbox", { name: /Length/u })
    await waitFor(() => expect((length as HTMLInputElement).value).toBe("1:30:00"))
    expect(within(form).getByRole("group", { name: /Colour/u })).toBeTruthy()
    expect(within(form).getAllByRole("button", { name: /Browse files/u })).toHaveLength(2)
    expect(form.querySelector('img[src="https://example.test/poster.png"]')).toBeTruthy()
  })

  test("the record's page shows a colour, a duration, an image, a file, a link and an avatar", async () => {
    render(
      <Layer>
        <ResourceDetail resource={events()} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Launch" })).toBeTruthy()
    expect(screen.getByText("#3366ff")).toBeTruthy()
    expect(screen.getByText("1:30:00")).toBeTruthy()
    expect(screen.getByRole("img", { name: "poster.png" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "rider v2.pdf" }).getAttribute("download")).toBe("rider v2.pdf")
    expect(screen.getByRole("link", { name: "https://example.test/" })).toBeTruthy()
    expect(document.querySelector('[data-slot="avatar"]')).toBeTruthy()
  })

  test("a list of choices from an enum is a group of checkboxes named by its label", async () => {
    const ticket = z.object({
      id: z.number(),
      tags: z.array(z.enum(["vip", "press", "crew"])),
    })
    const tickets = defineResource("tickets", {
      one: "Ticket",
      other: "Tickets",
      service: memoryService(ticket, { rows: [{ id: 1, tags: ["press"] }] }),
      title: (entry) => String(entry.id),
      fields: {
        id: data(z.number()),
        tags: choice(defineValues({ vip: "Vip", press: "Press", crew: "Crew" }), { label: "Passes", multiple: true }),
      },
    })
    expect(tickets.formFields("edit").find((field) => field.key === TAGS)).toMatchObject({
      kind: FieldKind.checkbox,
      multiple: true,
      options: [
        { value: "vip", label: "Vip" },
        { value: "press", label: "Press" },
        { value: "crew", label: "Crew" },
      ],
    })
    render(
      <Layer>
        <ResourceForm resource={tickets} id={1} />
      </Layer>,
    )
    const group = await screen.findByRole("group", { name: "Passes" })
    await waitFor(() =>
      expect(within(group).getByRole("checkbox", { name: "Press" }).getAttribute("aria-checked")).toBe("true"),
    )
    fireEvent.click(within(group).getByRole("checkbox", { name: "Crew" }))
    expect(within(group).getByRole("checkbox", { name: "Crew" }).getAttribute("aria-checked")).toBe("true")
  })

  test("datetime and duration values round-trip between the schema and the controls", () => {
    const local = localOf("2026-11-02T13:30:00.000Z")
    expect(local).toMatch(/^2026-11-0\dT\d{2}:30$/u)
    expect(instantOf(local)).toBe("2026-11-02T13:30:00.000Z")
    expect(localOf("2026-11-02T14:30")).toBe("2026-11-02T14:30")
    expect(isoDurationOf(5400)).toBe("PT1H30M")
    expect(isoDurationOf(0)).toBe("PT0S")
  })
})
