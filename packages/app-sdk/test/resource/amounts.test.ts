import { describe, expect, test } from "vitest"
import * as v from "valibot"
import { z } from "zod"

import {
  amountFieldsOf,
  amountRecords,
  formSchemaOf,
  isCurrencyUnknown,
  issuePath,
  pathsOf,
  shownField,
  storedRecord,
  validate,
} from "../../src/entry/blocks.ts"
import { shownRecord } from "../../src/resource/amounts.ts"
import {
  ColumnKind,
  currencyOf,
  data,
  defineApp,
  defineResource,
  FieldKind,
  FormStage,
  groupField,
  hasMany,
  linesField,
  memoryService,
  moneyField,
  MoneyUnits,
  numberField,
  relationField,
  RowsMode,
  textField,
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

const orders = defineResource("amount-orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, { rows: [] }),
  title: (row) => row.currency,
  fields: {
    id: data(z.number()),
    currency: textField({ column: false }),
    total: moneyField({
      required: true,
      units: MoneyUnits.minor,
      currencyField: "currency",
      min: 100,
      max: 1_000_000,
      step: 5,
    }),
    deposit: moneyField({ units: MoneyUnits.minor, currency: "EUR", nullable: true }),
    lines: linesField(
      {
        sku: textField(),
        price: moneyField({ required: true, units: MoneyUnits.minor, currencyField: "currency", min: 0 }),
        quantity: numberField({ required: true }),
      },
      { required: true, column: false },
    ),
  },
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
    const fields = orders.formFields(FormStage.edit)
    const total = fields.find((field) => field.key === "total")!
    expect(total).toMatchObject({ kind: FieldKind.currency, minorUnits: true, min: 100 })
    expect(currencyOf(total, yen)).toBe("JPY")
    expect(fields.find((field) => field.key === "deposit")).toMatchObject({ currency: "EUR", minorUnits: true })
    expect(fields.at(-1)?.fields?.find((field) => field.key === "price")).toMatchObject({ kind: FieldKind.currency })
  })

  test("a currency the record doesn't give is unknown, not the app's", () => {
    defineApp({ money: { currency: "USD", units: MoneyUnits.minor } })
    const total = orders.columns()[0]!
    expect(currencyOf(total, {})).toBeUndefined()
    expect(isCurrencyUnknown(total, {})).toBe(true)
    expect(currencyOf(total, yen)).toBe("JPY")
  })

  test("a filter takes its field's money, and a number has none", () => {
    const plain = defineResource("amount-number", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows: [] }),
      title: (row) => row.currency,
      fields: {
        id: data(z.number()),
        total: moneyField({ units: MoneyUnits.minor, currency: "EUR", filter: true }),
        currency: textField({ filter: true }),
        weight: numberField(),
      },
    })
    expect(plain.filters().map(({ minorUnits, currency }) => [minorUnits, currency])).toEqual([
      [true, "EUR"],
      [undefined, undefined],
    ])
    expect(plain.columns().at(-1)).toMatchObject({ kind: ColumnKind.number })
    expect(plain.columns().at(-1)).not.toHaveProperty("currency")
  })

  test("a related record's amount reads the currency from that record", () => {
    const payment = z.object({ id: z.number(), orderId: z.number() })
    const payments = defineResource("amount-order-payments", {
      one: "Payment",
      other: "Payments",
      service: memoryService(payment, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        orderId: relationField(() => orders, { show: "currency", load: true, column: false, columns: ["total"] }),
      },
    })
    const [column] = payments.columns()
    expect(column).toMatchObject({ key: "order.total", kind: ColumnKind.currency, minorUnits: true })
    expect(currencyOf(column!, { order: dinar })).toBe("BHD")
    expect(shownRecord(payments, { id: 1, order: dinar })).toMatchObject({ order: { total: 12.345 } })
  })

  test("an amount in a related record's currency asks for it, and a new one reads the record it names", async () => {
    const paid = z.object({ id: z.number(), order: z.object({ id: z.number(), total: z.int() }), amount: z.int() })
    const service = memoryService(order, { rows: [yen, dinar] })
    const priced = defineResource("amount-priced", {
      one: "Order",
      other: "Orders",
      service,
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        currency: data(z.string()),
        total: moneyField({ units: MoneyUnits.minor, currencyField: "currency" }),
      },
    })
    const payments = defineResource("amount-paid", {
      one: "Payment",
      other: "Payments",
      service: memoryService(paid, { rows: [{ id: 1, order: { id: 2, total: 12_345 }, amount: 1500 }] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        order: relationField(() => priced, { show: "total", input: "orderId" }),
        amount: moneyField({ units: MoneyUnits.minor, currencyField: "order.currency" }),
      },
    })
    const signal = new AbortController().signal
    const paths = pathsOf(payments.columns())
    expect(paths).toEqual(["order", "amount", "order.currency"])
    const { items } = await payments.listWith(
      { filter: {}, sort: [], size: 5, position: { page: 1 } },
      { signal },
      paths,
    )
    const amount = payments.columns().at(-1)!
    expect(currencyOf(amount, items[0])).toBe("BHD")
    const input = { orderId: 1, amount: 1500 }
    const [related] = await amountRecords(payments, [{ values: input }], { signal })
    expect(storedRecord(payments, input, related)).toEqual(input)
    const [changed] = await amountRecords(payments, [{ values: { orderId: 2 }, record: items[0] }], { signal })
    expect(storedRecord(payments, { orderId: 2, amount: 1.5 }, changed)).toEqual({
      orderId: 2,
      amount: 1500,
    })
  })

  test("the amount of a record inside the record reads the currency from it", () => {
    const paid = z.object({ currency: z.string(), total: z.int() })
    const payments = defineResource("amount-payments", {
      one: "Payment",
      other: "Payments",
      service: memoryService(z.object({ id: z.number(), order: paid }), { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        order: groupField({
          currency: data(z.string()),
          total: moneyField({ units: MoneyUnits.minor, currencyField: "currency" }),
        }),
      },
    })
    const [total] = payments.embeddedColumns("order")
    expect(total).toMatchObject({ kind: ColumnKind.currency, minorUnits: true })
    expect(currencyOf(total!, dinar)).toBe("BHD")
    expect(shownRecord(payments, { id: 1, order: dinar })).toMatchObject({ order: { total: 12.345 } })
  })

  test("inline records' lines take their resource's amounts", () => {
    const items = defineResource("amount-items", {
      one: "Item",
      other: "Items",
      service: memoryService(line.extend({ id: z.number(), orderId: z.number() }), { rows: [] }),
      title: (row) => row.sku,
      fields: {
        id: data(z.number()),
        sku: textField(),
        price: moneyField({ required: true, units: MoneyUnits.minor, currency: "EUR", min: 0 }),
        quantity: numberField({ readOnly: true }),
        orderId: numberField({ readOnly: true }),
      },
    })
    const parent = defineResource("amount-parent", {
      one: "Order",
      other: "Orders",
      service: memoryService(z.object({ id: z.number() }), { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
      },
      related: { items: hasMany(() => items, { foreignKey: "orderId", mode: RowsMode.inline }) },
    })
    expect(parent.formFields(FormStage.create).at(-1)?.fields?.[1]).toMatchObject({ currency: "EUR", minorUnits: true })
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
    const custom = defineResource("amount-messages", {
      one: "Order",
      other: "Orders",
      service: memoryService(z.object({ a: z.number(), b: z.number() }), { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        a: moneyField({
          required: true,
          units: MoneyUnits.minor,
          currency: "EUR",
          schema: z.int().min(100, "At least one euro."),
        }),
        b: moneyField({ required: true, units: MoneyUnits.minor, currency: "EUR", min: 250 }),
      },
    })
    expect(await codesOf(formSchemaOf(custom, FormStage.create, ["a", "b"]), { a: 1, b: 1 })).toEqual([
      "a: At least one euro.",
      "b: Enter 2.5 or more.",
    ])
  })

  test("Valibot's limits read in the shown unit too", async () => {
    const withValibot = defineResource("amount-valibot", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        total: moneyField({
          required: true,
          units: MoneyUnits.minor,
          currency: "EUR",
          schema: v.pipe(v.number(), v.integer(), v.minValue(100), v.multipleOf(5)),
        }),
      },
    })
    const checked = formSchemaOf(withValibot, FormStage.create, ["total"])
    expect(await codesOf(checked, { total: 10 })).toEqual(["total: Enter 1 or more."])
    expect(await codesOf(checked, { total: 101 })).toEqual(["total: Enter a multiple of 0.05."])
    expect(await codesOf(checked, { total: 100.5 })).toEqual(["total: Use at most 2 decimals."])
  })

  test("a field without a rule takes any value, and an amount is still checked", async () => {
    const bare = defineResource("amount-bare", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        total: moneyField({ required: true, units: MoneyUnits.minor, currency: "EUR" }),
        note: textField({ label: "Note", column: false }),
      },
    })
    expect(await codesOf(formSchemaOf(bare, FormStage.create, ["total"]), { total: 0.5 })).toEqual([
      "total: Use at most 2 decimals.",
    ])
    expect(await codesOf(formSchemaOf(bare, FormStage.create, ["note"]), { note: "Any" })).toEqual([])
  })

  test("an amount in major units takes the decimals its currency has, the saved record's in an edit", async () => {
    const major = defineResource("amount-major", {
      one: "Invoice",
      other: "Invoices",
      service: memoryService({ rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        currency: textField({ label: "Currency" }),
        total: moneyField({ units: MoneyUnits.major, currency: "EUR", currencyField: "currency" }),
        lines: linesField({ price: moneyField({ units: MoneyUnits.major, currencyField: "currency" }) }),
      },
    })
    const keys = ["currency", "total", "lines"]
    const create = formSchemaOf(major, FormStage.create, keys)
    expect(await codesOf(create, { currency: "EUR", total: 12.34, lines: [{ price: 0.1 + 0.2 }] })).toEqual([])
    expect(await codesOf(create, { currency: "EUR", total: 12.345 })).toEqual(["total: Use at most 2 decimals."])
    expect(await codesOf(create, { currency: "JPY", total: 12.5 })).toEqual(["total: Enter a whole number."])
    expect(await codesOf(create, { currency: "KWD", total: 1.234, lines: [{ price: 1.2345 }] })).toEqual([
      "lines.0.price: Use at most 3 decimals.",
    ])
    const saved = { id: 1, currency: "KWD", total: 1, lines: [] }
    const edit = formSchemaOf(major, FormStage.edit, ["total"], { record: saved })
    expect(await codesOf(edit, { total: 1.234 })).toEqual([])
    expect(await codesOf(edit, { total: 1.2345 })).toEqual(["total: Use at most 3 decimals."])
  })

  test("a field's limits show in the unit people type", () => {
    const total = orders.formFields(FormStage.edit).find((field) => field.key === "total")!
    expect(shownField(total, dinar)).toMatchObject({ currency: "BHD", min: 0.1, max: 1000, multipleOf: 0.005 })
    expect(shownField(total, yen)).toMatchObject({ currency: "JPY", min: 100, max: 1_000_000, multipleOf: 5 })
  })
})

const wrongCurrency = () =>
  // @ts-expect-error -- an order has no such field
  defineResource("typed-amounts", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows: [] }),
    title: (row) => String(row.id),
    fields: { id: data(z.number()), deposit: moneyField({ currencyField: "moneda" }) },
  })
const wrongPaths = () => [
  defineResource("typed-paths", {
    one: "Payment",
    other: "Payments",
    service: memoryService(order, { rows: [] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      orderId: relationField(() => orders, { show: "currency", load: true }),
      total: moneyField({ currencyField: "order.currency" }),
      lines: linesField({ price: moneyField({ currencyField: "order.currency" }) }),
    },
  }),
  // @ts-expect-error -- the related order has no such field
  defineResource("typed-wrong-path", {
    one: "Payment",
    other: "Payments",
    service: memoryService(order, { rows: [] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      orderId: relationField(() => orders, { show: "currency", load: true }),
      total: moneyField({ currencyField: "order.moneda" }),
    },
  }),
  // @ts-expect-error -- neither the line nor its order has such a field
  defineResource("typed-wrong-line", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows: [] }),
    title: (row) => String(row.id),
    fields: { id: data(z.number()), lines: linesField({ price: moneyField({ currencyField: "moneda" }) }) },
  }),
]
// @ts-expect-error -- cents are money's
const wrongUnits = () => numberField({ units: MoneyUnits.minor })

describe("types", () => {
  test("a currency is one of the resource's own fields, and only money takes units", () => {
    expect([wrongCurrency, wrongPaths, wrongUnits]).toHaveLength(3)
  })
})
