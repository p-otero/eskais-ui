import { defineApp, defineView, memoryRouter } from "@eskais/app-sdk"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { tickets } from "../src/resources"
import { pageSize } from "../src/types"
import { createAppTest } from "@eskais/app-sdk/testing"

let backend: Backend
let app: ReturnType<typeof createAppTest>
let detach: () => void = () => undefined

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
  app = createAppTest(defineApp())
})

// Workaround: `app.reset()` doesn't settle while a view is attached to a router, so each test gets its own app.
afterEach(() => {
  detach()
  app.dispose()
  vi.unstubAllGlobals()
})

function listAt(address: string) {
  const router = memoryRouter(address)
  const view = defineView(tickets, { size: pageSize })
  detach = view.attach({ router })
  return { router, view, list: app.list(tickets, { view }) }
}

const titles = (list: ReturnType<typeof listAt>["list"]) => list.getState().rows.map((row) => row.title)

test("reads the filters from the address and asks the server for them", async () => {
  const { view, list } = listAt("/?status=open&q=printer")
  await app.settled()
  expect(titles(list)).toEqual(["Printer jam", "Printer prints blank pages"])
  expect(view.getState()).toMatchObject({ filter: { status: "open" }, search: "printer" })
  expect(backend.requests.filter((line) => line.startsWith("GET /api/tickets?")).at(-1)).toContain("q=printer")
})

test("pages through the list and keeps the page in the address", async () => {
  const { router, view, list } = listAt("/")
  await app.settled()
  expect(titles(list)).toHaveLength(5)
  expect(list.getState().total).toEqual({ kind: "exact", value: 12 })
  view.setPage(2)
  await app.settled()
  expect(router.location().search).toBe("?page=2")
  expect(titles(list)[0]).toBe("Printer offline on floor 3")
})
