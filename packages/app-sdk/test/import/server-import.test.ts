import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { defineImport, type ServerImport } from "../../src/entry/files.ts"
import {
  data,
  defineResource,
  httpServiceError,
  memoryService,
  numberField,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
} from "../../src/index.ts"

const product = z.object({
  id: z.number(),
  sku: z.string().min(1),
  name: z.string().min(1),
  unitPrice: z.number().min(0),
})
type Product = z.infer<typeof product>

const products = defineResource("products", {
  one: "Product",
  other: "Products",
  service: memoryService(product, { rows: [] }),
  title: (row) => row.sku,
  fields: {
    id: data(z.number()),
    sku: textField({ required: true }),
    name: textField({ required: true }),
    unitPrice: numberField({ required: true, min: 0 }),
  },
})

const signal = new AbortController().signal

function backend(): ServerImport<Product> & { calls: { dryRun: boolean; rows: unknown[] }[] } {
  const calls: { dryRun: boolean; rows: unknown[] }[] = []
  return {
    calls,
    check(rows) {
      calls.push({ dryRun: true, rows })
      return Promise.resolve({
        created: 1,
        updated: 1,
        issues: rows.flatMap((row, index) =>
          row.sku === "DUP-1" ? [{ index, field: "sku", message: "SKU appears more than once in the file." }] : [],
        ),
      })
    },
    commit(rows) {
      calls.push({ dryRun: false, rows })
      if (rows.some((row) => row.sku === "DUP-1"))
        return Promise.reject(
          new ServiceFailure(
            httpServiceError(400, {
              errors: [{ property: `rows[${String(rows.length - 1)}].sku`, message: "SKU appears more than once." }],
            }),
          ),
        )
      return Promise.resolve({ created: rows.length, updated: 0 })
    },
  }
}

describe("a server-validated import", () => {
  test("the dry run joins the server's per-row issues to the rows they name", async () => {
    const server = backend()
    const importer = defineImport(products, { server })
    const preview = await importer.check([
      { sku: "NEW-1", name: "Bolt", unitPrice: 1 },
      { sku: "", name: "Nameless", unitPrice: 1 },
      { sku: "DUP-1", name: "Twice", unitPrice: 2 },
    ])
    expect(preview.invalid.map((row) => row.line)).toEqual([3])
    const checked = await importer.dryRun(preview, { signal })
    expect(server.calls[0]).toMatchObject({ dryRun: true, rows: [{ sku: "NEW-1" }, { sku: "DUP-1" }] })
    expect(checked.valid.map((row) => row.line)).toEqual([2])
    expect(checked.invalid.map((row) => [row.line, row.issues.map((issue) => issue.field)])).toEqual([
      [3, ["sku"]],
      [4, ["sku"]],
    ])
    expect(checked.invalid[1]?.issues[0]?.message).toBe("SKU appears more than once in the file.")
    expect({ created: checked.created, updated: checked.updated }).toEqual({ created: 1, updated: 1 })
  })

  test("without a server the dry run is the preview itself", async () => {
    const importer = defineImport(products)
    const preview = await importer.check([{ sku: "A", name: "A", unitPrice: 1 }])
    expect(await importer.dryRun(preview, { signal })).toBe(preview)
    expect(await importer.dryRun(preview)).toBe(preview)
  })

  test("run commits every row in one call", async () => {
    const server = backend()
    const importer = defineImport(products, { server })
    const preview = await importer.check([
      { sku: "A-1", name: "A", unitPrice: 1 },
      { sku: "B-1", name: "B", unitPrice: 2 },
    ])
    const progress = vi.fn()
    const summary = await importer.run(preview.valid, { signal, onProgress: progress })
    expect(summary).toEqual({ total: 2, created: 2, updated: 0, failed: [], cancelled: false, leftOut: [] })
    expect(server.calls).toHaveLength(1)
    expect(progress).toHaveBeenLastCalledWith(2, 2)
  })

  test("a commit refused with rows[i] errors fails those rows, by their line", async () => {
    const importer = defineImport(products, { server: backend() })
    const preview = await importer.check([
      { sku: "A-1", name: "A", unitPrice: 1 },
      { sku: "DUP-1", name: "B", unitPrice: 2 },
    ])
    const summary = await importer.run(preview.valid, { signal })
    expect(summary.created).toBe(0)
    expect(summary.failed.map((failure) => [failure.line, failure.error.message])).toEqual([
      [3, "sku: SKU appears more than once."],
    ])
  })

  test("a commit that fails without naming rows fails every row, and an abort cancels", async () => {
    const down: ServerImport<Product> = {
      check: () => Promise.resolve({ issues: [] }),
      commit: () => Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.server, "Down."))),
    }
    const rows = (await defineImport(products).check([{ sku: "A", name: "A", unitPrice: 1 }])).valid
    const failed = await defineImport(products, { server: down }).run(rows, { signal })
    expect(failed.failed.map((failure) => failure.error.message)).toEqual(["Down."])
    const aborted: ServerImport<Product> = {
      ...down,
      commit: () => Promise.reject(new DOMException("Aborted", "AbortError")),
    }
    expect((await defineImport(products, { server: aborted }).run(rows, { signal })).cancelled).toBe(true)
  })
})
