import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { defineResource, ErrorReason, HttpMethod, ServiceErrorKind, TargetKind } from "../../src/index.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import { failure, signal } from "../fixtures.ts"
import { as, inTenant, numbers, query, setupDrizzle } from "./drizzle-fixture.ts"

let wired: Awaited<ReturnType<typeof setupDrizzle>>
beforeEach(async () => {
  wired = await setupDrizzle()
})
afterEach(() => {
  wired.close()
})

describe("drizzleResource writes", () => {
  test("creates in the call's tenant, reads it back and gets the first version", async () => {
    const created = await wired.service.create(
      { customerId: 1, number: "A-6", total: 10, placedAt: new Date() },
      inTenant(),
    )
    expect(created).toMatchObject({
      number: "A-6",
      tenantId: "acme",
      version: 1,
      paid: false,
    })
    expect(await wired.service.get(created.id, inTenant())).toMatchObject({
      number: "A-6",
    })
    const moved = await failure(
      wired.service.create(
        {
          customerId: 1,
          number: "A-7",
          total: 1,
          placedAt: new Date(),
          tenantId: "globex",
        },
        inTenant(),
      ),
    )
    expect(moved.kind).toBe(ServiceErrorKind.validation)
  })

  test("answers a unique violation with the field, and never the SQL", async () => {
    const taken = await failure(wired.people.create({ name: "Ada again", email: "ada@acme.test" }, inTenant()))
    expect(taken).toMatchObject({
      kind: ServiceErrorKind.validation,
      fields: [
        {
          path: "email",
          code: "unique",
          message: "Another record already has this value.",
        },
      ],
    })
    expect(taken.message).not.toMatch(/insert|constraint/iu)
  })

  test("updates with the current version, bumps it, and refuses an older one with the current row", async () => {
    const read = await wired.service.get(1, inTenant())
    const version = wired.service.versionOf?.(read)
    expect(version).toBe(1)
    const saved = await wired.service.update(1, { total: 130, version: 99, id: 1 }, { ...inTenant(), version: '"1"' })
    expect(saved).toMatchObject({ total: 130, version: 2 })
    const stale = await failure(wired.service.update(1, { total: 140 }, { ...inTenant(), version }))
    expect(stale).toMatchObject({
      kind: ServiceErrorKind.conflict,
      reason: ErrorReason.editConflict,
      current: { total: 130 },
    })
    const renamed = await failure(wired.service.update(1, { id: 7 }, inTenant()))
    expect(renamed.kind).toBe(ServiceErrorKind.validation)
    const moved = await failure(wired.service.update(1, { tenantId: "globex" }, inTenant()))
    expect(moved.kind).toBe(ServiceErrorKind.validation)
  })

  test("soft-deletes by id or by query, lists the removed with `deleted`, and restores them", async () => {
    await wired.service.remove({ kind: TargetKind.ids, ids: [1] }, inTenant())
    const unpaid = {
      kind: TargetKind.query,
      filter: { paid: false },
      except: [5],
    } as const
    await wired.service.remove(unpaid, inTenant())
    expect(numbers((await wired.service.list(query(), inTenant())).items)).toEqual(["A-3", "A-5"])
    expect(numbers((await wired.service.list(query({ filter: { deleted: true } }), inTenant())).items)).toEqual([
      "A-1",
      "A-2",
      "A-4",
    ])
    expect((await failure(wired.service.get(1, inTenant()))).kind).toBe(ServiceErrorKind.notFound)
    await wired.service.restore?.({ kind: TargetKind.ids, ids: [1, 2] }, inTenant())
    expect(numbers((await wired.service.list(query(), inTenant())).items)).toEqual(["A-1", "A-2", "A-3", "A-5"])
  })

  test("refuses to remove from an older version", async () => {
    await wired.service.update(2, { total: 81 }, inTenant())
    const stale = await failure(wired.service.remove({ kind: TargetKind.ids, ids: [2] }, { ...inTenant(), version: 1 }))
    expect(stale.reason).toBe(ErrorReason.editConflict)
  })

  test("deletes rows for good without a soft-delete column", async () => {
    await wired.people.remove({ kind: TargetKind.ids, ids: [2] }, inTenant())
    expect((await wired.people.list(query(), inTenant())).items.map((row) => row.id)).toEqual([1])
  })
})

describe("drizzleResource in a tenant", () => {
  test("reads, counts, updates and removes only the call's tenant's rows", async () => {
    expect(numbers((await wired.service.list(query(), inTenant("globex"))).items)).toEqual(["G-1"])
    expect((await failure(wired.service.get(6, inTenant()))).kind).toBe(ServiceErrorKind.notFound)
    expect(await wired.service.getMany?.([1, 6], inTenant())).toMatchObject([{ number: "A-1" }])
    expect((await failure(wired.service.update(6, { total: 1 }, inTenant()))).kind).toBe(ServiceErrorKind.notFound)
    await wired.service.remove({ kind: TargetKind.query, filter: {}, except: [] }, inTenant())
    expect(numbers((await wired.service.list(query(), inTenant("globex"))).items)).toEqual(["G-1"])
  })

  test("refuses a call without a tenant as forbidden", async () => {
    const refused = await failure(wired.service.list(query(), { signal: signal() }))
    expect(refused.kind).toBe(ServiceErrorKind.forbidden)
  })
})

describe("drizzleResource behind resourceHandler", () => {
  const order = z.object({
    id: z.number(),
    tenantId: z.string(),
    customerId: z.number(),
    number: z.string(),
    total: z.number(),
    paid: z.boolean(),
    placedAt: z.date(),
    version: z.number(),
    deletedAt: z.date().nullable(),
  })
  type Order = z.infer<typeof order>

  function serve() {
    const resource = defineResource<Order>()({
      key: "orders",
      schema: order,
      service: wired.service,
    })
    const handler = resourceHandler(resource, {
      service: wired.service,
      session: () => as("acme"),
    })
    const call = async (
      method: typeof HttpMethod.get | typeof HttpMethod.patch | typeof HttpMethod.delete,
      id?: number,
      init: RequestInit = {},
      search = "",
    ) => {
      const url = `https://app.example.com/api/orders${id === undefined ? "" : `/${String(id)}`}${search}`
      const response = await handler[method](new Request(url, { method, ...init }), {
        params: Promise.resolve(id === undefined ? {} : { id: [String(id)] }),
      })
      return response
    }
    return call
  }

  test("sends the version as the ETag and refuses a stale If-Match", async () => {
    const call = serve()
    const read = await call(HttpMethod.get, 1)
    expect(read.headers.get("etag")).toBe('"1"')
    const body = JSON.stringify({ total: 150 })
    const saved = await call(HttpMethod.patch, 1, {
      body,
      headers: { "if-match": '"1"' },
    })
    expect(saved.status).toBe(200)
    expect(saved.headers.get("etag")).toBe('"2"')
    const stale = await call(HttpMethod.patch, 1, {
      body,
      headers: { "if-match": '"1"' },
    })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({
      reason: ErrorReason.editConflict,
      current: { total: 150 },
    })
    expect((await call(HttpMethod.delete, 1, { headers: { "if-match": '"1"' } })).status).toBe(409)
    expect((await call(HttpMethod.delete, 1, { headers: { "if-match": '"2"' } })).status).toBe(204)
  })

  test("lists with the handler's filters, sort and paging, and answers an unknown sort with 422", async () => {
    const call = serve()
    const listed = await call(HttpMethod.get, undefined, {}, "?paid=false&sort=total,desc&size=2")
    expect(await listed.json()).toMatchObject({
      items: [{ number: "A-4" }, { number: "A-2" }],
      total: 3,
    })
    expect((await call(HttpMethod.get, undefined, {}, "?sort=tenantId,asc")).status).toBe(200)
    expect((await call(HttpMethod.get, undefined, {}, "?sort=nope,asc")).status).toBe(422)
  })
})
