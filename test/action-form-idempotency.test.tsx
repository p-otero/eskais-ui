import { defineAction, defineApp, defineErrors, defineResource, Idempotency, restService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { data, number } from "@/components/ui/fields"

afterEach(cleanup)

const schema = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof schema>
const row: Order = { id: 1, total: 10 }

function backend() {
  const keys: (string | null)[] = []
  const written = new Map<string, unknown>()
  let loseNext = true
  const fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    if (init?.body === undefined) return Response.json([row])
    const key = headers.get("Idempotency-Key")
    keys.push(key)
    if (key !== null && !written.has(key)) written.set(key, init.body)
    if (loseNext) {
      loseNext = false
      return new Response(null, { status: 503 })
    }
    return Response.json(row)
  }
  return { fetch, keys, written, loseNext: () => (loseNext = true) }
}

function setup() {
  const server = backend()
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: restService<Order, number>("/api/orders", { fetch: server.fetch }),
    title: (order) => String(order.id),
    fields: {
      id: data(z.number()),
      total: number({ required: true }),
    },
  })
  const pay = defineAction(orders, {
    id: "orders.pay",
    label: "Pay",
    input: {
      amount: number({ required: true }),
    },
    idempotency: Idempotency.key,
    request: { path: "{id}/pay" },
  })
  const errors = defineErrors({ retry: { attempts: 0 } })
  function Layer({ children }: { children: ReactNode }) {
    return (
      <DataLayer app={defineApp({ resources: [orders] })} user={{ id: 1 }} client={new QueryClient()} errors={errors}>
        {children}
        <NavDialogs />
      </DataLayer>
    )
  }
  render(
    <Layer>
      <ResourceActionButton action={pay} on={row} />
    </Layer>,
  )
  return server
}

const user = () => userEvent.setup({ delay: null })

async function submit(amount: string) {
  const dialog = await screen.findByRole("dialog")
  const field = within(dialog).getByRole("textbox", { name: "Amount" })
  await user().clear(field)
  await user().type(field, amount)
  await user().click(within(dialog).getByRole("button", { name: "Pay" }))
}

async function openForm() {
  await user().click(await screen.findByRole("button", { name: "Pay" }))
  await screen.findByRole("dialog")
}

test("a dialog's second submit after a lost answer sends the same key, and the backend writes once", async () => {
  const server = setup()
  await openForm()
  await submit("25")
  await waitFor(() => {
    expect(server.keys).toHaveLength(1)
  })
  await screen.findByRole("dialog")
  await submit("25")
  await waitFor(() => {
    expect(server.keys).toHaveLength(2)
  })
  expect(server.keys[0]).toEqual(expect.any(String))
  expect(server.keys[1]).toBe(server.keys[0])
  expect(server.written.size).toBe(1)
})

test("a changed input after a lost answer gets a new key", async () => {
  const server = setup()
  await openForm()
  await submit("25")
  await waitFor(() => {
    expect(server.keys).toHaveLength(1)
  })
  await submit("30")
  await waitFor(() => {
    expect(server.keys).toHaveLength(2)
  })
  expect(server.keys[1]).not.toBe(server.keys[0])
  expect(server.written.size).toBe(2)
})
