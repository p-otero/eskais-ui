import { data, defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, expect, test } from "vitest"
import { z } from "zod/mini"

import { group, lines, number, relation, text } from "@/components/ui/fields"
import { exportText } from "@/components/ui/resource-cell"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceTable } from "@/components/ui/resource-table"

afterEach(cleanup)

const invited = { id: 2, name: "", email: "bo@example.com" }
const people = [{ id: 1, name: "Ada", email: "ada@example.com" }, invited]

const members = defineResource("members", {
  one: "Member",
  other: "Members",
  service: memoryService({ rows: people }),
  title: (row) => row.email,
  fields: {
    id: data(z.number()),
    name: text({ label: "Name", required: true, display: (name, row: { email: string }) => name || row.email }),
    email: text({ label: "Email", required: true, column: false }),
  },
})

const visit = {
  id: 5,
  email: "desk@example.com",
  member: invited,
  items: [{ sku: "Pen", units: 2 }],
  place: { room: "", building: "North" },
}

const visits = defineResource("visits", {
  one: "Visit",
  other: "Visits",
  service: memoryService({ rows: [visit] }),
  title: (row) => `Visit ${String(row.id)}`,
  fields: {
    id: data(z.number()),
    email: text({ label: "Email", required: true }),
    member: relation(() => members, { label: "Member", show: "email", columns: ["name"], required: true }),
    items: lines(
      {
        sku: text({
          label: "Item",
          required: true,
          display: (sku, line: { units: number }) => `${sku} × ${String(line.units)}`,
        }),
        units: number({ label: "Units", required: true }),
      },
      { label: "Items", required: true },
    ),
    place: group(
      {
        room: text({
          label: "Room",
          required: true,
          display: (room, place: { building: string }) => room || `Lobby of ${place.building}`,
        }),
        building: text({ label: "Building", required: true }),
      },
      { label: "Place", required: true },
    ),
  },
})

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/")} locale="en">
      {children}
    </DataLayer>
  )
}

test("a field's display reads its row, in the table and in a file", async () => {
  render(<ResourceTable resource={members} />, { wrapper: Layer })
  const table = await screen.findByRole("table", { name: "Members" })
  expect(await within(table).findByText("Ada")).toBeTruthy()
  expect(within(table).getByText("bo@example.com")).toBeTruthy()
  const column = members.columns().find(({ key }) => key === "name")!
  expect(people.map((row) => exportText(column, row, "en", { session: undefined }))).toEqual(["Ada", "bo@example.com"])
})

test("in lines and in a group it reads theirs, and through a relation the related record", async () => {
  render(<ResourceDetail resource={visits} id={5} />, { wrapper: Layer })
  expect(await screen.findByText("Pen × 2")).toBeTruthy()
  expect(screen.getByText("Lobby of North")).toBeTruthy()
  const [name, room] = visits.columns(["member.name", "place.room"])
  expect(name?.display?.("", visit)).toBe("bo@example.com")
  expect(room?.display?.("", visit)).toBe("Lobby of North")
})

test("a column's total has no row: only a display that reads the value words it", () => {
  const stock = defineResource("stock", {
    one: "Part",
    other: "Parts",
    service: memoryService({ rows: [{ id: 1, weight: 3, size: 2, unit: "cm" }] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      weight: number({ label: "Weight", required: true, display: (weight) => `${String(weight)} kg` }),
      size: number({
        label: "Size",
        required: true,
        display: (size, row: { unit: string }) => `${String(size)} ${row.unit.toUpperCase()}`,
      }),
      unit: text({ label: "Unit", required: true }),
    },
  })
  const [weight, size] = stock.columns()
  expect([weight?.display?.(30, undefined), size?.display?.(30, undefined)]).toEqual(["30 kg", undefined])
})
