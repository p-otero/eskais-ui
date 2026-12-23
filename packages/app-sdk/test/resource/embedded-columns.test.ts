import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ColumnKind,
  data,
  dateField,
  defineResource,
  linesField,
  memoryService,
  moneyField,
  MoneyUnits,
  numberField,
  textField,
} from "../../src/index.ts"

const line = z.object({
  sku: z.string().meta({ title: "SKU" }),
  price: z.number(),
  quantity: z.number(),
  due: z.string().meta({ format: "date" }),
})
const order = z.object({ id: z.number(), lines: z.array(line) })

describe("embeddedColumns", () => {
  test("a list's own fields are its table's columns, each of its kind", () => {
    const orders = defineResource("embedded-columns-orders", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        lines: linesField(
          {
            sku: textField({ label: "SKU" }),
            price: moneyField({ required: true, units: MoneyUnits.major, currency: "EUR" }),
            quantity: numberField({ required: true }),
            due: dateField(),
          },
          { required: true, column: false },
        ),
      },
    })
    expect(orders.embeddedColumns("lines").map(({ key, label, kind }) => ({ key, label, kind }))).toEqual([
      { key: "sku", label: "SKU", kind: ColumnKind.text },
      { key: "price", label: "Price", kind: ColumnKind.currency },
      { key: "quantity", label: "Quantity", kind: ColumnKind.number },
      { key: "due", label: "Due", kind: ColumnKind.date },
    ])
    expect(orders.embeddedColumns("missing")).toEqual([])
  })

  test("a field left out of the table stays out, and an amount keeps its own currency", () => {
    const orders = defineResource("embedded-columns-declared", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        lines: linesField(
          {
            price: moneyField({ label: "Price", required: true, units: MoneyUnits.major, currency: "USD" }),
            quantity: numberField({ required: true, column: false }),
            due: textField({ column: false }),
            sku: textField({ label: "SKU" }),
          },
          { required: true, column: false },
        ),
      },
    })
    expect(orders.embeddedColumns("lines")).toMatchObject([
      { key: "price", label: "Price", kind: ColumnKind.currency, currency: "USD" },
      { key: "sku", label: "SKU", kind: ColumnKind.text },
    ])
  })
})
