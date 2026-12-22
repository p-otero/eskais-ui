import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { archive, me, pay } from "../src/actions"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const invoice = (number: string) => backend.invoices().find((row) => row.number === number)!

test("archives a paid invoice, and shows the server's sentence when it can't", async () => {
  await me.run(archive, { on: invoice("INV-003") })
  expect(backend.invoices().map((row) => row.number)).not.toContain("INV-003")
  expect(await me.run(archive, { on: invoice("INV-001") })).toMatchObject({
    ok: false,
    message: "INV-001 is still open: mark it paid before archiving it.",
  })
  expect(backend.invoices().map((row) => row.number)).toContain("INV-001")
})

test("marks the selected invoices paid in one request", async () => {
  const rows = [invoice("INV-001"), invoice("INV-002")]
  expect(await me.run(pay, { on: rows })).toMatchObject({ ok: true, value: { succeeded: rows, failed: [] } })
  expect(backend.requests.filter((request) => request.line.startsWith("POST"))).toEqual([
    { line: "POST /api/invoices/batch-pay", body: { ids: [1, 2] } },
  ])
  expect(
    backend
      .invoices()
      .filter((row) => row.status === "paid")
      .map((row) => row.number),
  ).toEqual(["INV-001", "INV-002", "INV-003", "INV-006"])
})
