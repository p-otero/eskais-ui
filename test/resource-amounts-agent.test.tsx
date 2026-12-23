import { defineAction, defineResource, defineView, memoryRouter, memoryService } from "@eskais/app-sdk"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ComponentType } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { ResourceDashboard } from "@/components/ui/resource-dashboard"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceImportAgent } from "@/components/ui/resource-import-agent"
import { ResourceTable } from "@/components/ui/resource-table"

import { AmountLayer, amountShop } from "./fixtures/amounts"
import { PaymentLayer, paymentShop } from "./fixtures/payments"

const cancelled = "cancelled"
const other = "other"

const PENDING = "pending"

type RootProps = { handle?: object }

const { calls, watched } = vi.hoisted(() => {
  const seen = { last: undefined as Promise<unknown> | undefined }
  const watch = (handle: object) =>
    new Proxy(handle, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key)
        if (typeof value !== "function") return value
        return (...args: unknown[]) => {
          const result: unknown = Reflect.apply(value, target, args)
          if (result instanceof Promise) seen.last = result
          return result
        }
      },
    })
  return { calls: seen, watched: watch }
})

// Spec: the bridge answers "pending" for a promise, so what an async action resolves with is read where it's made.
vi.mock("@ui-sdk/react/primitive", async (original) => {
  const real = await original<typeof import("@ui-sdk/react/primitive")>()
  const createParts = (...args: Parameters<typeof real.createParts>) => {
    const parts = real.createParts(...args) as Record<string, ComponentType<RootProps>>
    const Root = parts.Root
    if (!Root) return parts
    return {
      ...parts,
      Root: ({ handle, ...props }: RootProps) => (
        <Root {...props} {...(handle === undefined ? {} : { handle: watched(handle) })} />
      ),
    }
  }
  return { ...real, createParts }
})

afterEach(cleanup)

const agent = createAgent({ allow: () => true })

async function act(label: string, action: string, ...args: unknown[]) {
  await waitFor(() => expect(agent.snapshot().some((entry) => entry.label === label && !entry.offPage)).toBe(true))
  const entry = agent
    .snapshot()
    .findLast((item) => item.label === label && !item.offPage && item.actions.includes(action))!
  calls.last = undefined
  const result = await agent.act({ steps: [{ ref: entry.ref, action, args }] })
  const given = result.steps[0]?.result
  return {
    ok: result.ok,
    error: result.error?.message,
    result: given === PENDING ? await (calls.last as Promise<unknown> | undefined) : given,
  }
}

async function table() {
  const shop = amountShop()
  const router = memoryRouter("/amount-orders")
  const view = defineView(shop.orders)
  render(
    <AmountLayer router={router}>
      <ResourceTable resource={shop.orders} view={view} rowActions={false} />
    </AmountLayer>,
  )
  await screen.findByText("A-1")
  return { ...shop, view }
}

describe("agents give and read amounts in minor units as people do", () => {
  test("list and get, each row in its own currency", async () => {
    await table()
    const listed = await act("Orders records", "list", {})
    expect(listed.result).toMatchObject({ rows: [{ total: 12.34 }, { total: 1500 }, { total: 1005.005 }] })
    const one = await act("Orders records", "get", { id: 1 })
    expect(one.result).toMatchObject({ total: 12.34, lines: [{ price: 2.5 }] })
  })

  test("a list's filter", async () => {
    await table()
    const listed = await act("Orders records", "list", { filter: { total: { op: "between", min: 12, max: 14.99 } } })
    expect(listed.result).toMatchObject({ rows: [{ number: "A-1" }], total: 1 })
    const refused = await act("Orders records", "list", { filter: { total: { op: "gte", value: 0.001 } } })
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("Total: Use at most 2 decimals.") })
  })

  test("create stores it, and refuses a decimal too many without saving", async () => {
    const { service } = await table()
    const values = { number: "C-1", currency: "BHD", total: 0.025, lines: [] }
    const made = await act("Orders records", "create", { values })
    expect(made.error).toBeUndefined()
    expect(made.result).toMatchObject({ total: 0.025 })
    expect(service.rows().find((row) => row.number === "C-1")?.total).toBe(25)
    const refused = await act("Orders records", "create", {
      values: { number: "C-2", currency: "EUR", total: 1.005, lines: [] },
    })
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("total: Use at most 2 decimals.") })
    expect(service.rows().some((row) => row.number === "C-2")).toBe(false)
  })

  test("update reads the currency from the record it changes", async () => {
    const { rowOf } = await table()
    const saved = await act("Orders records", "update", { id: 2, values: { total: 1600 } })
    expect(saved.result).toMatchObject({ total: 1600 })
    expect(rowOf(2)?.total).toBe(1600)
    await act("Orders records", "update", { id: 3, values: { total: 2.5 } })
    expect(rowOf(3)?.total).toBe(2500)
    const refused = await act("Orders records", "update", { id: 2, values: { total: 16.5 } })
    expect(refused.error).toContain("total: Enter a whole number.")
    expect(rowOf(2)?.total).toBe(1600)
  })

  test("remove by a query", async () => {
    const { service } = await table()
    const removed = await act("Remove orders", "remove", { query: { total: { op: "lte", value: 12.34 } } })
    expect(removed.error).toBeUndefined()
    expect(service.rows().map((row) => row.id)).toEqual([2, 3])
  })

  test("export writes them as people read them", async () => {
    await table()
    const file = await act("Orders records", "export", {
      format: "csv",
      filter: { total: { op: "lte", value: 12.34 } },
    })
    expect(file.result).toMatchObject({ rows: 1, content: expect.stringContaining("12.34") })
  })

  test("a list's filter, link and cells", async () => {
    const { view, rowOf } = await table()
    expect((await act("Orders list", "filter", "total", { op: "gte", value: 12.34 })).ok).toBe(true)
    expect(view.getState().filter).toEqual({ total: { op: "gte", value: 1234 } })
    const refused = await act("Orders list", "filter", "total", { op: "gte", value: 12.345 })
    expect(refused.error).toContain("Total: Use at most 2 decimals.")
    expect(view.getState().filter).toEqual({ total: { op: "gte", value: 1234 } })
    const linked = await act("Orders list", "link", { filter: { total: { op: "gte", value: 20 } } })
    expect(decodeURIComponent(String(linked.result))).toContain("2000")
    const edited = await act("Orders list", "editCell", "1", "total", 20.5)
    expect(edited.result).toMatchObject({ total: 20.5 })
    expect(rowOf(1)?.total).toBe(2050)
    const tooPrecise = await act("Orders list", "editCell", "1", "total", 20.505)
    expect(tooPrecise.error).toContain("Use at most 2 decimals.")
    expect(rowOf(1)?.total).toBe(2050)
  })

  test("an import's rows", async () => {
    const { importer, service } = amountShop()
    render(
      <AmountLayer>
        <ResourceImportAgent importer={importer} />
      </AmountLayer>,
    )
    const refused = await act("Orders import", "import", {
      rows: [{ number: "D-0", currency: "EUR", total: 1.005 }],
    })
    expect(refused.error).toContain("total: Use at most 2 decimals.")
    const made = await act("Orders import", "import", {
      rows: [
        { number: "D-1", currency: "EUR", total: 8.2 },
        { number: "D-2", currency: "JPY", total: 820 },
      ],
    })
    expect(made.error).toBeUndefined()
    expect(service.rows().flatMap((row) => (row.number.startsWith("D") ? [row.total] : []))).toEqual([820, 820])
  })

  test("a form's field and its lines", async () => {
    const { orders, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ResourceForm resource={orders} id={1} draft={false} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    expect((await act("Total", "setValue", 8.2)).ok).toBe(true)
    const added = await act("Lines", "add", { id: 9, product: "Washer", price: 0.29, quantity: 1 })
    expect(added.error).toBeUndefined()
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(rowOf(1)).toMatchObject({ total: 820, lines: [{ id: 1, price: 250 }, { price: 29 }] }))
  })

  test("an action's run", async () => {
    const { refund, refunds, orders } = amountShop()
    render(
      <AmountLayer>
        <ResourceActionAgent action={refund} resource={orders} />
      </AmountLayer>,
    )
    const ran = await act(refund.id, "run", { target: { id: 1 }, input: { total: 2.34 } })
    expect(ran.error).toBeUndefined()
    expect(refunds).toEqual([{ total: 234 }])
    const refused = await act(refund.id, "run", { target: { id: 2 }, input: { total: 100.5 } })
    expect(refused.error).toContain("total: Enter a whole number.")
    expect(refunds).toHaveLength(1)
  })

  test("an action's form", async () => {
    const { refund, refunds, rowOf } = amountShop()
    render(
      <AmountLayer>
        <ActionForm action={refund} on={rowOf(3)!} />
      </AmountLayer>,
    )
    await screen.findByRole("textbox", { name: /^Total/u })
    const refused = await act("Refund", "submit", { total: 5.0055 })
    expect(refused.error).toContain("total: Use at most 3 decimals.")
    const sent = await act("Refund", "submit", { total: 5.005 })
    expect(sent.error).toBeUndefined()
    expect(refunds).toEqual([{ total: 5005 }])
  })

  test("a dashboard's figures", async () => {
    const { dashboard } = amountShop()
    render(
      <AmountLayer>
        <ResourceDashboard dashboard={dashboard} />
      </AmountLayer>,
    )
    await screen.findAllByText("€12.34")
    const read = await act("Sales metrics", "value", "Revenue")
    expect(read.result).toMatchObject({ value: 12.34, formatted: "€12.34", target: 50 })
    const groups = await act("Sales metrics", "value", "By order")
    expect(groups.result).toMatchObject({ value: 12.34, groups: [{ group: "A-1", value: 12.34 }] })
  })
})

describe("agents are told of an amount whose currency nothing says", () => {
  const unknown = "1,234 in minor units, unknown currency"

  test("list, get, export and a refused cell", async () => {
    const { payments, rowOf } = paymentShop()
    render(
      <PaymentLayer>
        <ResourceTable resource={payments} rowActions={false} />
      </PaymentLayer>,
    )
    await screen.findByText("P-1")
    const listed = await act("Payments records", "list", {})
    expect(listed.result).toMatchObject({ rows: [{ amount: 1234 }, { amount: unknown }] })
    expect((await act("Payments records", "get", { id: 2 })).result).toMatchObject({ amount: unknown })
    const file = await act("Payments records", "export", { format: "csv" })
    expect(file.result).toMatchObject({ content: expect.stringContaining(unknown) })
    expect(JSON.stringify(file.result)).not.toMatch(/12\.34/u)
    const edited = await act("Payments list", "editCell", "2", "amount", 20)
    expect(edited.error).toContain("Its currency isn't known: ")
    expect(rowOf(2).amount).toBe(1234)
  })

  test("an action's run", async () => {
    const { refund, refunds, payments } = paymentShop()
    render(
      <PaymentLayer>
        <ResourceActionAgent action={refund} resource={payments} />
      </PaymentLayer>,
    )
    const refused = await act(refund.id, "run", { target: { id: 2 }, input: { amount: 5 } })
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("Its currency isn't known: ") })
    expect(refunds).toEqual([])
  })
})

const asked = () => {
  const ticket = z.object({ id: z.number(), status: z.string(), reason: z.nullish(z.string()) })
  const service = memoryService(ticket, {
    rows: [
      { id: 1, status: "open" },
      { id: 2, status: "cancelled", reason: "Late" },
    ],
  })
  const tickets = defineResource("asked-tickets", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      status: text({ label: "Status", required: true, column: { editable: true } }),
      reason: text({ label: "Reason", required: true, nullable: true, column: { editable: true } }),
    },
    hidden: { reason: (values) => values.status !== cancelled },
  })
  return { tickets, service }
}

describe("agents are asked for a field while its rule shows it", () => {
  const required = "This field is required."
  const hidden = "reason: the field isn't asked for with these values"

  test("create, update and a cell", async () => {
    const { tickets, service } = asked()
    render(
      <AmountLayer>
        <ResourceTable resource={tickets} rowActions={false} />
      </AmountLayer>,
    )
    await screen.findByText("cancelled")
    const create = (values: unknown) => act("Tickets records", "create", { values })
    expect((await create({ status: "cancelled" })).error).toContain(`reason: ${required}`)
    expect((await create({ status: "open", reason: "x" })).error).toContain(hidden)
    expect(service.rows()).toHaveLength(2)
    expect((await create({ status: "open" })).error).toBeUndefined()
    const update = (id: number, values: unknown) => act("Tickets records", "update", { id, values })
    expect((await update(1, { status: "cancelled" })).error).toContain(`reason: ${required}`)
    expect((await update(1, { reason: "x" })).error).toContain(hidden)
    expect((await update(2, { status: "open" })).error).toBeUndefined()
    expect(service.rows()[1]).toEqual({ id: 2, status: "open", reason: "Late" })
    expect((await act("Tickets list", "editCell", "1", "status", "cancelled")).error).toContain(`Reason: ${required}`)
    expect((await act("Tickets list", "editCell", "1", "reason", "x")).error).toContain("isn't asked for")
    expect(service.rows()[0]).toEqual({ id: 1, status: "open" })
  })

  test("an action's run", async () => {
    const { tickets } = asked()
    const sent: unknown[] = []
    const close = defineAction(tickets, {
      id: "asked-tickets.close",
      label: "Close",
      input: { kind: text({ required: true }), reason: text({ required: true }) },
      hidden: { reason: (values, { row }) => values.kind !== other || row.id === 2 },
      run: (_row, input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <AmountLayer>
        <ResourceActionAgent action={close} resource={tickets} />
      </AmountLayer>,
    )
    const run = (id: number, input: unknown) => act(close.id, "run", { target: { id }, input })
    expect((await run(1, { kind: "other" })).error).toContain(required)
    expect((await run(1, { kind: "late", reason: "x" })).error).toContain(hidden)
    expect(sent).toEqual([])
    expect((await run(2, { kind: "other" })).error).toBeUndefined()
    expect(sent).toEqual([{ kind: "other" }])
  })
})
