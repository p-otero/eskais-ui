import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend } from "../server/backend"
import { invoices } from "../src/resources"
import { defineApp } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"

let app: ReturnType<typeof createAppTest>

beforeEach(() => {
  app = createAppTest(defineApp())
  vi.stubGlobal("fetch", createBackend().fetch)
})

afterEach(() => {
  app.dispose()
  vi.unstubAllGlobals()
})

test("lists the invoices and filters them by status", async () => {
  const all = app.list(invoices)
  const paid = app.list(invoices, { filter: { status: "paid" } })
  await app.settled()
  expect(all.getState().rows).toHaveLength(6)
  expect(paid.getState().rows.map((row) => row.number)).toEqual(["INV-003", "INV-006"])
})
