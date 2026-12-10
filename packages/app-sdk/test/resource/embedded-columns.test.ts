import { describe, expect, test } from "vitest"
import { z } from "zod"

import { ColumnKind, defineResource, embeds, FieldKind, memoryService } from "../../src/index.ts"

const line = z.object({
  sku: z.string().meta({ title: "SKU" }),
  price: z.number(),
  quantity: z.number(),
  due: z.string().meta({ format: "date" }),
})
const order = z.object({ id: z.number(), lines: z.array(line) })

describe("embeddedColumns", () => {
  test("an embedded list's fields take a table's column kinds, from the form's fields or the schema", () => {
    const orders = defineResource<z.infer<typeof order>>()({
      key: "embedded-columns-orders",
      schema: order,
      service: memoryService(order, { rows: [] }),
      relations: { lines: embeds(z.array(line)) },
      fields: [{ key: "lines", fields: [{ key: "price", as: FieldKind.currency }] }],
    })
    expect(orders.embeddedColumns("lines").map(({ key, label, kind }) => ({ key, label, kind }))).toEqual([
      { key: "sku", label: "SKU", kind: ColumnKind.text },
      { key: "price", label: "price", kind: ColumnKind.currency },
      { key: "quantity", label: "quantity", kind: ColumnKind.number },
      { key: "due", label: "due", kind: ColumnKind.date },
    ])
    expect(orders.embeddedColumns("missing")).toEqual([])
  })

  test("the relation's `columns` pick and order them, with a currency of their own", () => {
    const orders = defineResource<z.infer<typeof order>>()({
      key: "embedded-columns-declared",
      schema: order,
      service: memoryService(order, { rows: [] }),
      relations: {
        lines: embeds(z.array(line), {
          columns: [{ key: "price", label: "Price", as: ColumnKind.currency, currency: "USD" }, { key: "sku" }],
        }),
      },
    })
    expect(orders.embeddedColumns("lines")).toMatchObject([
      { key: "price", label: "Price", kind: ColumnKind.currency, currency: "USD" },
      { key: "sku", label: "SKU", kind: ColumnKind.text },
    ])
  })
})
