import { QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import { createBackendClient } from "../../src/entry/auth.ts"
import {
  ActionFailure,
  defineAction,
  defineApp,
  defineErrors,
  ErrorFormat,
  ErrorReason,
  httpServiceError,
  memoryRouter,
  restService,
  ServiceErrorKind,
  ServiceFailure,
  textField,
  type ErrorParser,
} from "../../src/index.ts"
import { isRecord } from "../../src/core/guards.ts"
import { DataLayer, useActionForm } from "../../src/react/index.ts"
import { failure, signal } from "../fixtures.ts"

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const invalid = {
  error: { code: "invalid", message: "Check the fields.", fields: { company_name: "Required.", email: ["Taken."] } },
}
const stale = { error: { code: "stale", message: "Someone saved first.", current: { id: 1, version: 4 } } }

async function rejectionOf(promise: Promise<unknown>): Promise<ServiceFailure> {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (!(caught instanceof ServiceFailure)) throw new Error(`Expected a ServiceFailure, got ${String(caught)}`)
  return caught
}

describe("an error under `error`", () => {
  test("the backend client reads its code, sentence and fields", async () => {
    const backend = createBackendClient({ fetch: () => Promise.resolve(json(422, invalid)) })
    const { error } = await rejectionOf(backend.put("/api/settings", { company_name: "" }))
    expect(error).toMatchObject({
      kind: ServiceErrorKind.validation,
      code: "invalid",
      serverMessage: "Check the fields.",
      fields: [
        { path: "company_name", message: "Required." },
        { path: "email", message: "Taken." },
      ],
    })
  })

  test("a conflict keeps the server's record", async () => {
    const backend = createBackendClient({ fetch: () => Promise.resolve(json(409, stale)) })
    const { error } = await rejectionOf(backend.patch("/api/settings", {}))
    expect(error).toMatchObject({ code: "stale", current: { id: 1, version: 4 } })
    const tasks = restService<{ id: number }, number>("/api/tasks", {
      fetch: () => Promise.resolve(json(409, stale)),
      errorFormat: ErrorFormat.rest,
    })
    expect(await failure(tasks.update(1, {}, { signal: signal() }))).toMatchObject({
      reason: ErrorReason.editConflict,
      current: { id: 1, version: 4 },
    })
  })

  test("a REST service reads the same body", async () => {
    const tasks = restService<{ id: number }, number>("/api/tasks", {
      fetch: () => Promise.resolve(json(422, invalid)),
    })
    expect(await failure(tasks.create({}, { signal: signal() }))).toMatchObject({
      serverMessage: "Check the fields.",
      fields: [{ path: "company_name" }, { path: "email" }],
    })
  })

  test("an action over the backend puts each field's error at its field", async () => {
    const backend = createBackendClient({ fetch: () => Promise.resolve(json(422, invalid)) })
    const save = defineAction({
      id: "settings.save",
      input: {
        company_name: textField(),
        email: textField(),
      },
      run: (input) => backend.put("/api/settings", input),
    })
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer
        client={client}
        app={defineApp({})}
        user={{ id: "ana" }}
        router={memoryRouter("/settings")}
        errors={defineErrors({ retry: { attempts: 0 } })}
      >
        {children}
      </DataLayer>
    )
    const { result } = renderHook(() => useActionForm(save), { wrapper })
    let outcome: Awaited<ReturnType<typeof result.current.submit>> | undefined
    await act(async () => {
      outcome = await result.current.submit({ company_name: "", email: "ana@x.es" })
    })
    expect(outcome).toMatchObject({ ok: false, reason: ActionFailure.invalid, message: "Check the fields." })
    expect(result.current.fieldErrors).toEqual({ company_name: "Required.", email: "Taken." })
  })
})

const ownShape: ErrorParser = ({ status, body }) => {
  const said = isRecord(body) && isRecord(body.problem) ? body.problem : {}
  return httpServiceError(status, { message: said.text, errors: [{ field: said.bad, message: "Wrong." }] })
}

describe("createBackendClient's errorFormat", () => {
  test("is the same parser a REST service takes", async () => {
    const body = { problem: { text: "Nope.", bad: "title" } }
    const backend = createBackendClient({ fetch: () => Promise.resolve(json(422, body)), errorFormat: ownShape })
    const { error } = await rejectionOf(backend.post("/api/tasks", {}))
    expect(error).toMatchObject({ serverMessage: "Nope.", fields: [{ path: "title", message: "Wrong." }] })
    const tasks = restService<{ id: number }, number>("/api/tasks", {
      fetch: () => Promise.resolve(json(422, body)),
      errorFormat: ownShape,
    })
    expect(await failure(tasks.create({}, { signal: signal() }))).toMatchObject(error)
  })

  test("a preset's name works too", async () => {
    const backend = createBackendClient({
      fetch: () => Promise.resolve(json(428, { message: "Send the version." })),
      errorFormat: ErrorFormat.rest,
    })
    const { error } = await rejectionOf(backend.put("/api/tasks/1", {}))
    expect(error).toMatchObject({ code: "precondition_required", reason: ErrorReason.conflict })
  })
})
