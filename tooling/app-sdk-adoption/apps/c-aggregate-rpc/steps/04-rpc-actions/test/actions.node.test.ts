import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { archiveProject } from "../src/actions"
import { forgetState, readState } from "../src/api"
import { ActionFailure, defineApp } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"

let app: ReturnType<typeof createAppTest>
let backend: Backend

beforeEach(() => {
  app = createAppTest(defineApp())
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
  forgetState()
})

afterEach(() => {
  app.dispose()
  vi.unstubAllGlobals()
})

test("shows the server's sentence when a call is refused, and the new state when it runs", async () => {
  const archive = app.action(archiveProject)
  expect(await archive.run({ projectId: "atlas" })).toMatchObject({ ok: false, reason: ActionFailure.invalid })
  expect(archive.getState().errorText).toBe("Atlas has 4 open tasks: close them first.")
  await archive.run({ projectId: "beacon" })
  expect(archive.getState().errorText).toBeUndefined()
  expect((await readState()).projects.map((project) => project.name)).toEqual(["Atlas", "Comet"])
  expect(backend.requests.filter((request) => request.line === "POST /api/rpc/archiveProject")).toHaveLength(2)
})
