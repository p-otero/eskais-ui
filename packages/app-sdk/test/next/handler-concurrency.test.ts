import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  data,
  datetimeField,
  defineResource,
  ErrorFormat,
  ErrorReason,
  memoryService,
  numberField,
  restService,
  ServiceErrorKind,
  textField,
  TargetKind,
  type WritableService,
} from "../../src/index.ts"
import { isOneOf } from "../../src/entry/blocks.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import { failure, signal } from "../fixtures.ts"

const methods = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const

const product = z.object({ id: z.number(), name: z.string(), price: z.number(), updatedAt: z.iso.datetime() })
type Product = z.infer<typeof product>

function wire(errorFormat: ErrorFormat = ErrorFormat.auto) {
  const backend = memoryService(product, {
    rows: [
      { id: 1, name: "Chair", price: 89, updatedAt: "2026-06-01T09:00:00.000Z" },
      { id: 2, name: "Table", price: 420, updatedAt: "2026-06-01T09:00:00.000Z" },
    ],
  })
  const client: WritableService<Product, number> = restService<Product, number>("/api/products", {
    errorFormat,
    fetch: async (input, init) => {
      const url = new URL(String(input), "http://app.test")
      const id = url.pathname.split("/").slice(3)
      const method = init?.method ?? "GET"
      if (!isOneOf(methods, method)) throw new Error(`No ${method} handler.`)
      return handler[method](new Request(url, init), { params: Promise.resolve(id.length === 0 ? {} : { id }) })
    },
  })
  const products = defineResource("products", {
    one: "Product",
    other: "Products",
    service: client,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
      price: numberField({ required: true }),
      updatedAt: datetimeField({ required: true }),
    },
    concurrency: { version: (row) => row.updatedAt },
  })
  const handler = resourceHandler(products, { service: backend, errorFormat })
  return { backend, client, products }
}

describe("resourceHandler with a resource's concurrency", () => {
  test("refuses an update from an older version with a 412 that carries the record, and takes the current one", async () => {
    const { backend, client, products } = wire()
    const read = await client.get(1, { signal: signal() })
    expect(products.versioned).toBe(true)
    const version = products.versionOf(read)
    await backend.update(1, { price: 95 }, { signal: signal() })
    const stale = await failure(client.update(1, { name: "Nordic chair" }, { signal: signal(), version }))
    expect(stale).toMatchObject({ status: 412, reason: ErrorReason.editConflict, current: { price: 95 } })
    const current = await client.get(1, { signal: signal() })
    const saved = await client.update(
      1,
      { name: "Nordic chair" },
      { signal: signal(), version: products.versionOf(current) },
    )
    expect(saved).toMatchObject({ name: "Nordic chair", price: 95 })
  })

  test("refuses a delete from an older version, and writes without a version as before", async () => {
    const { backend, client, products } = wire()
    const version = products.versionOf(await client.get(2, { signal: signal() }))
    await client.update(2, { price: 400 }, { signal: signal() })
    const stale = await failure(client.remove({ kind: TargetKind.ids, ids: [2] }, { signal: signal(), version }))
    expect(stale.reason).toBe(ErrorReason.editConflict)
    expect(backend.rows().map((row) => row.id)).toContain(2)
    await client.remove({ kind: TargetKind.ids, ids: [2] }, { signal: signal() })
    expect(backend.rows().map((row) => row.id)).not.toContain(2)
  })

  test("answers in the rest or spring preset, which the service reads back with the same preset", async () => {
    const rest = wire(ErrorFormat.rest)
    const restVersion = rest.products.versionOf(await rest.client.get(1, { signal: signal() }))
    await rest.backend.update(1, { price: 95 }, { signal: signal() })
    expect(
      await failure(rest.client.update(1, { name: "A" }, { signal: signal(), version: restVersion })),
    ).toMatchObject({ status: 409, code: "version_conflict", reason: ErrorReason.editConflict, current: { price: 95 } })
    const spring = wire(ErrorFormat.spring)
    const springVersion = spring.products.versionOf(await spring.client.get(1, { signal: signal() }))
    await spring.backend.update(1, { price: 95 }, { signal: signal() })
    const stale = await failure(spring.client.update(1, { name: "A" }, { signal: signal(), version: springVersion }))
    expect(stale).toMatchObject({ status: 412, reason: ErrorReason.editConflict })
    expect(stale.current).toBeUndefined()
    expect(await failure(spring.client.get(99, { signal: signal() }))).toMatchObject({
      kind: ServiceErrorKind.notFound,
      status: 404,
    })
  })
})
