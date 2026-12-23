import { defineBulkAction, defineResource, memoryRouter, memoryService, SelectionMode } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text } from "@/components/ui/fields"
import { ResourceTable } from "@/components/ui/resource-table"

afterEach(cleanup)

const agent = createAgent({ allow: () => true })

const schema = z.object({ id: z.number(), name: z.string() })
type Order = z.infer<typeof schema>

function ordersOf() {
  return defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: memoryService<Order, number>(schema, { rows: [{ id: 1, name: "Ana" }] }),
    title: (order) => order.name,
    fields: { id: data(z.number()), name: text() },
  })
}

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/orders")}
    >
      {children}
    </DataLayer>
  )
}

async function run(id: string, args: unknown) {
  await waitFor(() => expect(agent.snapshot().some((entry) => entry.label === id && !entry.offPage)).toBe(true))
  const entry = agent.snapshot().findLast((item) => item.label === id && !item.offPage && item.actions.includes("run"))!
  return agent.act({ steps: [{ ref: entry.ref, action: "run", args: [args] }] })
}

describe("a table offers its actions to agents with the part that loads", () => {
  test("bulk actions alone, with no row menu", async () => {
    const orders = ordersOf()
    const each = vi.fn(() => Promise.resolve())
    const archive = defineBulkAction(orders, { id: "orders.archive", label: "Archive", each })
    render(
      <Layer>
        <ResourceTable
          resource={orders}
          rowActions={false}
          bulkActions={[archive]}
          selection={SelectionMode.multiple}
        />
      </Layer>,
    )
    await screen.findByText("Ana")
    expect(screen.queryByRole("button", { name: /actions/iu })).toBeNull()
    expect((await run(archive.id, { target: { ids: [1] } })).ok).toBe(true)
    expect(each).toHaveBeenCalledTimes(1)
  })

  test("bulk actions on a table that selects nothing, so it has neither a menu nor a bar", async () => {
    const orders = ordersOf()
    const each = vi.fn(() => Promise.resolve())
    const archive = defineBulkAction(orders, { id: "orders.archive", label: "Archive", each })
    render(
      <Layer>
        <ResourceTable resource={orders} rowActions={false} bulkActions={[archive]} selection={SelectionMode.none} />
      </Layer>,
    )
    await screen.findByText("Ana")
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect((await run(archive.id, { target: { ids: [1] } })).ok).toBe(true)
    expect(each).toHaveBeenCalledTimes(1)
  })
})
