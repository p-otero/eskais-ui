import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { createSession, defineResource, memoryService, restService, searchKey } from "../../src/index.ts"
import { signal } from "../fixtures.ts"

type Row = { id: number; name: string }

function recorded(body: unknown = { id: 1, name: "Uno" }) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(Response.json(body)))
  const sent = (index = -1) => {
    const call = fetch.mock.calls.at(index)
    return { url: String(call?.[0]), headers: new Headers(call?.[1]?.headers) }
  }
  return { fetch, sent }
}

describe("restService headers", () => {
  test("a capitalised Authorization from `headers` replaces the session's bearer token", async () => {
    const { fetch, sent } = recorded()
    const service = restService<Row, number>("/api/rows", {
      fetch,
      headers: () => ({ Authorization: "Basic eA==" }),
    })
    const session = { ...createSession({ user: { id: "ana" } }), token: () => Promise.resolve("t") }
    await service.get(1, { signal: signal(), session })
    expect(sent().headers.get("authorization")).toBe("Basic eA==")
  })

  test("a capitalised Content-Type from `headers` replaces the JSON one", async () => {
    const { fetch, sent } = recorded()
    const service = restService<Row, number>("/api/rows", {
      fetch,
      headers: () => ({ "Content-Type": "application/merge-patch+json" }),
    })
    await service.update(1, { name: "Uno" }, { signal: signal() })
    expect(sent().headers.get("content-type")).toBe("application/merge-patch+json")
  })

  test("without its own, the session's token and the JSON body type are sent", async () => {
    const { fetch, sent } = recorded()
    const service = restService<Row, number>("/api/rows", { fetch })
    const session = { ...createSession({ user: { id: "ana" } }), token: () => Promise.resolve("t") }
    await service.update(1, { name: "Uno" }, { signal: signal(), session })
    expect(sent().headers.get("authorization")).toBe("Bearer t")
    expect(sent().headers.get("content-type")).toBe("application/json")
  })
})

describe("totals count what the search shows", () => {
  const row = z.object({ id: z.number(), name: z.string() })
  const rows = [
    { id: 1, name: "Acme" },
    { id: 2, name: "Acme Iberia" },
    { id: 3, name: "Globex" },
  ]

  test("restService's count sends the search", async () => {
    const { fetch, sent } = recorded({ count: 2 })
    const service = restService<Row, number>("/api/rows", { fetch, paths: { count: "/api/rows/count" } })
    expect(await service.count!({}, { signal: signal(), search: "acme" })).toBe(2)
    expect(new URL(sent().url, "http://x").searchParams.get("q")).toBe("acme")
  })

  test("memoryService's count and a resource's source total count the search", async () => {
    const service = memoryService(row, { rows })
    expect(await service.count!({}, { signal: signal(), search: "acme" })).toBe(2)
    const resource = defineResource<Row>()({ key: "count-search", schema: row, service })
    expect(await resource.source.fetchTotal!({ [searchKey]: "acme" }, { signal: signal() })).toBe(2)
  })
})
