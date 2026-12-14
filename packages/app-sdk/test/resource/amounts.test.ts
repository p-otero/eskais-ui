import { describe, expect, test } from "vitest"
import * as v from "valibot"
import { z } from "zod"

import {
  amountFieldsOf,
  belongsTo,
  ColumnKind,
  currencyOf,
  defineLocale,
  defineResource,
  embeds,
  FieldKind,
  FormStage,
  formSchemaOf,
  hasMany,
  issuePath,
  memoryService,
  RowsMode,
  shownField,
  shownRecord,
  storedRecord,
  validate,
  type StandardSchema,
} from "../../src/index.ts"

const line = z.object({ sku: z.string(), price: z.int().min(0), quantity: z.number() })
const order = z.object({
  id: z.number(),
  currency: z.string(),
  total: z.int().min(100).max(1_000_000).multipleOf(5),
  deposit: z.int().nullable(),
  lines: z.array(line),
})
type Order = z.infer<typeof order>

const orders = defineResource<Order>()({
  key: "amount-orders",
  schema: order,
  service: memoryService(order, { rows: [] }),
  relations: { lines: embeds(z.array(line)) },
  columns: [
    { key: "total", minorUnits: true, currency: (row) => row.currency },
    { key: "deposit", currency: "EUR" },
  ],
  fields: [
    { key: "currency" },
    { key: "total" },
    { key: "deposit", minorUnits: true },
    {
      key: "lines",
      fields: [{ key: "price", minorUnits: true, currency: (_line, record) => String(record.currency) }],
    },
  ],
})

const yen: Order = { id: 1, currency: "JPY", total: 1500, deposit: null, lines: [{ sku: "A", price: 5, quantity: 1 }] }
const dinar: Order = {
  id: 2,
  currency: "BHD",
  total: 12_345,
  deposit: 1234,
  lines: [{ sku: "A", price: 1005, quantity: 2 }],
}

const codesOf = async (schema: StandardSchema | undefined, value: unknown) => {
  const result = await validate(schema!, value)
  return (result.issues ?? []).map((issue) => `${issuePath(issue)}: ${issue.message}`)
}

describe("an amount's declaration", () => {
  test("a column and a field of the same key share it, and it says the kind", () => {
    const columns = orders.columns()
    expect(columns.map(({ key, kind, minorUnits }) => ({ key, kind, minorUnits }))).toEqual([
      { key: "total", kind: ColumnKind.currency, minorUnits: true },
      { key: "deposit", kind: ColumnKind.currency, minorUnits: true },
    ])
    const fields = orders.fields(FormStage.edit)
    const total = fields.find((field) => field.key === "total")!
    expect(total).toMatchObject({ kind: FieldKind.currency, minorUnits: true, min: 100 })
    expect(currencyOf(total, yen)).toBe("JPY")
    expect(fields.find((field) => field.key === "deposit")).toMatchObject({ currency: "EUR", minorUnits: true })
    expect(fields.at(-1)?.fields?.find((field) => field.key === "price")).toMatchObject({ kind: FieldKind.currency })
  })

  test("a currency the record doesn't give is the locale's", () => {
    const locale = defineLocale("en", { currency: "USD" })
    const total = orders.in(locale).columns()[0]!
    expect(currencyOf(total, {})).toBe("USD")
    expect(currencyOf(total, yen)).toBe("JPY")
  })

  test("a column of type number keeps no symbol, and a filter takes its column's", () => {
    const plain = defineResource<Order>()({
      key: "amount-number",
      schema: order,
      service: memoryService(order, { rows: [] }),
      columns: [{ key: "total", as: ColumnKind.number, minorUnits: true }],
      filters: [{ key: "total" }, { key: "currency" }],
    })
    expect(plain.columns()[0]).toMatchObject({ kind: ColumnKind.number, minorUnits: true })
    expect(plain.fields(FormStage.edit).find((field) => field.key === "total")).toMatchObject({
      kind: FieldKind.number,
      minorUnits: true,
    })
    expect(plain.filters().map((filter) => filter.minorUnits)).toEqual([true, undefined])
  })

  test("a related record's amount reads the currency from that record", () => {
    const payment = z.object({ id: z.number(), orderId: z.number() })
    const payments = defineResource<z.infer<typeof payment>>()({
      key: "amount-payments",
      schema: payment,
      service: memoryService(payment, { rows: [] }),
      relations: { order: belongsTo(() => orders, { key: "orderId" }) },
      columns: [{ key: "order.total" }],
    })
    const [column] = payments.columns()
    expect(column).toMatchObject({ kind: ColumnKind.currency, minorUnits: true })
    expect(currencyOf(column!, { order: dinar })).toBe("BHD")
    expect(shownRecord(payments, { id: 1, order: dinar })).toMatchObject({ order: { total: 12.345 } })
  })

  test("inline records' lines take their resource's amounts", () => {
    const items = defineResource<z.infer<typeof line> & { id: number; orderId: number }>()({
      key: "amount-items",
      schema: line.extend({ id: z.number(), orderId: z.number() }),
      service: memoryService(line.extend({ id: z.number(), orderId: z.number() }), { rows: [] }),
      fields: [{ key: "sku" }, { key: "price", minorUnits: true, currency: "EUR" }],
    })
    const parent = defineResource<{ id: number }>()({
      key: "amount-parent",
      schema: z.object({ id: z.number() }),
      service: memoryService(z.object({ id: z.number() }), { rows: [] }),
      relations: { items: hasMany(() => items, { foreignKey: "orderId", mode: RowsMode.inline }) },
    })
    expect(parent.fields(FormStage.create).at(-1)?.fields?.[1]).toMatchObject({ currency: "EUR", minorUnits: true })
  })
})

describe("records as people and agents see them", () => {
  test("every declared amount follows the record's currency, once each", () => {
    expect(amountFieldsOf(orders).map((field) => field.key)).toEqual(["total", "deposit", "lines"])
    expect(shownRecord(orders, yen)).toEqual(yen)
    expect(shownRecord(orders, dinar)).toEqual({
      ...dinar,
      total: 12.345,
      deposit: 12.34,
      lines: [{ sku: "A", price: 1.005, quantity: 2 }],
    })
  })

  test("what's shown stores back to the same record", () => {
    for (const row of [yen, dinar]) expect(storedRecord(orders, shownRecord(orders, row))).toEqual(row)
  })

  test("a partial input reads the currency from the record it changes, and a new one from itself", () => {
    expect(storedRecord(orders, { total: 1.5 }, dinar)).toEqual({ total: 1500 })
    expect(storedRecord(orders, { total: 1500, currency: "JPY" }, dinar)).toEqual({ total: 1500, currency: "JPY" })
  })
})

const schema = (record?: unknown) => formSchemaOf(orders, FormStage.edit, ["total", "deposit", "lines"], { record })

describe("the schema a form checks", () => {
  test("limits read in the unit people type, and an amount too precise is refused, not rounded", async () => {
    expect(await codesOf(schema(), { ...dinar, total: 10 })).toEqual(["total: Enter 0.1 or more."])
    expect(await codesOf(schema(), { ...dinar, currency: "EUR", total: 2_000_000 })).toEqual([
      "total: Enter 10,000 or less.",
    ])
    expect(await codesOf(schema(), { ...dinar, total: 1001 })).toEqual(["total: Enter a multiple of 0.005."])
    expect(await codesOf(schema(), { ...dinar, currency: "EUR", total: 1234.5 })).toEqual([
      "total: Use at most 2 decimals.",
    ])
    expect(await codesOf(schema(), { ...yen, total: 1500.5 })).toEqual(["total: Enter a whole number."])
    expect(await codesOf(schema(), dinar)).toEqual([])
  })

  test("a line's amounts are checked with the currency of the record they're in", async () => {
    const lines = [{ sku: "A", price: 100.5, quantity: 1 }]
    expect(await codesOf(schema(), { ...dinar, lines })).toEqual(["lines.0.price: Use at most 3 decimals."])
    expect(await codesOf(schema(dinar), { total: 1500.5, deposit: null, lines: [] })).toContain(
      "total: Use at most 3 decimals.",
    )
  })

  test("an amount past what a number holds to the cent is refused", async () => {
    expect(await codesOf(schema(), { ...dinar, currency: "EUR", deposit: 1e16 })).toEqual([
      "deposit: Enter 10,000,000,000,000 or less.",
    ])
  })

  test("a message the app wrote stays, and one that names the stored limit is worded again", async () => {
    const custom = defineResource<{ a: number; b: number }>()({
      key: "amount-messages",
      schema: z.object({ a: z.int().min(100, "At least one euro."), b: z.int().min(250) }),
      service: memoryService(z.object({ a: z.number(), b: z.number() }), { rows: [] }),
      fields: [
        { key: "a", minorUnits: true, currency: "EUR" },
        { key: "b", minorUnits: true, currency: "EUR" },
      ],
    })
    expect(await codesOf(formSchemaOf(custom, FormStage.create, ["a", "b"]), { a: 1, b: 1 })).toEqual([
      "a: At least one euro.",
      "b: Enter 2.5 or more.",
    ])
  })

  test("Valibot's limits read in the shown unit too", async () => {
    const own = v.object({ total: v.pipe(v.number(), v.integer(), v.minValue(100), v.multipleOf(5)) })
    const withValibot = defineResource<{ total: number }>()({
      key: "amount-valibot",
      schema: own,
      service: memoryService(order, { rows: [] }),
      fields: [{ key: "total", minorUnits: true, currency: "EUR" }],
    })
    const checked = formSchemaOf(withValibot, FormStage.create, ["total"])
    expect(await codesOf(checked, { total: 10 })).toEqual(["total: Enter 1 or more."])
    expect(await codesOf(checked, { total: 101 })).toEqual(["total: Enter a multiple of 0.05."])
    expect(await codesOf(checked, { total: 100.5 })).toEqual(["total: Use at most 2 decimals."])
  })

  test("without a schema the amounts are still checked", async () => {
    const bare = defineResource<{ total: number }>()({
      key: "amount-bare",
      service: memoryService(order, { rows: [] }),
      fields: [{ key: "total", minorUnits: true, currency: "EUR" }, { key: "note" }],
    })
    expect(await codesOf(formSchemaOf(bare, FormStage.create, ["total"]), { total: 0.5 })).toEqual([
      "total: Use at most 2 decimals.",
    ])
    expect(formSchemaOf(bare, FormStage.create, ["note"])).toBeUndefined()
  })

  test("a field's limits show in the unit people type", () => {
    const total = orders.fields(FormStage.edit).find((field) => field.key === "total")!
    expect(shownField(total, dinar)).toMatchObject({ currency: "BHD", min: 0.1, max: 1000, multipleOf: 0.005 })
    expect(shownField(total, yen)).toMatchObject({ currency: "JPY", min: 100, max: 1_000_000, multipleOf: 5 })
  })
})

describe("types", () => {
  test("a currency reads the resource's own row, and only an amount takes minorUnits", () => {
    const typed = defineResource<Order>()({
      key: "typed-amounts",
      schema: order,
      service: memoryService(order, { rows: [] }),
      columns: [
        { key: "total", minorUnits: true, currency: (row) => row.currency },
        // @ts-expect-error -- an order has no such field
        { key: "deposit", currency: (row) => String(row.moneda) },
      ],
      fields: [
        // @ts-expect-error -- cents are said with a boolean
        { key: "total", minorUnits: 2 },
      ],
    })
    expect(typed.key).toBe("typed-amounts")
  })
})
