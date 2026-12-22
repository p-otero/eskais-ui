import { defineAction, defineResource, hasMany, memoryRouter, memoryService, RowsMode } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, group, lines, number, text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"

import { english } from "./fixtures/amounts"

const cancelled = "cancelled"
const other = "other"

afterEach(cleanup)

const line = z.object({ id: z.number(), discount: z.number(), why: z.nullish(z.string()) })
const order = z.object({
  id: z.number(),
  status: z.string(),
  reason: z.nullish(z.string()),
  lines: z.array(line),
  address: z.object({ country: z.string(), state: z.nullish(z.string()) }),
})
type Order = z.infer<typeof order>

const stored: Order = {
  id: 1,
  status: "cancelled",
  reason: "Late",
  lines: [{ id: 1, discount: 5, why: "Damaged" }],
  address: { country: "US", state: "TX" },
}

const why = () => text({ label: "Why", required: true, nullable: true })
const discount = () => number({ label: "Discount", required: true })

function orders() {
  const service = memoryService(order, { rows: [stored] })
  const resource = defineResource("shown-orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => `Order ${String(row.id)}`,
    fields: {
      id: data(z.number()),
      status: text({ label: "Status", required: true }),
      reason: text({ label: "Reason", required: true, nullable: true }),
      lines: lines(
        { id: data(z.number()), discount: discount(), why: why() },
        { label: "Lines", column: false, hidden: { why: (row) => row.discount === 0 } },
      ),
      address: group(
        {
          country: text({ label: "Country", required: true }),
          state: text({ label: "State", required: true, nullable: true }),
        },
        { label: "Address", column: false, hidden: { state: (address) => address.country !== "US" } },
      ),
    },
    hidden: { reason: (values) => values.status !== cancelled },
  })
  return { resource, service, rowOf: () => service.rows()[0] }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/")} locale={english}>
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

const type = (name: RegExp, value: string) => {
  fireEvent.input(screen.getByRole("textbox", { name }), { target: { value } })
}
const save = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }))
}
const required = () => screen.queryAllByText("This field is required.")

describe("a form asks for a field while it shows", () => {
  test("its own, its lines' and its group's, and an edit leaves what's hidden as it was", async () => {
    const { resource, rowOf } = orders()
    render(
      <Layer>
        <ResourceForm resource={resource} id={1} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /^Reason/u })
    type(/^Reason/u, "")
    type(/^State/u, "")
    type(/Why/u, "")
    save("Save changes")
    await waitFor(() => expect(required()).toHaveLength(3))
    expect(rowOf()).toEqual(stored)
    type(/^Status/u, "open")
    type(/^Country/u, "ES")
    type(/Discount/u, "0")
    await waitFor(() => expect(screen.queryByRole("textbox", { name: /^Reason|^State|Why/u })).toBeNull())
    save("Save changes")
    await waitFor(() => expect(rowOf()?.status).toBe("open"))
    expect(rowOf()).toEqual({
      ...stored,
      status: "open",
      lines: [{ id: 1, discount: 0, why: "Damaged" }],
      address: { country: "ES", state: "TX" },
    })
  })

  test("a create never sends what was typed before it was hidden", async () => {
    const { resource, service } = orders()
    const create = vi.spyOn(service, "create")
    render(
      <Layer>
        <ResourceForm resource={resource} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /^Status/u })
    type(/^Country/u, "ES")
    type(/^Status/u, "cancelled")
    fireEvent.input(await screen.findByRole("textbox", { name: /^Reason/u }), { target: { value: "Typed" } })
    type(/^Status/u, "open")
    await waitFor(() => expect(screen.queryByRole("textbox", { name: /^Reason/u })).toBeNull())
    save("Create order")
    await waitFor(() => expect(create).toHaveBeenCalledOnce())
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("reason")
    expect(create.mock.calls[0]?.[0]).toMatchObject({ status: "open", address: { country: "ES" } })
  })

  test("the records of an inline hasMany, by the relation's rules", async () => {
    const note = z.object({ id: z.number(), order_id: z.number(), discount: z.number(), why: z.nullish(z.string()) })
    const noteService = memoryService(note, {
      rows: [
        { id: 1, order_id: 1, discount: 5, why: "Damaged" },
        { id: 2, order_id: 1, discount: 3, why: "Late" },
      ],
    })
    const notes = defineResource("shown-notes", {
      one: "Note",
      other: "Notes",
      service: noteService,
      title: (row) => String(row.id),
      fields: { id: data(z.number()), order_id: number({ required: true }), discount: discount(), why: why() },
    })
    const parents = defineResource("shown-parents", {
      one: "Parent",
      other: "Parents",
      service: memoryService(z.object({ id: z.number(), name: z.string() }), { rows: [{ id: 1, name: "One" }] }),
      title: (row) => row.name,
      fields: { id: data(z.number()), name: text({ label: "Name", required: true }) },
      related: {
        notes: hasMany(() => notes, {
          foreignKey: "order_id",
          mode: RowsMode.inline,
          fields: { discount: discount(), why: why() },
          hidden: { why: (row) => row.discount === 0 },
        }),
      },
    })
    render(
      <Layer>
        <ResourceForm resource={parents} id={1} draft={false} />
      </Layer>,
    )
    const reasons = await screen.findAllByRole("textbox", { name: /Why/u })
    const discounts = screen.getAllByRole("textbox", { name: /Discount/u })
    fireEvent.input(reasons[0]!, { target: { value: "" } })
    fireEvent.input(reasons[1]!, { target: { value: "" } })
    fireEvent.input(discounts[0]!, { target: { value: "0" } })
    save("Save changes")
    await waitFor(() => expect(required()).not.toHaveLength(0))
    const left = screen.getByRole("textbox", { name: /Why/u })
    expect(left.getAttribute("aria-invalid")).toBe("true")
    fireEvent.input(left, { target: { value: "Lost" } })
    save("Save changes")
    await waitFor(() => expect(noteService.rows()[1]?.why).toBe("Lost"))
    expect(noteService.rows()[0]).toMatchObject({ discount: 0, why: "Damaged" })
  })

  test("an action's", async () => {
    const sent: unknown[] = []
    const close = defineAction({
      id: "orders.close",
      label: "Finish",
      input: { kind: text({ label: "Kind", required: true }), reason: text({ label: "Reason", required: true }) },
      hidden: { reason: (values) => values.kind !== other },
      run: (input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ActionForm action={close} resetOnDone={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /^Kind/u })
    type(/^Kind/u, "other")
    await screen.findByRole("textbox", { name: /^Reason/u })
    save("Finish")
    await waitFor(() => expect(required()).toHaveLength(1))
    type(/^Reason/u, "Typed")
    type(/^Kind/u, "late")
    save("Finish")
    await waitFor(() => expect(sent).toEqual([{ kind: "late" }]))
  })
})
