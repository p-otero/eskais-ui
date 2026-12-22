import { describe, expect, test, vi } from "vitest"

import { backendRewrites, createBackendClient, safeNextPath } from "../../src/entry/auth.ts"
import { defineErrors, ErrorReason, ServiceErrorKind, ServiceFailure } from "../../src/index.ts"
import { joinUrl } from "../../src/backend/backend.ts"
import { signInHref } from "../../src/backend/next-path.ts"

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

async function failureOf(promise: Promise<unknown>): Promise<ServiceFailure> {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (!(caught instanceof ServiceFailure)) throw new Error(`Expected a ServiceFailure, got ${String(caught)}`)
  return caught
}

describe("createBackendClient", () => {
  test("joins the base and the path, repeats list params, sends JSON and reads it back", async () => {
    const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(json(201, { id: 7 })))
    const backend = createBackendClient({ baseUrl: "https://api.example.com/", fetch })
    const created = await backend.post<{ id: number }>(
      "/api/tasks",
      { title: "Ship" },
      { query: { tag: ["a", "b"], q: "" } },
    )
    expect(created).toEqual({ id: 7 })
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe("https://api.example.com/api/tasks?tag=a&tag=b")
    expect(init?.method).toBe("POST")
    expect(init?.body).toBe(JSON.stringify({ title: "Ship" }))
    expect(init?.credentials).toBe("same-origin")
    expect(init?.headers).toMatchObject({ accept: "application/json", "content-type": "application/json" })
  })

  test("an empty answer and a 204 read as undefined; a FormData body goes as it is", async () => {
    const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(null, { status: 204 })),
    )
    const backend = createBackendClient({ fetch })
    const form = new FormData()
    form.set("file", "x")
    await expect(backend.post("/api/uploads", form)).resolves.toBeUndefined()
    const init = fetch.mock.calls[0]![1]
    expect(init?.body).toBe(form)
    expect(init?.headers).not.toHaveProperty("content-type")
    expect(fetch.mock.calls[0]![0]).toBe("/api/uploads")
  })

  test("a plain REST validation error keeps its fields and code", async () => {
    const backend = createBackendClient({
      fetch: () =>
        Promise.resolve(
          json(422, {
            message: "Validation failed.",
            code: "validation_failed",
            errors: [{ field: "title", code: "required", message: "Title is required." }],
          }),
        ),
    })
    const failure = await failureOf(backend.post("/api/tasks", {}))
    expect(failure.error).toMatchObject({
      kind: ServiceErrorKind.validation,
      status: 422,
      code: "validation_failed",
      fields: [{ path: "title", code: "required", message: "Title is required." }],
    })
  })

  test("a Spring validation error names its nested properties", async () => {
    const backend = createBackendClient({
      fetch: () =>
        Promise.resolve(
          json(400, { errors: [{ entity: "PurchaseOrder", property: "lines[0].quantity", message: "Too few." }] }),
        ),
    })
    const failure = await failureOf(backend.get("/api/purchaseOrders/1"))
    expect(failure.error.fields).toEqual([{ path: "lines[0].quantity", message: "Too few." }])
  })

  test("a 401 is unauthorized, a 429 carries when to retry, and a network failure is a network error", async () => {
    const answers = [
      json(401, { message: "Not signed in.", code: "unauthenticated" }),
      json(429, { message: "Too many requests.", code: "rate_limited" }, { "retry-after": "3" }),
    ]
    const backend = createBackendClient({
      fetch: () => {
        const next = answers.shift()
        return next ? Promise.resolve(next) : Promise.reject(new TypeError("Failed to fetch"))
      },
    })
    expect((await failureOf(backend.get("/api/tasks"))).error.reason).toBe(ErrorReason.unauthorized)
    expect((await failureOf(backend.get("/api/tasks"))).error.retryAt).toBeGreaterThan(Date.now())
    expect((await failureOf(backend.get("/api/tasks"))).error.kind).toBe(ServiceErrorKind.network)
  })

  test("with `errors`, the backend's codes give the failure its reason", async () => {
    const errors = defineErrors({ codes: { version_conflict: { reason: ErrorReason.editConflict } } })
    const backend = createBackendClient({
      errors,
      fetch: () => Promise.resolve(json(409, { message: "Changed.", code: "version_conflict", current: { id: 1 } })),
    })
    const failure = await failureOf(backend.patch("/api/tasks/1", { title: "x" }))
    expect(failure.error).toMatchObject({ reason: ErrorReason.editConflict, current: { id: 1 } })
  })

  test("headers are read on every call and win over the defaults", async () => {
    let token = "a"
    const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(json(200, {})))
    const backend = createBackendClient({ fetch, headers: () => ({ authorization: `Bearer ${token}` }) })
    await backend.get("/api/me")
    token = "b"
    await backend.get("/api/me", { headers: { accept: "text/csv" } })
    expect(fetch.mock.calls[0]![1]?.headers).toMatchObject({ authorization: "Bearer a" })
    expect(fetch.mock.calls[1]![1]?.headers).toMatchObject({ authorization: "Bearer b", accept: "text/csv" })
  })
})

describe("paths", () => {
  test("joinUrl puts one slash between the base and the path", () => {
    expect(joinUrl("https://api.test/", "api/x")).toBe("https://api.test/api/x")
    expect(joinUrl("", "/api/x", new URLSearchParams("a=1"))).toBe("/api/x?a=1")
  })

  test("safeNextPath keeps a path on this origin and drops anything that would leave it", () => {
    expect(safeNextPath("/projects/1?status=todo#top")).toBe("/projects/1?status=todo#top")
    expect(safeNextPath(["/tickets", "/other"])).toBe("/tickets")
    for (const raw of [
      "//evil.example",
      "/\\evil.example",
      "/.//evil.example",
      "/%2e//evil.example",
      "/%2E/%2e//evil.example",
      "/a/..//evil.example",
      "/./\\evil.example",
      "https://evil.example/",
      "javascript:alert(1)",
      "/\t/evil.example",
      "projects",
      "",
      undefined,
      42,
    ])
      expect(safeNextPath(raw, "/home")).toBe("/home")
  })

  test("signInHref carries the page asked for, and nothing for the home page or an unsafe one", () => {
    expect(signInHref("/sign-in", "/projects/1?x=1")).toBe("/sign-in?next=%2Fprojects%2F1%3Fx%3D1")
    expect(signInHref("/sign-in", "/")).toBe("/sign-in")
    expect(signInHref("/sign-in", "//evil.example")).toBe("/sign-in")
    expect(signInHref("/sign-in?lang=es", "/a")).toBe("/sign-in?lang=es&next=%2Fa")
  })

  test("backendRewrites proxies each prefix to the same path on the backend", () => {
    expect(backendRewrites("http://localhost:4010/")).toEqual([
      { source: "/api/:path*", destination: "http://localhost:4010/api/:path*" },
    ])
    expect(backendRewrites("https://b.test", ["/api/", "files"])).toEqual([
      { source: "/api/:path*", destination: "https://b.test/api/:path*" },
      { source: "/files/:path*", destination: "https://b.test/files/:path*" },
    ])
  })
})
