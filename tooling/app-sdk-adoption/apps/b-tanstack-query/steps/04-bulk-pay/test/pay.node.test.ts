import { defineApp } from "@eskais/app-sdk"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { payInvoices } from "../src/actions"
import { invoices } from "../src/resources"
import { createAppTest } from "@eskais/app-sdk/testing"

let app: ReturnType<typeof createAppTest>
let backend: Backend

beforeEach(() => {
  app = createAppTest(defineApp())
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  app.dispose()
  vi.unstubAllGlobals()
})

test("marks the selected invoices paid in one request", async () => {
  const list = app.list(invoices)
  const paid = app.list(invoices, { filter: { status: "paid" } })
  await app.settled()
  const rows = list.getState().rows.filter((row) => row.number === "INV-001" || row.number === "INV-002")
  const result = await app.action(payInvoices, { on: rows }).run()
  expect(result).toMatchObject({ ok: true, value: { succeeded: rows, failed: [] } })
  expect(backend.requests.filter((request) => request.line.startsWith("POST"))).toEqual([
    { line: "POST /api/invoices/batch-pay", body: { ids: [1, 2] } },
  ])
  await app.settled()
  expect(paid.getState().rows.map((row) => row.number)).toEqual(["INV-001", "INV-002", "INV-003", "INV-006"])
})
