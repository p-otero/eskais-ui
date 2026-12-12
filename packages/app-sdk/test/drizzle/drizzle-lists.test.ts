import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { CursorDirection, ServiceErrorKind, SortDirection } from "../../src/index.ts"
import { failure } from "../fixtures.ts"
import { inTenant, numbers, query, setupDrizzle } from "./drizzle-fixture.ts"

let wired: Awaited<ReturnType<typeof setupDrizzle>>
beforeEach(async () => {
  wired = await setupDrizzle()
})
afterEach(() => {
  wired.close()
})

describe("drizzleResource lists", () => {
  test("pages with an exact total, sorted by a column then the id", async () => {
    const first = await wired.service.list(
      query({
        sort: [{ field: "total", direction: SortDirection.asc }],
        size: 2,
      }),
      inTenant(),
    )
    expect(numbers(first.items)).toEqual(["A-5", "A-2"])
    expect(first).toMatchObject({
      total: 5,
      hasMore: true,
      hasPrevious: false,
    })
    const third = await wired.service.list(
      query({
        sort: [{ field: "total", direction: SortDirection.asc }],
        size: 2,
        position: { page: 3 },
      }),
      inTenant(),
    )
    expect(numbers(third.items)).toEqual(["A-4"])
    expect(third).toMatchObject({ hasMore: false, hasPrevious: true })
  })

  test("filters by value, list, boolean, number operator and date range, as the URL sends them", async () => {
    const list = async (filter: Record<string, unknown>) =>
      numbers((await wired.service.list(query({ filter }), inTenant())).items)
    expect(await list({ customerId: "2" })).toEqual(["A-3", "A-4", "A-5"])
    expect(await list({ number: ["A-1", "A-4"] })).toEqual(["A-1", "A-4"])
    expect(await list({ paid: true })).toEqual(["A-1", "A-3"])
    expect(await list({ paid: "false" })).toEqual(["A-2", "A-4", "A-5"])
    expect(await list({ total: { op: "gte", value: 100 } })).toEqual(["A-1", "A-4"])
    expect(await list({ total: { op: "between", min: 50, max: 100 } })).toEqual(["A-2", "A-3"])
    expect(await list({ placedAt: { from: "2026-01-02", to: "2026-01-03" } })).toEqual(["A-2", "A-3"])
    expect(await list({ number: "", paid: undefined, $view: "x" })).toHaveLength(5)
    expect(await wired.service.count?.({ paid: true }, inTenant())).toBe(2)
  })

  test("searches every word in the search columns, ignoring case and LIKE's wildcards", async () => {
    expect(numbers((await wired.service.list(query({ search: "a-4" }), inTenant())).items)).toEqual(["A-4"])
    expect((await wired.service.list(query({ search: "a %" }), inTenant())).items).toEqual([])
    const people = await wired.people.list(query({ search: "ALAN turing" }), inTenant())
    expect(people.items.map((row) => row.name)).toEqual(["Alan Turing"])
  })

  test("refuses a filter or a sort on a key the table doesn't have", async () => {
    const filter = await failure(wired.service.list(query({ filter: { secret: 1 } }), inTenant()))
    expect(filter).toMatchObject({
      kind: ServiceErrorKind.validation,
      message: '"secret" isn\'t a filter of this resource.',
    })
    const sort = await failure(
      wired.service.list(
        query({
          sort: [{ field: "customer.name", direction: SortDirection.asc }],
        }),
        inTenant(),
      ),
    )
    expect(sort).toMatchObject({
      kind: ServiceErrorKind.validation,
      message: '"customer.name" isn\'t a sort of this resource.',
    })
  })

  test("walks a keyset cursor forward and back, over a sort with ties", async () => {
    const sort = [{ field: "total", direction: SortDirection.desc }] as const
    const at = (cursor: string | null, direction: CursorDirection) =>
      wired.service.list(query({ sort, size: 2, position: { cursor, direction } }), inTenant())
    const first = await at(null, CursorDirection.forward)
    expect(numbers(first.items)).toEqual(["A-4", "A-1"])
    expect(first).toMatchObject({
      hasMore: true,
      hasPrevious: false,
      prevCursor: null,
      total: 5,
    })
    const second = await at(first.nextCursor ?? null, CursorDirection.forward)
    expect(numbers(second.items)).toEqual(["A-2", "A-3"])
    const third = await at(second.nextCursor ?? null, CursorDirection.forward)
    expect(numbers(third.items)).toEqual(["A-5"])
    expect(third).toMatchObject({
      hasMore: false,
      nextCursor: null,
      hasPrevious: true,
    })
    const back = await at(third.prevCursor ?? null, CursorDirection.backward)
    expect(numbers(back.items)).toEqual(["A-2", "A-3"])
    expect(back.hasPrevious).toBe(true)
    const start = await at(back.prevCursor ?? null, CursorDirection.backward)
    expect(numbers(start.items)).toEqual(["A-4", "A-1"])
    expect(start.hasPrevious).toBe(false)
    const last = await at(null, CursorDirection.backward)
    expect(numbers(last.items)).toEqual(["A-3", "A-5"])
  })

  test("embeds belongsTo and hasMany relations the query includes, in a batch each", async () => {
    const page = await wired.service.list(query({ include: ["customer", "lines"], size: 2 }), inTenant())
    expect(page.items[0]).toMatchObject({
      number: "A-1",
      customer: { name: "Ada Lovelace" },
    })
    expect(Reflect.get(page.items[0]!, "lines")).toHaveLength(2)
    expect(Reflect.get(page.items[1]!, "lines")).toMatchObject([{ product: "Chair 100% oak" }])
    const plain = await wired.service.list(query({ size: 1 }), inTenant())
    expect(Reflect.get(plain.items[0]!, "customer")).toBeUndefined()
  })
})
