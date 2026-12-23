import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend } from "../server/backend"
import { errors } from "../src/app"
import { tickets } from "../src/resources"

beforeEach(() => {
  vi.stubGlobal("fetch", createBackend().fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const create = (title: string) =>
  tickets.service.create({ title, priority: "low" }, { signal: AbortSignal.timeout(5000) }).then(
    () => undefined,
    (error: unknown) => errors.classify(error),
  )

test("shows the server's own sentences when a create fails", async () => {
  const short = await create("ab")
  expect(short === undefined ? {} : errors.fieldTexts(short)).toEqual({ title: "Title must be at least 3 characters." })
  const taken = await create("Printer jam")
  expect(taken === undefined ? "" : errors.text(taken)).toBe('A ticket titled "Printer jam" already exists.')
})
