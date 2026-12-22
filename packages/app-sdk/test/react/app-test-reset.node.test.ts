// Spec: @vitest-environment node

import { expect, test } from "vitest"
import { z } from "zod"

import { ActionStatus } from "../../src/core/constants.ts"
import { data, defineAction, defineApp, defineResource, memoryService, textField } from "../../src/index.ts"
import { createAppTest } from "../../src/testing/index.ts"

const order = z.object({ id: z.number(), status: z.string() })
type Order = z.infer<typeof order>
const seed = () => [{ id: 1, status: "open" }]

test("reset aborts the runs in flight, so a late answer neither writes the fixtures nor shows", async () => {
  const service = memoryService<Order, number>(order, { rows: seed() })
  const orders = defineResource("reset-orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.status,
    fields: {
      id: data(z.number()),
      status: textField(),
    },
  })
  const gate = Promise.withResolvers<void>()
  const close = defineAction(orders, {
    id: "orders.close",
    run: async (row, _input, context) => {
      await gate.promise
      await service.update(row.id, { status: "closed" }, context)
    },
  })
  const app = defineApp({ resources: [orders], actions: [close] })
  const tester = createAppTest(app, { as: { id: 1 } })
  const action = tester.action(close, { on: { id: 1, status: "open" } })
  const running = action.run()
  await tester.reset()
  gate.resolve()
  const ran = await running
  expect(ran).toMatchObject({ ok: false })
  await tester.settled()
  expect(action.getState().status).toBe(ActionStatus.idle)
  expect(service.rows()).toEqual(seed())
  tester.dispose()
})
