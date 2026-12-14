import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, test, vi } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  createSession,
  defineAction,
  defineBoard,
  defineErrors,
  defineResource,
  memoryRouter,
  memoryService,
  type MemoryRequest,
} from "../../src/index.ts"
import { DataLayer, useAction, useBoard, useResource, useResourceList } from "../../src/react/index.ts"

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
  const orders = defineResource<Order>()({ key: "orders", schema: order, service })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const session = createSession({ user: { id: "ana" }, can: () => true })
  const errors = defineErrors({ retry: { attempts: 0 } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataLayer client={client} session={session} router={memoryRouter("/orders")} errors={errors}>
      {children}
    </DataLayer>
  )
  return { service, orders, wrapper }
}

test("the record a request answers with goes to the cache, with no read of its own; the lists read again", async () => {
  const { service, orders, wrapper } = setup()
  const approve = defineAction({ id: "orders.approve", resource: orders, request: { path: "{id}/approve" } })
  const { result } = renderHook(
    () => {
      const record = useResource(orders, 1)
      const list = useResourceList(orders)
      const target = { kind: ActionTargetKind.row, row: { id: 1, status: "open" } as Order } as const
      return { record, list, action: useAction(approve, target) }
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
  const approve = defineAction({
    id: "orders.approve",
    resource: orders,
    request: { path: "{id}/approve", returns: z.object({ status: z.string() }) },
  })
  const { result } = renderHook(
    () => {
      const target = { kind: ActionTargetKind.row, row: { id: 1, status: "open" } as Order } as const
      return { record: useResource(orders, 1), action: useAction(approve, target) }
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
      into: { lost: { input: z.object({ reason: z.string().min(3) }) } },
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
