import { describe, expect, test } from "vitest"

import { ServiceErrorKind, SortDirection } from "../../src/index.ts"
import { springFilter, springParams, springService } from "../../src/entry/spring.ts"
import { TotalKind } from "../../src/core/constants.ts"
import { failure, signal } from "../fixtures.ts"

type Row = { id: number; name: string }

function fakeFetch(answer: (url: URL, init: RequestInit | undefined) => Response) {
  const calls: { url: URL; init: RequestInit | undefined }[] = []
  const send: typeof fetch = (input, init) => {
    const url = new URL(input instanceof URL ? input.href : input instanceof Request ? input.url : input, "http://x")
    calls.push({ url, init })
    return Promise.resolve(answer(url, init))
  }
  return { send, calls }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const query = {
  filter: { status: ["active", "blocked"], country: { code: "ES" } },
  search: "acme",
  sort: [
    { field: "name", direction: SortDirection.asc },
    { field: "id", direction: SortDirection.desc },
  ],
  size: 20,
  position: { page: 2 },
}

describe("springService", () => {
  test("asks with Pageable's parameters and reads a Page", async () => {
    const { send, calls } = fakeFetch(() =>
      json({ content: [{ id: 1, name: "Acme" }], totalElements: 41, totalPages: 3, number: 1, size: 20 }),
    )
    const service = springService<Row, number>("/api/customers", { fetch: send })
    expect(service.capabilities.total).toBe(TotalKind.exact)
    const page = await service.list(query, { signal: signal() })
    const params = calls[0]!.url.searchParams
    expect(params.get("page")).toBe("1")
    expect(params.get("size")).toBe("20")
    expect(params.getAll("sort")).toEqual(["name,asc", "id,desc"])
    expect(params.getAll("status")).toEqual(["active", "blocked"])
    expect(params.get("country.code")).toBe("ES")
    expect(params.get("q")).toBe("acme")
    expect(page).toEqual({ items: [{ id: 1, name: "Acme" }], total: 41, hasMore: true, hasPrevious: true })
  })

  test("reads the newer PagedModel and a Slice", async () => {
    const paged = springService<Row>("/x", {
      fetch: fakeFetch(() => json({ content: [], page: { size: 20, number: 2, totalElements: 41, totalPages: 3 } }))
        .send,
    })
    expect(await paged.list(query, { signal: signal() })).toEqual({
      items: [],
      total: 41,
      hasMore: false,
      hasPrevious: true,
    })
    const sliced = springService<Row>("/x", {
      slice: true,
      fetch: fakeFetch(() => json({ content: [{ id: 2, name: "B" }], number: 0, first: true, hasNext: true })).send,
    })
    expect(sliced.capabilities.total).toBe(TotalKind.none)
    expect(await sliced.list(query, { signal: signal() })).toEqual({
      items: [{ id: 2, name: "B" }],
      hasMore: true,
      hasPrevious: false,
    })
  })

  test("sends the filter as spring-filter, or as your parameters", async () => {
    const { send, calls } = fakeFetch(() => json({ content: [] }))
    await springService<Row>("/x", { fetch: send, springFilter: true }).list(
      { ...query, filter: { status: ["active"], total: { from: 10, to: 20 }, name: "O'Neil" } },
      { signal: signal() },
    )
    expect(calls[0]!.url.searchParams.get("filter")).toBe(
      "status in ['active'] and total >: 10 and total <: 20 and name : 'O\\'Neil'",
    )
    await springService<Row>("/x", { fetch: send, filterParams: () => ({ only: "mine" }) }).list(query, {
      signal: signal(),
    })
    expect(calls[1]!.url.searchParams.get("only")).toBe("mine")
    expect(calls[1]!.url.searchParams.has("status")).toBe(false)
  })

  test("turns ProblemDetail and Bean Validation into ServiceErrors with fields", async () => {
    const problem = springService<Row, number>("/x", {
      fetch: fakeFetch(() =>
        json(
          {
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "Invalid request content.",
            errors: [{ field: "email", defaultMessage: "must be a well-formed email address", code: "Email" }],
          },
          400,
        ),
      ).send,
    })
    const invalid = await failure(problem.create({ name: "x" }, { signal: signal() }))
    expect(invalid.kind).toBe(ServiceErrorKind.validation)
    expect(invalid.message).toBe("Invalid request content.")
    expect(invalid.fields).toEqual([{ path: "email", message: "must be a well-formed email address", code: "Email" }])
    const violations = springService<Row, number>("/x", {
      fetch: fakeFetch(() =>
        json({ status: 400, violations: [{ propertyPath: "create.arg0.name", message: "must not be blank" }] }, 400),
      ).send,
    })
    const blank = await failure(violations.create({ name: "" }, { signal: signal() }))
    expect(blank.fields).toEqual([{ path: "name", message: "must not be blank" }])
    const missing = springService<Row, number>("/x", {
      fetch: fakeFetch(() => json({ title: "Not Found", status: 404, detail: "No customer 9" }, 404)).send,
    })
    const gone = await failure(missing.get(9, { signal: signal() }))
    expect(gone).toMatchObject({ kind: ServiceErrorKind.notFound, message: "No customer 9", retryable: false })
  })

  test("springFilter and springParams on their own", () => {
    expect(springFilter({})).toBeUndefined()
    expect(springFilter({ active: true, at: { from: "2026-01-01" } })).toBe("active : true and at >: '2026-01-01'")
    expect(springParams({ a: { b: 1 }, day: new Date("2026-01-02T00:00:00.000Z") })).toEqual({
      "a.b": 1,
      day: "2026-01-02T00:00:00.000Z",
    })
  })
})
