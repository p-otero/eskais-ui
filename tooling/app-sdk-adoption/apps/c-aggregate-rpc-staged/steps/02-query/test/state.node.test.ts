import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { appState } from "../src/api"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test("reads the whole state once, and a refresh with nothing new keeps it with a 304", async () => {
  const first = await appState.load()
  expect(await appState.load()).toEqual(first)
  expect(backend.requests.filter((request) => request.line === "GET /api/state")).toHaveLength(2)
  expect(backend.requests.at(-1)).toMatchObject({ ifNoneMatch: '"v1"', status: 304 })
  expect(first.projects.map((project) => project.name)).toEqual(["Atlas", "Beacon", "Comet"])
})
