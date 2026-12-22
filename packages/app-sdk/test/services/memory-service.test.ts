import { describe, expect, test } from "vitest"

import { memoryService, ServiceErrorKind, ServiceFailure, SortDirection } from "../../src/index.ts"
import { TargetKind } from "../../src/index.ts"
import { backoffice, customer, CustomerStatus, failure, signal } from "../fixtures.ts"

const context = () => ({ signal: signal() })
const firstPage = { page: 1 }

describe("memoryService", () => {
  test("the same seed gives the same rows, and every row passes the schema", () => {
    const first = backoffice().customerService.rows()
    const second = backoffice().customerService.rows()
    expect(second).toEqual(first)
    expect(first).toHaveLength(40)
    for (const row of first) expect(customer.safeParse(row).success).toBe(true)
    const other = memoryService(customer, { seed: 8, count: 40 }).rows()
    expect(other.map((row) => row.email)).not.toEqual(first.map((row) => row.email))
  })

  test("filters, searches, sorts and pages like a server", async () => {
    const { customerService } = backoffice()
    const all = customerService.rows()
    const blocked = all.filter((row) => row.status === CustomerStatus.blocked)
    const page = await customerService.list(
      {
        filter: { status: CustomerStatus.blocked },
        sort: [{ field: "name", direction: SortDirection.asc }],
        size: 5,
        position: firstPage,
      },
      context(),
    )
    expect(page.total).toBe(blocked.length)
    expect(page.items.every((row) => row.status === CustomerStatus.blocked)).toBe(true)
    const names = page.items.map((row) => row.name)
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
    expect(names).toEqual(names.toSorted(collator.compare))
    const target = all[3]!
    const found = await customerService.list(
      { filter: {}, search: target.email, sort: [], size: 10, position: firstPage },
      context(),
    )
    expect(found.items.map((row) => row.id)).toEqual([target.id])
    const third = await customerService.list({ filter: {}, sort: [], size: 15, position: { page: 3 } }, context())
    expect(third.items).toHaveLength(10)
    expect(third.hasMore).toBe(false)
  })

  test("creates with the next id and timestamps, validates, updates and removes", async () => {
    const { customerService } = backoffice({ count: 3 })
    const created = await customerService.create(
      { name: "Atlas S.L.", email: "hola@atlas.test", countryId: 34, status: CustomerStatus.active },
      context(),
    )
    expect(created.id).toBe(4)
    expect(created.createdAt).toMatch(/^\d{4}-/u)
    const invalid = await failure(
      customerService.create({ name: "", email: "no", countryId: 34, status: CustomerStatus.active }, context()),
    )
    expect(invalid.kind).toBe(ServiceErrorKind.validation)
    expect(invalid.fields?.map((field) => field.path)).toContain("email")
    const updated = await customerService.update(4, { status: CustomerStatus.blocked }, context())
    expect(updated.status).toBe(CustomerStatus.blocked)
    await customerService.remove({ kind: TargetKind.ids, ids: [4] }, context())
    await expect(customerService.get(4, context())).rejects.toBeInstanceOf(ServiceFailure)
  })

  test("removes and restores by query with soft delete", async () => {
    const { customerService } = backoffice({ softDelete: true })
    const before = customerService.rows().length
    await customerService.remove(
      { kind: TargetKind.query, filter: { status: CustomerStatus.blocked }, except: [] },
      context(),
    )
    const left = customerService.rows()
    expect(left.every((row) => row.status === CustomerStatus.active)).toBe(true)
    const deleted = await customerService.list(
      { filter: { deleted: true }, sort: [], size: 100, position: firstPage },
      context(),
    )
    expect(deleted.items.length).toBe(before - left.length)
    await customerService.restore?.({ kind: TargetKind.ids, ids: deleted.items.map((row) => row.id) }, context())
    expect(customerService.rows()).toHaveLength(before)
  })

  test("a versioned service refuses an update made from an old version, with the current row", async () => {
    const { customerService } = backoffice({ versioned: true })
    const row = await customerService.get(1, context())
    const version = customerService.versionOf?.(row)
    await customerService.update(1, { name: "Primero" }, { ...context(), version })
    const conflict = await failure(customerService.update(1, { name: "Segundo" }, { ...context(), version }))
    expect(conflict).toMatchObject({ kind: ServiceErrorKind.conflict, retryable: false, current: { name: "Primero" } })
  })

  test("a versioned service reads the version from the copy, so a copy read before another save stays stale", async () => {
    const { customerService } = backoffice({ versioned: true })
    const read = await customerService.get(1, context())
    const version = customerService.versionOf?.(read)
    await customerService.update(1, { name: "Un compañero" }, context())
    expect(customerService.versionOf?.(read)).toBe(version)
    expect(customerService.versionOf?.(structuredClone(read))).toBe(version)
    const conflict = await failure(customerService.update(1, { name: "Mío" }, { ...context(), version }))
    expect(conflict).toMatchObject({ kind: ServiceErrorKind.conflict, current: { name: "Un compañero" } })
    const fresh = await customerService.get(1, context())
    expect(customerService.versionOf?.(fresh)).not.toBe(version)
    const saved = await customerService.update(
      1,
      { name: "Mío" },
      { ...context(), version: customerService.versionOf?.(fresh) },
    )
    expect(saved.name).toBe("Mío")
  })

  test("aborts a call in flight, and fails on purpose with failRate", async () => {
    const slow = memoryService(customer, { count: 2, latency: 50 })
    const controller = new AbortController()
    const call = slow.list({ filter: {}, sort: [], size: 10, position: firstPage }, { signal: controller.signal })
    controller.abort()
    expect(await failure(call)).toMatchObject({ kind: ServiceErrorKind.aborted })
    const failing = memoryService(customer, { count: 2, failRate: 1 })
    const error = await failure(failing.get(1, context()))
    expect(error).toMatchObject({ kind: ServiceErrorKind.server, retryable: true })
  })
})
