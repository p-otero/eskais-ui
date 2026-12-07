import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  BodyEncoding,
  createSession,
  defineResource,
  memoryService,
  restService,
  searchKey,
  ServiceErrorKind,
  ServiceFailure,
} from "../../src/index.ts"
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

describe("restService file bodies", () => {
  type Product = { id: number; name: string; image?: unknown; gallery?: unknown }
  const image = new File(["png"], "a.png", { type: "image/png" })

  test("a JSON body holding a file fails on its field instead of sending {}", async () => {
    const { fetch } = recorded()
    const service = restService<Product, number>("/api/products", { fetch })
    const failure = await service.create({ name: "Tuerca", image }, { signal: signal() }).then(
      () => undefined,
      (error: unknown) => error,
    )
    expect(fetch).not.toHaveBeenCalled()
    expect(failure).toBeInstanceOf(ServiceFailure)
    expect(failure).toMatchObject({ kind: ServiceErrorKind.validation, fields: [{ path: "image" }] })
    await expect(service.update(1, { gallery: [image] }, { signal: signal() })).rejects.toMatchObject({
      fields: [{ path: "gallery" }],
    })
  })

  test("BodyEncoding.multipart sends the record as a JSON part and each file as its own part", async () => {
    const { fetch } = recorded({ id: 1, name: "Tuerca" })
    const service = restService<Product, number>("/api/products", {
      fetch,
      body: BodyEncoding.multipart,
      dataPart: "product",
      headers: () => ({ "content-type": "application/json" }),
    })
    const photo = new File(["jpg"], "b.jpg", { type: "image/jpeg" })
    await service.create({ name: "Tuerca", image, gallery: [image, photo] }, { signal: signal() })
    const init = fetch.mock.calls.at(-1)?.[1]
    const form = init?.body
    if (!(form instanceof FormData)) throw new Error("The create didn't send a form.")
    expect(new Headers(init?.headers).has("content-type")).toBe(false)
    const data = form.get("product")
    if (!(data instanceof Blob)) throw new Error("The record isn't a part.")
    expect(data.type).toBe("application/json")
    expect(JSON.parse(await data.text())).toEqual({ name: "Tuerca" })
    expect(form.getAll("image").map((part) => (part instanceof File ? part.name : part))).toEqual(["a.png"])
    expect(form.getAll("gallery").map((part) => (part instanceof File ? part.name : part))).toEqual(["a.png", "b.jpg"])
    await expect(
      service.update(1, { name: "x", gallery: { cover: image } }, { signal: signal() }),
    ).rejects.toMatchObject({ fields: [{ path: "gallery.cover" }] })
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
