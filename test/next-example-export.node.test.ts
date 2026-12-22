// Spec: @vitest-environment node

import { afterEach, describe, expect, test, vi } from "vitest"

import { ExportOutcomeKind } from "../packages/app-sdk/src/entry/files.ts"
import { app } from "../apps/next-example/src/admin/app.ts"
import { exportDashboard } from "../apps/next-example/src/admin/dashboard-export.ts"
import { DashboardStatus } from "../apps/next-example/src/admin/dashboard-filter.ts"

afterEach(() => {
  vi.unstubAllGlobals()
})

const order = {
  id: 1,
  number: "SO-1",
  customerId: 1,
  status: "pending",
  total: 120,
  placedAt: "2026-12-01T10:00:00.000Z",
}

describe("next-example's dashboard export", () => {
  test("runs headless through app.as(user).run, and gives the file it made to the screen", async () => {
    expect(typeof document).toBe("undefined")
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json({ items: [order], total: 1 }))),
    )
    const result = await app.as({ id: 1, name: "Ada", role: "admin", permissions: [] }).run(exportDashboard, {
      input: { status: DashboardStatus.all },
    })
    if (!result.ok) throw new Error(result.message)
    expect(result.value.kind).toBe(ExportOutcomeKind.file)
  })
})
