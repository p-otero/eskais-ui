import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, test, vi } from "vitest"
import { z } from "zod"

import {
  choiceField,
  data,
  defineAction,
  defineApp,
  defineErrors,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  textField,
  type MemoryRequest,
} from "../../src/index.ts"
import { defineBoard } from "../../src/entry/features.ts"
import { DataLayer, useAction, useResource, useResourceList } from "../../src/react/index.ts"
import { useBoard } from "../../src/react/entry/features.ts"

const order = z.object({ id: z.number(), status: z.enum(["open", "approved", "lost"]), reason: z.string().optional() })
type Order = z.infer<typeof order>

function setup(approve: MemoryRequest<Order> = () => ({ status: "approved" })) {
  const service = memoryService<Order, number>(order, {
    rows: [
      { id: 1, status: "open" },
      { id: 2, status: "open" },
    ],
    requests: {
      "{id}/approve": approve,
      "{id}/move": (body) => ({ status: body.status, reason: body.reason }),
    },
  })
  const orders = defineResource<Order>()("orders", {
    one: "Order",
    other: "Orders",
    schema: order,
    service,
    title: (row) => row.reason ?? String(row.id),
    fields: {
      id: data(z.number()),
      status: choiceField(defineValues({ open: "Open", approved: "Approved", lost: "Lost" }), { required: true }),
      reason: textField(),
    },
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const errors = defineErrors({ retry: { attempts: 0 } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataLayer
      client={client}
      app={defineApp({})}
      user={{ id: "ana" }}
      router={memoryRouter("/orders")}
      errors={errors}
    >
      {children}
    </DataLayer>
  )
  return { service, orders, wrapper }
}

test("the record a request answers with goes to the cache, with no read of its own; the lists read again", async () => {
  const { service, orders, wrapper } = setup()
  const approve = defineAction(orders, { id: "orders.approve", request: { path: "{id}/approve" } })
  const { result } = renderHook(
    () => {
      const record = useResource(orders, 1)
      const list = useResourceList(orders)
      const target: Order = { id: 1, status: "open" }
      return { record, list, action: useAction(approve, { on: target }) }
    },
    { wrapper },
  )
  await waitFor(() => {
    expect(result.current.record.row?.status).toBe("open")
    expect(result.current.list.rows).toHaveLength(2)
  })
  const get = vi.spyOn(service, "get")
  const list = vi.spyOn(service, "list")
  await act(() => result.current.action.run(undefined))
  expect(result.current.record.row?.status).toBe("approved")
  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(1)
    expect(result.current.list.rows[0]?.status).toBe("approved")
  })
  expect(get).not.toHaveBeenCalled()
})

test("a request that answers something else has the record read again", async () => {
  const { service, orders, wrapper } = setup()
  const approve = defineAction(orders, {
    id: "orders.approve",
    request: { path: "{id}/approve", returns: z.object({ status: z.string() }) },
  })
  const { result } = renderHook(
    () => {
      const target: Order = { id: 1, status: "open" }
      return { record: useResource(orders, 1), action: useAction(approve, { on: target }) }
    },
    { wrapper },
  )
  await waitFor(() => {
    expect(result.current.record.row?.status).toBe("open")
  })
  const get = vi.spyOn(service, "get")
  await act(() => result.current.action.run(undefined))
  expect(get).toHaveBeenCalled()
})

test("a board's move takes what the column asks, and a missing answer fails on its field with the card put back", async () => {
  const { service, orders, wrapper } = setup()
  const board = defineBoard(orders, {
    groupBy: "status",
    move: {
      request: { path: "{id}/move" },
      into: { lost: { input: { reason: textField({ required: true, minLength: 3 }) } } },
    },
  })
  const { result } = renderHook(() => useBoard(board), { wrapper })
  await waitFor(() => {
    expect(result.current.rows).toHaveLength(2)
  })
  const row = result.current.rows[0]!
  expect(result.current.stepTo(row, "lost")?.asks).toBe(true)
  expect(result.current.stepTo(row, "approved")?.asks).toBe(false)
  await act(async () => {
    await expect(result.current.move(row, "lost")).rejects.toMatchObject({ fields: [{ path: "reason" }] })
  })
  expect(service.rows()[0]?.status).toBe("open")
  await waitFor(() => {
    expect(result.current.lists.open).toHaveLength(2)
  })
  await act(() => result.current.move(row, "lost", { input: { reason: "Too late" } }))
  expect(service.rows()[0]).toMatchObject({ status: "lost", reason: "Too late" })
  await waitFor(() => {
    expect(result.current.lists.lost).toHaveLength(1)
  })
})
