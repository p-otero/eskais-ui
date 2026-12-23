import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { create, me } from "../src/actions"
import { ApiError, listTickets } from "../src/api"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test("shows the server's own sentences when a create fails", async () => {
  const short = await me.run(create, { input: { title: "ab", priority: "low" } })
  expect(short.ok || short.error.cause).toBeInstanceOf(ApiError)
  expect(short.ok || short.error.cause).toMatchObject({ fields: { title: "Title must be at least 3 characters." } })
  expect(await me.run(create, { input: { title: "Printer jam", priority: "low" } })).toMatchObject({
    ok: false,
    message: 'A ticket titled "Printer jam" already exists.',
  })
})

test("creates a ticket and shows it in the list", async () => {
  await me.run(create, { input: { title: "Projector flickers", priority: "high" } })
  const page = await listTickets({ page: 1 })
  expect(page.items[0]).toMatchObject({ title: "Projector flickers", priority: "high" })
})
