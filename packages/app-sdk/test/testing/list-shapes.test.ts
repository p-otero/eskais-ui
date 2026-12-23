// Spec: @vitest-environment node

import { describe, expect, test } from "vitest"
import { z } from "zod"

import { springService } from "../../src/entry/spring.ts"
import { defineApp, defineResource, numberField, restService, textField, type AnyResource } from "../../src/index.ts"
import { openApiDocument } from "../../src/openapi/index.ts"
import { auditLists, messageLists, revisionLists, rowKeys, totalPaths } from "../../src/services/page-shapes.ts"
import { feedPageOf } from "../../src/services/rest-json.ts"
import { countOf, defaultRead } from "../../src/services/rest-read.ts"
import { backendContract, runContract } from "../../src/testing/backend-contract.ts"
import { schemaProblem } from "../../src/testing/contract-schema.ts"
import { countSchema, pageOf } from "../../src/openapi/store-schemas.ts"

const rows = [
  { id: 1, code: "A" },
  { id: 2, code: "B" },
]
const named = {
  one: "Order",
  other: "Orders",
  title: (row: { code: string }) => row.code,
  fields: { id: numberField(), code: textField({ label: "Code", required: true }) },
}
const summary = { schema: z.object({ late: z.number() }) }
const orders = defineResource("orders", { ...named, service: restService("/api/orders") })
const summed = defineResource("orders", { ...named, service: restService("/api/orders"), summary })
const spring = defineResource("orders", { ...named, service: springService("/api/orders"), summary })

async function contractProblem(resource: AnyResource, body: unknown) {
  const cases = backendContract(defineApp({ resources: [resource] }), {
    fetch: (request) => {
      const isList = new URL(request.url).pathname === "/api/orders"
      return Promise.resolve(Response.json(isList ? body : rows[0]))
    },
  }).filter(({ name }) => name.includes("the list and one record"))
  expect(cases).toHaveLength(1)
  return (await runContract(cases))[0]?.problem
}

const holding = (path: readonly string[], value: unknown) =>
  path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value)

const shapes = rowKeys.flatMap((key) =>
  totalPaths.map(
    (path) => [`{ ${key}, ${path.join(".")} }`, Object.assign({ [key]: rows }, holding(path, 2))] as const,
  ),
)

describe("a list with no `read`", () => {
  test.each(shapes)("%s is read whole, and the contract holds", async (_name, body) => {
    expect(defaultRead(body)).toEqual({ items: rows, total: 2 })
    expect(await contractProblem(orders, body)).toBeUndefined()
  })

  test.each([
    ["a bare array", rows],
    ["rows with no total", { data: rows }],
    ["Spring's page", { content: rows, totalElements: 2, totalPages: 1, number: 0, size: 20, last: true }],
    ["a page by cursor", { data: rows, hasMore: true, nextCursor: "b", meta: { took: 3 } }],
  ])("%s is read, and the contract holds", async (_name, body) => {
    expect(defaultRead(body).items).toEqual(rows)
    expect(await contractProblem(orders, body)).toBeUndefined()
  })

  test.each([
    ["rows under another key", { results: rows, total: 2 }],
    ["an object with no rows", {}],
    ["a number", 2],
  ])("%s fails, saying which shapes are read", async (_name, body) => {
    expect(await contractProblem(orders, body)).toBe(
      "GET /api/orders answered a body where $ is none of what's read: a bare array, or an object with its rows in " +
        "`items` or `data` or `content` and how many there are in `total` or `totalElements` or `meta.total`.",
    )
  })

  test("a row or a total of another type is named where it is, under any key", async () => {
    expect(await contractProblem(orders, { data: [{ id: 1, code: 7 }] })).toContain(
      "$.data[0].code is number, not string",
    )
    expect(await contractProblem(orders, { data: rows, meta: { total: "2" } })).toContain("$.meta.total is string")
    expect(await contractProblem(orders, { items: 7 })).toContain("$.items is number, not array")
  })

  test.each([
    ["under its name", { data: rows, summary: { late: 1 } }],
    ["beside the rows", { data: rows, meta: { total: 2 }, late: 1 }],
  ])("its summary is read %s, and the contract holds", async (_name, body) => {
    expect(defaultRead(body).summary).toEqual({ late: 1 })
    expect(await contractProblem(summed, body)).toBeUndefined()
  })

  test("one that owes a summary and brings none fails", async () => {
    expect(await contractProblem(summed, { data: rows })).toContain("is missing")
  })
})

test("springService's summary is read beside its page too, and the contract holds", async () => {
  const page = { content: rows, page: { totalElements: 2, totalPages: 1, number: 0, size: 20 } }
  expect(await contractProblem(spring, { ...page, late: 1 })).toBeUndefined()
  expect(await contractProblem(spring, { ...page, summary: { late: 1 } })).toBeUndefined()
  expect(await contractProblem(spring, page)).toContain("is missing")
})

test("a feed and a count are documented in every shape they're read in", () => {
  const document = openApiDocument(defineApp({ resources: [orders] }))
  for (const lists of [auditLists, revisionLists, messageLists])
    for (const key of [...rowKeys, ...lists]) {
      const body = { [key]: rows, meta: { total: 2 } }
      expect(feedPageOf(body, lists)).toEqual({ items: rows, total: 2 })
      expect(schemaProblem(body, pageOf({}, { lists }), document)).toBeUndefined()
    }
  for (const body of [2, { count: 2 }, ...totalPaths.map((path) => holding(path, 2))]) {
    expect(countOf(body)).toBe(2)
    expect(schemaProblem(body, countSchema, document)).toBeUndefined()
  }
})
