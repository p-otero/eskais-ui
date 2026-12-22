// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { expect, test } from "vitest"
import { z } from "zod"

import { createSession, data, defineResource, memoryService, numberField, ServiceErrorKind } from "../../src/index.ts"
import { createResourceList } from "../../src/react/list-controller.ts"

const order = z.object({ id: z.number(), total: z.number() })

const holds = (permissions: string[]) => createSession({ user: { id: 1 }, permissions })

test("a list honours the resource's can for reading: a person without the permission reads nothing", async () => {
  const service = memoryService(order, { rows: [{ id: 1, total: 10 }] })
  const read = { calls: 0 }
  const counted = {
    ...service,
    list: (...args: Parameters<typeof service.list>) => (read.calls++, service.list(...args)),
  }
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: counted,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      total: numberField({ required: true }),
    },
    can: { list: ({ has }) => has("orders.read") },
  })
  const client = new QueryClient()

  const denied = createResourceList(orders, { client, session: holds([]) })
  await denied.settled()
  expect(read.calls).toBe(0)
  expect(denied.getState().rows).toEqual([])
  expect(denied.getState().error).toMatchObject({
    kind: ServiceErrorKind.forbidden,
    message: "You don't have permission",
  })

  const reader = createResourceList(orders, { client, session: holds(["orders.read"]) })
  await reader.settled()
  expect(reader.getState().rows).toHaveLength(1)
})
