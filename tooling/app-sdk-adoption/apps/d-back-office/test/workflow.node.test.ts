import { ActionFailure, DecisionKind } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { locale } from "../src/admin/locale"
import { backOffice } from "../src/admin/back-office"
import { orders, orderWorkflow } from "../src/admin/resources"
import type { Order } from "../src/admin/schemas"

let backend: Backend
let app: ReturnType<typeof createAppTest>

const agent = "u1"
const manager = "u2"

beforeEach(() => {
  backend = createBackend()
  app = createAppTest(backOffice, { locale, as: backend.signIn(agent) })
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  app.dispose()
  vi.unstubAllGlobals()
})

const as = (person: string) => app.as(backend.signIn(person))
const order = (id: number) => backend.rows("orders").find((row) => row.id === id) as unknown as Order
const on = (row: Order) => ({ on: row }) as const

test("the approvals screen lists only the orders waiting for one", async () => {
  const waiting = app.list(orders, { filter: { status: "submitted" } })
  await app.settled()
  expect(
    waiting
      .getState()
      .rows.map((row) => row.number)
      .toSorted(),
  ).toEqual(["SO-1001", "SO-1002", "SO-1005"])
})

test("an agent can't approve a large order and is told why", () => {
  const approve = as(agent).action(orderWorkflow.actions.approve, on(order(2)))
  expect(approve.getState().decision).toMatchObject({
    kind: DecisionKind.denied,
    reason: "Orders over €1,000 need a manager.",
  })
})

test("an agent approves a small order", async () => {
  await as(agent)
    .action(orderWorkflow.actions.approve, on(order(1)))
    .run()
  expect(order(1).status).toBe("approved")
})

test("a manager rejects an order with a reason", async () => {
  await as(manager)
    .action(orderWorkflow.actions.reject, on(order(5)))
    .run({ reason: "Over the customer's credit" })
  expect(order(5)).toMatchObject({ status: "rejected", reason: "Over the customer's credit" })
})

test("an order over €10,000 needs two managers", async () => {
  expect(
    await backOffice.as(backend.signIn(manager)).run(orderWorkflow.actions.approve, { on: order(5), input: undefined }),
  ).toMatchObject({
    ok: false,
    reason: ActionFailure.pending,
    message: "Approved by you: it waits for a second manager.",
  })
  expect(order(5)).toMatchObject({ status: "submitted", approvedBy: ["u2"] })
  await as("u3")
    .action(orderWorkflow.actions.approve, on(order(5)))
    .run()
  expect(order(5)).toMatchObject({ status: "approved", approvedBy: ["u2", "u3"] })
})

test("a manager can't approve the same order twice", async () => {
  await backend.fetch("/api/orders/5", { method: "PATCH", body: JSON.stringify({ approvedBy: ["u2"] }) })
  const approve = as(manager).action(orderWorkflow.actions.approve, on(order(5)))
  expect(approve.getState().decision).toMatchObject({ kind: DecisionKind.denied })
})
