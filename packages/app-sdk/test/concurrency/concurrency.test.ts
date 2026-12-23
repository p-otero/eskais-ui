import { describe, expect, test } from "vitest"

import { ConflictChange, TargetKind } from "../../src/index.ts"
import { defaultChoices } from "../../src/entry/blocks.ts"
import { EditConflict } from "../../src/index.ts"
import {
  ConflictChoice,
  conflictFields,
  defineErrors,
  ErrorReason,
  httpServiceError,
  isEditConflict,
  mergeConflict,
  restService,
  ServiceErrorKind,
  serviceError,
} from "../../src/index.ts"
import { firebaseErrors } from "../../src/entry/auth.ts"
import { isEditConflictError } from "../../src/concurrency/concurrency.ts"
import { VersionRead, VersionSend } from "../../src/core/constants.ts"

type Product = { id: number; name: string; price: number; stock: number }

const base: Product = { id: 1, name: "Chair", price: 89, stock: 4 }
const records = {
  base,
  current: { ...base, name: "Nordic chair", stock: 2 },
  mine: { name: "Chair", price: 99, stock: 3 },
}

describe("edit conflicts", () => {
  test("list the fields the edit and the server disagree on, and who changed each", () => {
    expect(conflictFields(records)).toEqual([
      { key: "name", base: "Chair", mine: "Chair", theirs: "Nordic chair", changed: ConflictChange.theirs },
      { key: "price", base: 89, mine: 99, theirs: 89, changed: ConflictChange.mine },
      { key: "stock", base: 4, mine: 3, theirs: 2, changed: ConflictChange.both },
    ])
    expect(conflictFields({ ...records, base: undefined }).map((field) => field.changed)).toEqual([
      ConflictChange.both,
      ConflictChange.both,
      ConflictChange.both,
    ])
    expect(conflictFields(records, ["price"]).map((field) => field.key)).toEqual(["price"])
  })

  test("merge keeps each side's own change, and the edit where both changed", () => {
    const fields = conflictFields(records)
    expect(defaultChoices(fields)).toEqual({
      name: ConflictChoice.theirs,
      price: ConflictChoice.mine,
      stock: ConflictChoice.mine,
    })
    expect(mergeConflict(records)).toEqual({ name: "Nordic chair", price: 99, stock: 3 })
    expect(mergeConflict(records, { stock: ConflictChoice.theirs, price: ConflictChoice.theirs })).toEqual({
      name: "Nordic chair",
      price: 89,
      stock: 2,
    })
  })

  test("only a real edit conflict counts as one", () => {
    const stale = httpServiceError(412, { detail: "Precondition failed" })
    const withCurrent = httpServiceError(409, { detail: "Changed", current: records.current })
    const slugTaken = httpServiceError(409, { detail: "The slug is taken.", code: "slug_taken" })
    expect(isEditConflictError(stale, true)).toBe(true)
    expect(isEditConflictError(withCurrent, true)).toBe(true)
    expect(isEditConflictError(slugTaken, true)).toBe(false)
    expect(isEditConflictError(stale, false)).toBe(false)
    const said = httpServiceError(409, { reason: ErrorReason.editConflict })
    expect(isEditConflictError(said, false)).toBe(true)
  })

  test("a Firebase failed-precondition stays a conflict unless the app's codes say it's an edit conflict", () => {
    const raw = { code: "functions/failed-precondition", message: "slug exists", details: { reason: "slug_taken" } }
    const plain = defineErrors({ adapters: [firebaseErrors] }).classify(raw)
    expect(plain.reason).toBe(ErrorReason.conflict)
    expect(isEditConflictError(plain, true)).toBe(false)
    const stale = { code: "functions/failed-precondition", message: "old", details: { reason: "stale_version" } }
    const coded = defineErrors({
      adapters: [firebaseErrors],
      codes: { stale_version: { reason: ErrorReason.editConflict } },
    }).classify(stale)
    expect(isEditConflictError(coded, true)).toBe(true)
  })

  test("EditConflict carries the three records and reads as an edit conflict", () => {
    const conflict = new EditConflict(serviceError(ServiceErrorKind.conflict, "Changed", { status: 409 }), records)
    expect(isEditConflict(conflict)).toBe(true)
    expect(conflict.error.reason).toBe(ErrorReason.editConflict)
    expect(conflict.current).toBe(records.current)
    expect(conflict.base).toBe(base)
    expect(conflict.mine).toBe(records.mine)
    expect(isEditConflict(new Error("no"))).toBe(false)
  })
})

function recording(status = 200, body: unknown = base) {
  const calls: { method: string; url: string; headers: Headers; body: unknown }[] = []
  const fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    calls.push({
      method: init?.method ?? "GET",
      url: String(input),
      headers,
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    })
    return Promise.resolve(status === 204 ? new Response(null, { status }) : Response.json(body, { status }))
  }
  return { calls, fetch }
}

const context = { signal: new AbortController().signal }

describe("restService versions", () => {
  test("a version goes as If-Match on updates and single deletes, without any option", async () => {
    const { calls, fetch } = recording()
    const service = restService<Product, number>("/api/products", { fetch })
    await service.update(1, { price: 99 }, { ...context, version: "2026-06-01T09:00:00.000Z" })
    expect(calls[0]?.headers.get("if-match")).toBe("2026-06-01T09:00:00.000Z")
    const deleting = recording(204)
    const removing = restService<Product, number>("/api/products", { fetch: deleting.fetch })
    await removing.remove({ kind: TargetKind.ids, ids: [1] }, { ...context, version: 3 })
    expect(deleting.calls[0]?.headers.get("if-match")).toBe("3")
    await service.update(1, { price: 99 }, context)
    expect(calls[1]?.headers.get("if-match")).toBeNull()
  })

  test("a version field goes in the body", async () => {
    const { calls, fetch } = recording()
    const service = restService<Product, number>("/api/products", {
      fetch,
      version: { read: VersionRead.field, send: VersionSend.field, field: "rev" },
    })
    await service.update(1, { price: 99 }, { ...context, version: 7 })
    expect(calls[0]?.body).toEqual({ price: 99, rev: 7 })
  })

  test("a 412 to a write that sent its version is an edit conflict; to one that didn't, a plain conflict", async () => {
    const { fetch } = recording(412, { detail: "Precondition failed" })
    const service = restService<Product, number>("/api/products", { fetch })
    const versioned = await service.update(1, { price: 1 }, { ...context, version: 1 }).catch((error: unknown) => error)
    expect(versioned).toMatchObject({ error: { reason: ErrorReason.editConflict, status: 412 } })
    const plain = await service.update(1, { price: 1 }, context).catch((error: unknown) => error)
    expect(plain).toMatchObject({ error: { kind: ServiceErrorKind.conflict } })
    expect(plain).not.toMatchObject({ error: { reason: ErrorReason.editConflict } })
  })
})
