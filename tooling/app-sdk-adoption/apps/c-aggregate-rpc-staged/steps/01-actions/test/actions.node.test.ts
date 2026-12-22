import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { archiveProject, me } from "../src/actions"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const project = (name: string) => backend.projects().find((row) => row.name === name)!

test("shows the server's sentence when a call is refused, and the new state when it runs", async () => {
  expect(await me.run(archiveProject, { on: project("Atlas") })).toMatchObject({
    ok: false,
    message: "Atlas has 4 open tasks: close them first.",
  })
  await me.run(archiveProject, { on: project("Beacon") })
  expect(backend.projects().map((row) => row.name)).toEqual(["Atlas", "Comet"])
  expect(backend.requests.filter((request) => request.line === "POST /api/rpc/archiveProject")).toHaveLength(2)
})
