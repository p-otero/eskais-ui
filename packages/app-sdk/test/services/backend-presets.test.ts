import { describe, expect, test } from "vitest"

import {
  bodyVersion,
  defineErrors,
  defineLocale,
  ErrorFormat,
  ErrorReason,
  HttpMethod,
  ifMatchVersion,
  restErrors,
  restService,
  ServiceErrorKind,
} from "../../src/index.ts"
import { springErrors, springService } from "../../src/entry/spring.ts"
import { HttpErrorCode } from "../../src/errors/formats.ts"
import { TargetKind } from "../../src/index.ts"
import { VersionConflict } from "../../src/concurrency/transport.ts"
import { VersionRead } from "../../src/core/constants.ts"
import { isString } from "../../src/core/guards.ts"
import { failure, signal } from "../fixtures.ts"

type Task = { id: number; title: string; version: number }
type Product = { id: number; sku: string; version: number }

type Call = { url: URL; method: string; headers: Headers; body: unknown }

function fakeFetch(answer: (call: Call) => Response) {
  const calls: Call[] = []
  const send: typeof fetch = (input, init) => {
    const url = new URL(input instanceof URL ? input.href : input instanceof Request ? input.url : input, "http://x")
    const raw = init?.body
    const call = {
      url,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: isString(raw) ? (JSON.parse(raw) as unknown) : undefined,
    }
    calls.push(call)
    return Promise.resolve(answer(call))
  }
  return { send, calls }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

const context = () => ({ signal: signal() })

const titles: Record<string, string> = { title: "El título" }

const restValidation = {
  message: "Validation failed.",
  code: "validation_failed",
  errors: [{ field: "title", code: "required", message: "Title is required." }],
}
const signInRefused = {
  message: "Validation failed.",
  code: "validation_failed",
  errors: [{ field: "email", code: "unknown_email", message: "No account with this email." }],
}
const staleTask = {
  message: "This task was changed by someone else.",
  code: "version_conflict",
  current: { id: 1, title: "Ship it", version: 3 },
}
const springValidation = {
  errors: [{ entity: "Product", property: "sku", invalidValue: "WN-M6", message: "SKU is already in use." }],
}
const springOrderValidation = {
  errors: [
    { entity: "PurchaseOrder", property: "lines[2].quantity", invalidValue: 0, message: "Must be at least 1." },
    { entity: "PurchaseOrder", property: "lines", invalidValue: [], message: "Add at least one line." },
  ],
}
const springImportValidation = {
  errors: [{ entity: "Product", property: "rows[2].sku", invalidValue: "", message: "SKU is required." }],
}
const springStale = {
  timestamp: "2027-03-15T09:00:00.000Z",
  status: 412,
  error: "Precondition Failed",
  message: "This product was changed by someone else.",
  path: "/api/products/1",
}
const springMissingVersion = {
  timestamp: "2027-03-15T09:00:00.000Z",
  status: 428,
  error: "Precondition Required",
  message: "Send If-Match with the version you edited.",
  path: "/api/products/1",
}
const springNotFound = {
  timestamp: "2027-03-15T09:00:00.000Z",
  status: 404,
  error: "Not Found",
  message: "Product not found.",
  path: "/api/products/99",
}

const spanish = defineLocale("es", {
  messages: {
    errors: {
      validation: "Revisa los campos marcados.",
      codes: {
        required: "{field} es obligatorio.",
        unknown_email: "No hay ninguna cuenta con este correo.",
        not_found: "La tarea no existe.",
        precondition_required: "Vuelve a abrir el registro antes de guardarlo.",
      },
    },
  },
})

describe("ErrorFormat.rest", () => {
  test("reads a 422's field errors with their codes, and words each code from the locale", async () => {
    const { send } = fakeFetch(() => json(restValidation, 422))
    const tasks = restService<Task, number>("/api/tasks", { fetch: send, errorFormat: ErrorFormat.rest })
    const error = await failure(tasks.create({ title: "" }, context()))
    expect(error).toMatchObject({
      kind: ServiceErrorKind.validation,
      code: HttpErrorCode.validationFailed,
      status: 422,
      fields: [{ path: "title", code: "required", message: "Title is required." }],
    })
    const errors = defineErrors()
    expect(errors.fieldTexts(error, spanish, (path) => titles[path])).toEqual({
      title: "El título es obligatorio.",
    })
    expect(errors.text(errors.classify(error), spanish)).toBe("Validation failed.")
    expect(errors.fieldTexts(error)).toEqual({ title: "Title is required." })
  })

  test("a sign-in's unknown_email gets the catalog's message, and a code without one keeps the server's", () => {
    const errors = defineErrors()
    const error = restErrors({ status: 422, body: signInRefused })
    expect(errors.fieldTexts(error, spanish)).toEqual({ email: "No hay ninguna cuenta con este correo." })
    expect(errors.fieldText({ path: "email", code: "taken", message: "Taken." }, spanish)).toBe("Taken.")
  })

  test("other errors keep their message and code; a code's own policy wins over the catalog", () => {
    const forbidden = restErrors({
      status: 403,
      body: { message: "You don't have permission to do this.", code: "forbidden" },
    })
    expect(forbidden).toMatchObject({ kind: ServiceErrorKind.forbidden, code: "forbidden" })
    const missing = restErrors({ status: 404, body: { message: "Task not found.", code: "not_found" } })
    const errors = defineErrors()
    expect(errors.text(errors.classify(missing), spanish)).toBe("La tarea no existe.")
    const own = defineErrors({ codes: { not_found: { message: "Gone." } } })
    expect(own.text(own.classify(missing), spanish)).toBe("Gone.")
  })

  test("a 429 says when it may run again from Retry-After", () => {
    const before = Date.now()
    const error = restErrors({
      status: 429,
      body: { message: "Too many requests.", code: "rate_limited" },
      headers: new Headers({ "Retry-After": "30" }),
    })
    expect(error).toMatchObject({ code: "rate_limited", retryable: true, reason: ErrorReason.rateLimited })
    expect(error.retryAt).toBeGreaterThanOrEqual(before + 30_000)
  })

  test("the version goes in the body, and a 409 version_conflict is an edit conflict with the server's record", async () => {
    const { send, calls } = fakeFetch(() => json(staleTask, 409))
    const tasks = restService<Task, number>("/api/tasks", {
      fetch: send,
      errorFormat: ErrorFormat.rest,
      version: bodyVersion(),
    })
    expect(tasks.versionOf?.({ id: 1, title: "Ship", version: 2 })).toBe(2)
    const error = await failure(tasks.update(1, { title: "Ship" }, { ...context(), version: 2 }))
    expect(calls[0]!.body).toEqual({ title: "Ship", version: 2 })
    expect(calls[0]!.headers.get("if-match")).toBeNull()
    expect(error).toMatchObject({
      kind: ServiceErrorKind.conflict,
      reason: ErrorReason.editConflict,
      code: HttpErrorCode.versionConflict,
      current: staleTask.current,
    })
  })

  test("a body version's record can sit under another field", async () => {
    const { send } = fakeFetch(() => json({ message: "Changed.", code: "stale", latest: { id: 1, version: 4 } }, 409))
    const tasks = restService<Task, number>("/api/tasks", {
      fetch: send,
      version: bodyVersion("version", { current: "latest" }),
    })
    const error = await failure(tasks.update(1, { title: "x" }, { ...context(), version: 3 }))
    expect(error).toMatchObject({ reason: ErrorReason.editConflict, current: { id: 1, version: 4 } })
  })
})

describe("ErrorFormat.spring", () => {
  test("reads Spring Data REST's 400, with nested properties as form paths", async () => {
    const { send } = fakeFetch(() => json(springValidation, 400))
    const products = springService<Product, number>("/api/products", { fetch: send, errorFormat: ErrorFormat.spring })
    expect(await failure(products.create({ sku: "WN-M6" }, context()))).toMatchObject({
      kind: ServiceErrorKind.validation,
      fields: [{ path: "sku", message: "SKU is already in use." }],
    })
    expect(springErrors({ status: 400, body: springOrderValidation }).fields).toEqual([
      { path: "lines.2.quantity", message: "Must be at least 1." },
      { path: "lines", message: "Add at least one line." },
    ])
    expect(defineErrors().fieldTexts(springErrors({ status: 400, body: springImportValidation }))).toEqual({
      "rows.2.sku": "SKU is required.",
    })
  })

  test("Spring Boot's error body keeps its message, and a sign-in refusal lands on its field", () => {
    expect(springErrors({ status: 404, body: springNotFound })).toMatchObject({
      kind: ServiceErrorKind.notFound,
      message: "Product not found.",
      status: 404,
    })
    const signIn = { errors: [{ entity: "Session", property: "email", message: "No account with this email." }] }
    expect(springErrors({ status: 400, body: signIn }).fields).toEqual([
      { path: "email", message: "No account with this email." },
    ])
  })

  test("If-Match carries the ETag a read answered, and a 412 is an edit conflict the form reads again", async () => {
    const { send, calls } = fakeFetch((call) =>
      call.method === HttpMethod.get
        ? json({ id: 1, sku: "WN-M6", version: 3 }, 200, { ETag: '"3"' })
        : json(springStale, 412),
    )
    const products = springService<Product, number>("/api/products", {
      fetch: send,
      errorFormat: ErrorFormat.spring,
      version: ifMatchVersion(),
      updateMethod: HttpMethod.put,
    })
    const row = await products.get(1, context())
    const version = products.versionOf?.(row)
    expect(version).toBe('"3"')
    const error = await failure(products.update(1, { sku: "WN-M7" }, { ...context(), version }))
    expect(calls[1]!.headers.get("if-match")).toBe('"3"')
    expect(error).toMatchObject({
      kind: ServiceErrorKind.conflict,
      reason: ErrorReason.editConflict,
      code: HttpErrorCode.preconditionFailed,
      message: "This product was changed by someone else.",
    })
    expect(error.current).toBeUndefined()
  })

  test("a version read from the row's field goes quoted when the backend reads ETags", async () => {
    const { send, calls } = fakeFetch(() => json({ id: 1, sku: "A", version: 4 }))
    const products = springService<Product, number>("/api/products", {
      fetch: send,
      version: ifMatchVersion({ read: VersionRead.field, quote: true }),
    })
    await products.update(
      1,
      { sku: "B" },
      { ...context(), version: products.versionOf?.({ id: 1, sku: "A", version: 4 }) },
    )
    expect(calls[0]!.headers.get("if-match")).toBe('"4"')
  })

  test("a 428 is a conflict the catalog words, never an edit conflict", () => {
    const error = springErrors({ status: 428, body: springMissingVersion })
    expect(error).toMatchObject({
      kind: ServiceErrorKind.conflict,
      reason: ErrorReason.conflict,
      code: HttpErrorCode.preconditionRequired,
      retryable: false,
    })
    const errors = defineErrors()
    expect(errors.text(errors.classify(error), spanish)).toBe("Vuelve a abrir el registro antes de guardarlo.")
  })
})

describe("the default format", () => {
  test("stays as it was: the same bodies, paths as the server wrote them", async () => {
    const { send } = fakeFetch(() => json(springOrderValidation, 400))
    const orders = restService<{ id: number }, number>("/api/orders", { fetch: send })
    const error = await failure(orders.create({}, context()))
    expect(error.fields?.[0]).toEqual({ path: "lines[2].quantity", message: "Must be at least 1." })
    expect(defineErrors().fieldTexts(error)).toEqual({
      "lines.2.quantity": "Must be at least 1.",
      lines: "Add at least one line.",
    })
  })

  test("a versioned write still takes a 412, or a 409 with the record, as an edit conflict", async () => {
    const stale412 = restService<Task, number>("/x", {
      fetch: fakeFetch(() => json({ detail: "Stale." }, 412)).send,
    })
    expect(await failure(stale412.update(1, {}, { ...context(), version: "a" }))).toMatchObject({
      reason: ErrorReason.editConflict,
    })
    const stale409 = restService<Task, number>("/x", { fetch: fakeFetch(() => json(staleTask, 409)).send })
    expect(await failure(stale409.update(1, {}, { ...context(), version: 2 }))).toMatchObject({
      reason: ErrorReason.editConflict,
      current: staleTask.current,
    })
    expect(await failure(stale409.update(1, {}, context()))).toMatchObject({
      kind: ServiceErrorKind.conflict,
      current: staleTask.current,
    })
  })

  test("VersionConflict narrows which status is stale", async () => {
    const preconditionOnly = restService<Task, number>("/x", {
      fetch: fakeFetch(() => json(staleTask, 409)).send,
      version: ifMatchVersion({ conflict: VersionConflict.precondition }),
    })
    const error = await failure(preconditionOnly.update(1, {}, { ...context(), version: 2 }))
    expect(error.reason).toBeUndefined()
    const bodyOnly = restService<Task, number>("/x", {
      fetch: fakeFetch(() => json({ detail: "Stale." }, 412)).send,
      version: bodyVersion(),
    })
    expect((await failure(bodyOnly.update(1, {}, { ...context(), version: 2 }))).reason).toBeUndefined()
  })
})

describe("paths per operation", () => {
  test("the list reads a search endpoint while writes go to the collection", async () => {
    const { send, calls } = fakeFetch((call) =>
      call.url.pathname.endsWith("/count")
        ? json(7)
        : call.method === HttpMethod.get && call.url.pathname.includes("search")
          ? json({ content: [], page: { size: 20, number: 0, totalElements: 0, totalPages: 0 } })
          : json({ id: 1, sku: "A", version: 1 }),
    )
    const products = springService<Product, number, { lowStock?: boolean }>("/api/products", {
      fetch: send,
      paths: { list: "/api/products/search/filter", count: "/api/products/search/count" },
    })
    await products.list({ filter: { lowStock: true }, sort: [], size: 20, position: { page: 1 } }, context())
    await products.get(1, context())
    await products.create({ sku: "A" }, context())
    await products.update(1, { sku: "B" }, context())
    await products.remove({ kind: TargetKind.ids, ids: [1] }, context())
    expect(await products.count?.({ lowStock: true }, context())).toBe(7)
    expect(calls.map((call) => `${call.method} ${call.url.pathname}`)).toEqual([
      "GET /api/products/search/filter",
      "GET /api/products/1",
      "POST /api/products",
      "PATCH /api/products/1",
      "DELETE /api/products/1",
      "GET /api/products/search/count",
    ])
    expect(calls[0]!.url.searchParams.get("lowStock")).toBe("true")
    expect(calls[0]!.url.searchParams.get("page")).toBe("0")
    expect(calls[5]!.url.searchParams.get("lowStock")).toBe("true")
  })

  test("an item path can be a function, and without paths nothing changes", async () => {
    const { send, calls } = fakeFetch(() => json({ id: 1, title: "A", version: 1 }))
    const tasks = restService<Task, number>("/api/tasks", {
      fetch: send,
      paths: { update: (id) => `/api/projects/3/tasks/${String(id)}`, create: "/api/projects/3/tasks" },
    })
    await tasks.update(1, { title: "B" }, context())
    await tasks.create({ title: "C" }, context())
    await tasks.get(1, context())
    expect(calls.map((call) => call.url.pathname)).toEqual([
      "/api/projects/3/tasks/1",
      "/api/projects/3/tasks",
      "/api/tasks/1",
    ])
    expect(restService("/api/tasks").count).toBeUndefined()
  })

  test("a count endpoint that answers anything but a number fails with why", async () => {
    const tasks = restService<Task, number>("/api/tasks", {
      fetch: fakeFetch(() => json({ nope: true })).send,
      paths: { count: "/api/tasks/count" },
    })
    expect(await failure(tasks.count!({}, context()))).toMatchObject({
      kind: ServiceErrorKind.server,
      message: "The count endpoint didn't answer with a number.",
    })
  })
})
