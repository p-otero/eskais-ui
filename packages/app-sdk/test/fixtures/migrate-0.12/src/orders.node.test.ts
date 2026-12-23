import { createSession } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/react"
import { expect, test } from "vitest"

import { orders } from "./orders"

test("lists the orders", async () => {
  const app = createAppTest({ session: createSession({ user: { id: 1 } }) })
  const list = app.list(orders)
  await app.settled()
  expect(list.getState().rows).toEqual([])
  app.dispose()
})
