import { describe, expect, test } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  actionFields,
  changeRecords,
  ChangeSide,
  linesTotalText,
  formSchemaOf,
  storedFilter,
  validate,
  valueAt,
} from "../../src/entry/blocks.ts"
import { Aggregate, defineMetric, MetricFormat } from "../../src/entry/features.ts"
import {
  currencyOf,
  data,
  defineAction,
  defineLocale,
  defineResource,
  FieldKind,
  FilterKind,
  format,
  FormStage,
  linesField,
  memoryService,
  moneyField,
  MoneyUnits,
  numberField,
  quantityTimes,
  textField,
} from "../../src/index.ts"
import { defineExport, defineImport, ExportFormat, ExportOutcomeKind } from "../../src/entry/files.ts"
import { historyWords } from "../../src/entry/history.ts"
import { shownFilter } from "../../src/resource/amounts.ts"

const line = z.object({ id: z.number(), price: z.int(), quantity: z.number(), currency: z.string().optional() })
const order = z.object({
  id: z.number(),
  currency: z.string(),
  total: z.int().min(100),
  lines: z.array(line),
})
type Order = z.infer<typeof order>

const rows: Order[] = [
  { id: 1, currency: "EUR", total: 123_456, lines: [] },
  { id: 2, currency: "JPY", total: 1500, lines: [] },
  { id: 3, currency: "BHD", total: -1005, lines: [] },
]

const english = defineLocale("en", { base: en })
const orders = defineResource<Order>()("amount-places", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, { rows }),
  title: (row) => row.currency,
  fields: {
    id: numberField({ readOnly: true }),
    currency: textField(),
    total: moneyField({ required: true, units: MoneyUnits.minor, currencyField: "currency", min: 100, filter: true }),
    lines: linesField(
      {
        id: data(z.number()),
        price: moneyField({ required: true, units: MoneyUnits.minor, currencyField: "currency" }),
        quantity: numberField({ required: true }),
        currency: textField(),
      },
      { required: true, column: false },
    ),
  },
}).in(english)

const fmt = format("en", { currency: "EUR" })

const currencyIn = (row: unknown) => String(valueAt(row, "currency"))

describe("a line total", () => {
  const price = { key: "price", minorUnits: true, currency: "EUR" }
  const total = { amount: quantityTimes("price") }

  test("is in minor units where the lines are, in their currency, with no drift", () => {
    const lines = Array.from({ length: 10 }, () => ({ price: 10, quantity: 1 }))
    expect(linesTotalText(lines, total, { fields: [price], fmt })).toBe("€1.00")
    expect(linesTotalText([], total, { fields: [price], fmt })).toBe("€0.00")
    expect(
      linesTotalText([{ price: 1500, quantity: 2 }], total, { fields: [{ ...price, currency: "JPY" }], fmt }),
    ).toBe("¥3,000")
  })

  test("sums each currency apart, and reads it from the record", () => {
    const own = { ...price, currency: (row: unknown) => currencyIn(row) }
    const lines = [
      { price: 1234, quantity: 1, currency: "EUR" },
      { price: 500, quantity: 2, currency: "USD" },
      { price: 66, quantity: 1, currency: "EUR" },
    ]
    expect(linesTotalText(lines, total, { fields: [own], fmt })).toBe("€13.00 and $10.00")
    const ofRecord = { ...price, currency: (_row: unknown, record?: unknown) => currencyIn(record) }
    expect(linesTotalText(lines, total, { fields: [ofRecord], record: rows[2], fmt })).toMatch(/^BHD\s2\.300$/u)
  })

  test("declares another unit, and stays a plain number without one", () => {
    const hours = { amount: (entry: Readonly<Record<string, unknown>>) => Number(entry.quantity), minorUnits: false }
    expect(linesTotalText([{ price: 1, quantity: 2.5 }], hours, { fields: [price], fmt })).toBe("2.5")
    expect(linesTotalText([{ price: 2, quantity: 2 }], { ...total, currency: "USD" }, { fmt })).toBe("$4.00")
  })
})

describe("a metric", () => {
  const sum = { aggregate: Aggregate.sum, field: "total", filter: {} } as const

  test("over an amount reads as money, its values and target stored", async () => {
    const metric = defineMetric(orders, { id: "sum", ...sum, currency: "EUR", target: 200_000 })
    const value = await metric.load()
    expect(value).toMatchObject({ value: 123_951, formatted: "€1,239.51", target: 200_000 })
    expect(metric.shown(123_951)).toBe(1239.51)
  })

  test("takes a fixed currency from its field, and asks for one when it depends on the record", () => {
    expect(() => defineMetric(orders, { id: "mixed", ...sum })).toThrow(/give the metric a currency/u)
    const fixed = defineResource("amount-metric", {
      one: "Order",
      other: "Orders",
      service: memoryService(order, { rows }),
      title: (row) => row.currency,
      fields: {
        id: data(z.number()),
        currency: textField({ column: false }),
        total: moneyField({ required: true, units: MoneyUnits.minor, currency: "JPY", min: 100 }),
        lines: data(z.array(line)),
      },
    })
    expect(defineMetric(fixed, { id: "yen", ...sum }).format(1500)).toBe("¥1,500")
    expect(defineMetric(fixed, { id: "count", aggregate: Aggregate.count }).format(1500)).toBe("1,500")
    expect(defineMetric(fixed, { id: "ratio", ...sum, format: MetricFormat.percent }).format(0.5)).toBe("50%")
  })
})

describe("filters", () => {
  test("compare numbers, shown in the currency's unit and stored in minor units", () => {
    expect(orders.filters()).toMatchObject([{ key: "total", kind: FilterKind.numberRange, minorUnits: true }])
    const shown = { total: { op: "between", min: 12.34, max: 1.1 }, currency: "EUR" }
    const stored = { total: { op: "between", min: 1234, max: 110 }, currency: "EUR" }
    expect(storedFilter(orders, shown)).toEqual(stored)
    expect(shownFilter(orders, stored)).toEqual(shown)
    expect(() => storedFilter(orders, { total: { op: "gte", value: 1.005 } })).toThrow(
      new RangeError("Total: Use at most 2 decimals."),
    )
  })
})

describe("files", () => {
  test("an import reads amounts as people write them, each in its row's currency", async () => {
    const importer = defineImport(orders)
    const table = importer.read("currency,total\r\nEUR,12.34\r\nBHD,1.005\r\nJPY,1500\r\nEUR,1.005\r\nEUR,0.5\r\n")
    const records = importer.recordsOf(table, { currency: "currency", total: "total" })
    expect(records.map((record) => record.total)).toEqual([1234, 1005, 1500, 100.5, 50])
    const checked = await importer.check(records)
    expect(
      checked.invalid.map(({ line: at, issues }) => [at, issues.find((issue) => issue.field === "total")]),
    ).toEqual(
      expect.arrayContaining([
        [5, { field: "total", message: "Use at most 2 decimals." }],
        [6, { field: "total", message: "Enter 1 or more." }],
      ]),
    )
    const csv = importer.errorsCsv(checked.invalid, "Problem", "Line")
    expect(csv).toContain("EUR,1.005,")
    expect(csv).toContain("EUR,0.5,")
  })

  test("an export writes them as people read them", async () => {
    const exporter = defineExport(orders, {
      formats: [ExportFormat.json, ExportFormat.csv],
      columns: ["currency", "total", { key: "raw", value: (row) => row.total }],
    })
    const read = async (kind: ExportFormat) => {
      const made = await exporter.run({ filter: {}, sort: [], search: undefined }, { format: kind })
      return made.kind === ExportOutcomeKind.file ? made.file.text() : ""
    }
    expect(JSON.parse(await read(ExportFormat.json))).toEqual([
      { currency: "EUR", total: 1234.56, raw: 123_456 },
      { currency: "JPY", total: 1500, raw: 1500 },
      { currency: "BHD", total: -1.005, raw: -1005 },
    ])
    expect(await read(ExportFormat.csv)).toContain("EUR,1234.56,123456")
  })
})

describe("history", () => {
  const words = historyWords(orders)

  test("words each side in the currency the record had", () => {
    const changes = [
      { path: "currency", before: "JPY", after: "EUR", hidden: false },
      { path: "total", before: 1500, after: 1234, hidden: false },
    ]
    const records = changeRecords(changes, rows[0])
    expect(words.change(changes[1]!, records)).toBe("Total: ¥1,500 → €12.34")
    expect(words.value(changes[1]!, ChangeSide.after, records)).toBe("€12.34")
  })

  test("reads a line's currency from that line", () => {
    const record = { ...rows[0], lines: [{ id: 7, price: 1005, quantity: 1, currency: "BHD" }] }
    const change = { path: "lines.price", rows: ["7"], before: 1000, after: 1005, hidden: false }
    expect(words.value(change, ChangeSide.after, { after: record }).replace(/\s/u, " ")).toBe("BHD 1.005")
  })
})

describe("an action's input", () => {
  const refund = defineAction(orders, {
    id: "amount-places.refund",
    input: {
      total: moneyField({ units: MoneyUnits.minor, currencyField: "currency", required: true }),
      fee: moneyField({ required: true, units: MoneyUnits.minor, currency: "EUR" }),
      reason: textField(),
    },
    run: () => Promise.resolve(),
  })

  test("named like its resource's amount is that amount, in the row's currency", () => {
    const [total, fee, reason] = actionFields(refund, { row: rows[1], session: undefined })
    expect(total).toMatchObject({ kind: FieldKind.currency, minorUnits: true })
    expect(currencyOf(total!, { total: 1 })).toBe("JPY")
    expect(fee).toMatchObject({ kind: FieldKind.currency, minorUnits: true, currency: "EUR" })
    expect(reason?.minorUnits).toBeUndefined()
  })

  test("says when it isn't", () => {
    const major = defineAction(orders, {
      id: "amount-places.major",
      input: {
        total: moneyField({ units: MoneyUnits.major, currencyField: "currency", required: true }),
        fee: numberField({ required: true, integer: true }),
        reason: textField(),
      },
      run: () => Promise.resolve(),
    })
    expect(actionFields(major)[0]?.minorUnits).toBeUndefined()
  })
})

test("a formatter prints minor units with every decimal of the currency", () => {
  expect(fmt.currency(1234, "EUR", { minorUnits: true })).toBe("€12.34")
  expect(fmt.currency(1200, "EUR", { minorUnits: true })).toBe("€12.00")
  expect(fmt.currency(1200, "JPY", { minorUnits: true })).toBe("¥1,200")
  expect(fmt.currency(1200, "IQD", { minorUnits: true }).replace(/\s/u, " ")).toBe("IQD 1.200")
  expect(fmt.currency(1_234_567, "EUR", { minorUnits: true, maximumFractionDigits: 0 })).toBe("€12,346")
  expect(orders.formFields(FormStage.edit).length).toBe(3)
})

test("an amount in major units says its currency isn't known before it counts its decimals", async () => {
  const quotes = defineResource("amount-places-quotes", {
    one: "Quote",
    other: "Quotes",
    service: memoryService({ rows: [] }),
    title: (row) => String(row.id),
    fields: {
      id: numberField(),
      currency: textField({ label: "Currency" }),
      total: moneyField({ units: MoneyUnits.major, currencyField: "currency" }),
    },
  })
  const schema = formSchemaOf(quotes, FormStage.create, ["currency", "total"])
  if (schema === undefined) throw new Error("The form has no schema.")
  const messages = async (values: Record<string, unknown>) =>
    (await validate(schema, values)).issues?.map((issue) => issue.message)
  expect(await messages({ total: 12.345 })).toEqual(["Its currency isn't known: Currency is missing."])
  expect(await messages({ currency: "EUR", total: 12.345 })).toEqual(["Use at most 2 decimals."])
  expect(await messages({ currency: "BHD", total: 12.345 })).toBeUndefined()
})
