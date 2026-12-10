import { ColumnKind, dataLabelsEn, defineResource, FieldKind, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { instantOf, isoDurationOf, localOf } from "@/components/ui/resource-field-controls"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"

afterEach(cleanup)

const event = z.object({
  id: z.number(),
  title: z.string().meta({ title: "Title" }),
  startsAt: z.iso.datetime().meta({ title: "Starts" }),
  doorsAt: z.iso.time().meta({ title: "Doors" }),
  length: z.iso.duration().meta({ title: "Length" }),
  color: z.string().meta({ title: "Colour" }),
  poster: z.string().meta({ title: "Poster" }),
  rider: z.string().meta({ title: "Rider" }),
  site: z.url().meta({ title: "Site" }),
  host: z.string().meta({ title: "Host" }),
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
  return defineResource<Event>()({
    key: "events",
    label: { one: "Event", other: "Events" },
    schema: event,
    service: memoryService(event, { rows: [row] }),
    title: (entry) => entry.title,
    fields: [
      { key: "title" },
      { key: "startsAt" },
      { key: "doorsAt", as: FieldKind.time },
      { key: "length" },
      { key: "color", as: FieldKind.color },
      { key: "poster", as: FieldKind.image },
      { key: "rider", as: FieldKind.file },
    ],
    columns: [
      { key: "startsAt" },
      { key: "length" },
      { key: "color" },
      { key: "poster" },
      { key: "rider" },
      { key: "site" },
      { key: "host", as: ColumnKind.avatar },
    ],
  })
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/events/1")} labels={dataLabelsEn} locale="en">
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
        .fields("edit")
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
      tags: z.array(z.enum(["vip", "press", "crew"])).meta({ title: "Passes" }),
    })
    const tickets = defineResource<z.infer<typeof ticket>>()({
      key: "tickets",
      label: { one: "Ticket", other: "Tickets" },
      schema: ticket,
      service: memoryService(ticket, { rows: [{ id: 1, tags: ["press"] }] }),
      title: (entry) => String(entry.id),
    })
    expect(tickets.fields("edit").find((field) => field.key === "tags")).toMatchObject({
      kind: FieldKind.checkbox,
      multiple: true,
      options: [
        { value: "vip", label: "vip" },
        { value: "press", label: "press" },
        { value: "crew", label: "crew" },
      ],
    })
    render(
      <Layer>
        <ResourceForm resource={tickets} id={1} />
      </Layer>,
    )
    const group = await screen.findByRole("group", { name: "Passes" })
    await waitFor(() =>
      expect(within(group).getByRole("checkbox", { name: "press" }).getAttribute("aria-checked")).toBe("true"),
    )
    fireEvent.click(within(group).getByRole("checkbox", { name: "crew" }))
    expect(within(group).getByRole("checkbox", { name: "crew" }).getAttribute("aria-checked")).toBe("true")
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
