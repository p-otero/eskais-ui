import { describe, expect, test } from "vitest"
import { z } from "zod"

import { defineImport, ImportMode, ImportRowAction, type ServerImport } from "../../src/entry/files.ts"
import { data, defineResource, memoryService, numberField, textField } from "../../src/index.ts"

const product = z.object({
  id: z.number(),
  sku: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  unitPrice: z.number().min(0),
  stockOnHand: z.number().int().min(0),
  reorderPoint: z.number().int().min(0),
})
type Product = z.infer<typeof product>

const products = defineResource<Product>()("products", {
  one: "Product",
  other: "Products",
  schema: product,
  service: memoryService(product, { rows: [] }),
  title: (row) => row.sku,
  fields: {
    id: data(z.number()),
    sku: textField({ required: true }),
    name: textField({ required: true }),
    category: textField(),
    unitPrice: numberField({ required: true, min: 0 }),
    stockOnHand: numberField({ required: true, integer: true, min: 0 }),
    reorderPoint: numberField({ required: true, integer: true, min: 0 }),
  },
})

const signal = new AbortController().signal
const known = new Set(["WN-M6"])

function backend(): ServerImport<Product> & { sent: Partial<Product>[][] } {
  const sent: Partial<Product>[][] = []
  return {
    sent,
    check(rows) {
      sent.push(rows)
      const issues = rows.flatMap((row, index) =>
        row.unitPrice !== undefined && Number.isNaN(Number(row.unitPrice))
          ? [{ index, field: "unitPrice", message: "Unit price must be a number." }]
          : [],
      )
      const actions = rows.map((row, index) => ({
        index,
        action: known.has(String(row.sku)) ? ImportRowAction.update : ImportRowAction.create,
      }))
      return Promise.resolve({ issues, actions, created: 1, updated: 1 })
    },
    commit: (rows) => Promise.resolve({ created: rows.length - 1, updated: 1 }),
  }
}

const csv = [
  "sku,name,unitPrice,stockOnHand,reorderPoint",
  "NEW-1,Bolt,0.25,10,5",
  "WN-M6,,,,20",
  "NEW-2,Washer,n/a,3,1",
].join("\n")

describe("a server dry run that decides creates and updates", () => {
  test("localCheck: false sends a partial update row to the server instead of dropping it", async () => {
    const server = backend()
    const importer = defineImport(products, { server, mode: ImportMode.upsert, key: "sku", localCheck: false })
    const table = importer.read(csv)
    const records = importer.recordsOf(table, importer.match(table.header))
    const preview = await importer.check(records)
    expect(preview.invalid).toEqual([])
    const checked = await importer.dryRun(preview, { signal })
    expect(server.sent[0]?.[1]).toEqual({ sku: "WN-M6", reorderPoint: 20 })
    expect(checked.rows.map((row) => [row.line, row.action, row.issues.map((issue) => issue.message)])).toEqual([
      [2, ImportRowAction.create, []],
      [3, ImportRowAction.update, []],
      [4, ImportRowAction.create, ["Unit price must be a number."]],
    ])
  })

  test("a number column keeps a cell that isn't a number as its text, for the server to word", () => {
    const importer = defineImport(products, { localCheck: false })
    const table = importer.read(csv)
    const records = importer.recordsOf(table, importer.match(table.header))
    expect(records[2]).toEqual({ sku: "NEW-2", name: "Washer", unitPrice: "n/a", stockOnHand: 3, reorderPoint: 1 })
  })

  test("by default the create schema still checks each row in the browser first", async () => {
    const importer = defineImport(products, { server: backend() })
    const table = importer.read(csv)
    const preview = await importer.check(importer.recordsOf(table, importer.match(table.header)))
    expect(preview.invalid.map((row) => row.line)).toEqual([3, 4])
  })
})
