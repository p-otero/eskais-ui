import {
  createSession,
  defineResource,
  FieldKind,
  FormStage,
  Hidden,
  memoryRouter,
  memoryService,
  MoneyUnits,
} from "@eskais/app-sdk"
import { seenRecord } from "@eskais/app-sdk/blocks"
import { defineExport, ExportFormat, ExportOutcomeKind } from "@eskais/app-sdk/files"
import { openApiDocument } from "@eskais/app-sdk/openapi"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { data, group, lines, money, number, text } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"

afterEach(cleanup)

const euros = { units: MoneyUnits.major, currency: "EUR" } as const
const order = z.object({
  id: z.number(),
  lines: z.array(z.object({ part: z.string(), quantity: z.number(), price: z.number() })),
  box: z.object({ width: z.number(), depth: z.number() }),
})

function ordersOf(canSee: true | Hidden = true) {
  return defineResource("computed-lines", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, {
      rows: [
        {
          id: 1,
          lines: [
            { part: "Lid", quantity: 3, price: 1234.5 },
            { part: "Box", quantity: 2, price: 10 },
          ],
          box: { width: 4, depth: 6 },
        },
      ],
    }),
    title: (row) => `Order ${String(row.id)}`,
    fields: {
      id: data(z.number()),
      lines: lines(
        {
          part: text({ label: "Part" }),
          quantity: number({ label: "Quantity" }),
          price: money({ label: "Price", ...euros, can: () => canSee }),
          total: money({ label: "Total", ...euros, computed: true, can: () => canSee }),
        },
        { label: "Lines", computed: { total: (line) => line.quantity * line.price } },
      ),
      box: group(
        {
          width: number({ label: "Width" }),
          depth: number({ label: "Depth" }),
          area: number({ label: "Area", computed: true }),
        },
        { label: "Box", computed: { area: (box) => box.width * box.depth } },
      ),
    },
  })
}

const open = (resource: ReturnType<typeof ordersOf>) =>
  render(
    <DataLayer client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} router={memoryRouter("/")}>
      <ResourceDetail resource={resource} id={1} />
    </DataLayer>,
  )

test("the record's page shows a line's total as money, and a group's", async () => {
  open(ordersOf())
  const table = await screen.findByRole("table", { name: "Lines" })
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((each) => each.textContent),
  ).toEqual(["Part", "Quantity", "Price", "Total"])
  expect(within(table).getByRole("cell", { name: "€3,703.50" })).toBeTruthy()
  expect(within(table).getByRole("cell", { name: "€20.00" })).toBeTruthy()
  expect(screen.getByText("Area")).toBeTruthy()
  expect(screen.getByText("24")).toBeTruthy()
})

test("its `can` hides it as any child's", async () => {
  open(ordersOf(Hidden))
  const table = await screen.findByRole("table", { name: "Lines" })
  expect(within(table).queryByText("Total")).toBeNull()
  expect(table.textContent).not.toContain("3,703")
})

const written = async (canSee: true | Hidden) => {
  const outcome = await defineExport(ordersOf(canSee), { formats: [ExportFormat.json] }).run(
    { filter: {}, sort: [] },
    { session: createSession({ user: { id: "ana" } }) },
  )
  return outcome.kind === ExportOutcomeKind.file ? outcome.file.text() : ""
}

test("an export has it, worked out from the whole line, and not for who doesn't see it", async () => {
  expect(await written(true)).toContain("3703.5")
  expect(await written(true)).toContain("24")
  const unseen = await written(Hidden)
  expect(unseen).toContain("Lid")
  expect(unseen).not.toMatch(/total|3703|1234/u)
})

test("it's in no form, no body and no contract, and what an agent reads has the record's own", () => {
  const orders = ordersOf()
  const inForm = orders.formFields(FormStage.create).find(({ kind }) => kind === FieldKind.rows)?.fields
  expect(inForm?.map(({ key }) => key)).toEqual(["part", "quantity", "price"])
  const contract = JSON.stringify(openApiDocument({ resources: [orders] }))
  expect(contract).toContain("quantity")
  expect(contract).not.toContain("area")
  const line = { part: "Lid", quantity: 1, price: 1 }
  expect(seenRecord(orders, { id: 1, lines: [line] }, undefined)).toEqual({ id: 1, lines: [line] })
})
