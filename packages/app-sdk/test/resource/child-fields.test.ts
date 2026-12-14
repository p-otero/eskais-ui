import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  belongsTo,
  ColumnKind,
  defineLocale,
  defineResource,
  defineValues,
  embeds,
  FieldKind,
  FormStage,
  hasMany,
  memoryService,
  numberStep,
  RowsMode,
  type FieldDef,
  type ResolvedField,
} from "../../src/index.ts"
import { isFunction } from "../../src/core/guards.ts"

const line = z.object({
  id: z.number().optional(),
  sku: z.string().meta({ title: "SKU", description: "From the label." }),
  status: z.enum(["open", "in_stock", "sold_out", "lost"]),
  price: z.number().min(0).multipleOf(0.01),
  note: z.string(),
})
const address = z.object({ city: z.string(), kind: z.enum(["home", "work"]) })
const order = z.object({ id: z.number(), lines: z.array(line), shipping: address })

type Child = ResolvedField<Record<string, unknown>>

const context = { row: undefined, values: {}, session: undefined }

function childrenOf(
  fields: readonly FieldDef<Record<string, unknown>>[],
  key = "lines",
  messages: Record<string, unknown> = {},
) {
  const orders = defineResource<z.infer<typeof order>>()({
    key: "child-orders",
    schema: order,
    service: memoryService(order, { rows: [] }),
    relations: {
      lines: embeds(z.array(line), { columns: [{ key: "price", as: ColumnKind.currency, currency: "USD" }] }),
      shipping: embeds(address),
    },
    fields: [{ key, fields }],
  })
  const locale = defineLocale("en", { messages: { resources: { "child-orders": messages } } })
  const children = orders.in(locale).fields(FormStage.create)[0]?.fields ?? []
  return Object.fromEntries(children.map((child) => [child.key, child])) as Record<string, Child>
}

function labelsOf(field: Child | undefined) {
  const options = field?.options
  return isFunction(options) ? undefined : options?.map((option) => option.label)
}

const drawOwn = () => "own"
const loadOptions = () => Promise.resolve([{ value: "a", label: "A" }])

describe("a relation's child fields take what the app declares, as a top-level field does", () => {
  test("its words, options and layout", () => {
    const { sku, status, note } = childrenOf([
      { key: "sku", label: "Code", description: "Printed on the box.", placeholder: "AB-1" },
      { key: "status", valueLabels: { in_stock: "Ready" }, colSpan: 2 },
      { key: "note", as: FieldKind.select, options: [{ value: "a", label: "First" }] },
    ])
    expect(sku).toMatchObject({ label: "Code", description: "Printed on the box.", placeholder: "AB-1" })
    expect(labelsOf(status)).toEqual(["Open", "Ready", "Sold out", "Lost"])
    expect(status?.colSpan).toBe(2)
    expect(note).toMatchObject({ kind: FieldKind.select, options: [{ value: "a", label: "First" }] })
  })

  test("its rules: hidden, read-only, its stage and its permission", () => {
    const { id, price, note, status } = childrenOf([
      { key: "id", hidden: true },
      { key: "price", readOnly: (_row, { values }) => "sku" in Object(values) },
      { key: "note", only: FormStage.edit },
      { key: "status", requires: "orders.status" },
    ])
    expect(id?.hidden({})).toBe(true)
    expect(price?.hidden({})).toBe(false)
    expect(price?.readOnly(undefined, context)).toBe(false)
    expect(price?.readOnly(undefined, { ...context, values: { sku: "A" } })).toBe(true)
    expect(note).toBeUndefined()
    expect(status?.requires).toBe("orders.status")
  })

  test("its own control: render, multiple and an options loader", () => {
    const { sku, note } = childrenOf([
      { key: "sku", render: drawOwn },
      { key: "note", as: FieldKind.select, multiple: true, options: loadOptions },
    ])
    expect(sku?.render).toBe(drawOwn)
    expect(note).toMatchObject({ kind: FieldKind.select, multiple: true, options: loadOptions })
  })

  test("values declared once give its options, their order and labels", () => {
    const Status = { lost: "lost", open: "open" } as const
    const statuses = defineValues(Status, { labels: { lost: "Gone" } })
    const { status } = childrenOf([{ key: "status", values: statuses }])
    expect(status).toMatchObject({ kind: FieldKind.radio })
    expect(labelsOf(status)).toEqual(["Gone", "Open"])
  })

  test("an amount takes the currency of its column, or the locale's", () => {
    const { price, note } = childrenOf([{ key: "note", as: FieldKind.currency }])
    expect(price).toMatchObject({ kind: FieldKind.currency, currency: "USD" })
    expect(note?.kind).toBe(FieldKind.currency)
    expect(childrenOf([{ key: "price", as: FieldKind.number }]).price?.currency).toBeUndefined()
  })

  test("the catalog words it under the field's key, undeclared too", () => {
    const messages = {
      fields: { lines: { status: "State" } },
      descriptions: { lines: { status: "Where it is." } },
      values: { lines: { status: { open: "Waiting" } } },
    }
    const { status } = childrenOf([], "lines", messages)
    expect(status).toMatchObject({ label: "State", description: "Where it is." })
    expect(labelsOf(status)).toEqual(["Waiting", "In stock", "Sold out", "Lost"])
    const declared = childrenOf([{ key: "status", valueLabels: { open: "Mine" } }], "lines", messages)
    expect(labelsOf(declared.status)?.[0]).toBe("Mine")
  })

  test("an object field's too, and the rest of the schema's fields stay, in its order", () => {
    const children = childrenOf([{ key: "kind", valueLabels: { home: "House" } }], "shipping")
    expect(Object.keys(children)).toEqual(["city", "kind"])
    expect(labelsOf(children.kind)).toEqual(["House", "Work"])
    expect(Object.keys(childrenOf([{ key: "price" }, { key: "sku" }]))).toEqual([
      "id",
      "sku",
      "status",
      "price",
      "note",
    ])
  })

  test("an inline hasMany keeps its resource's field, under what's declared here", () => {
    const customer = z.object({ id: z.number(), name: z.string() })
    const ticket = z.object({
      id: z.number(),
      customerId: z.number(),
      ownerId: z.number(),
      status: z.enum(["open", "done"]),
      title: z.string(),
    })
    defineResource<z.infer<typeof ticket>>()({
      key: "child-tickets",
      schema: ticket,
      service: memoryService(ticket, { rows: [] }),
      relations: { owner: belongsTo(() => customers, { key: "ownerId" }) },
      fields: [
        { key: "customerId" },
        { key: "ownerId" },
        { key: "status", valueLabels: { open: "Waiting", done: "Closed" } },
        { key: "title", label: "Subject", placeholder: "Short" },
      ],
    })
    const customers = defineResource<z.infer<typeof customer>>()({
      key: "child-customers",
      schema: customer,
      service: memoryService(customer, { rows: [] }),
      relations: { tickets: hasMany("child-tickets", { foreignKey: "customerId", mode: RowsMode.inline }) },
      fields: [
        {
          key: "tickets",
          fields: [
            { key: "title", label: "About" },
            { key: "status", valueLabels: { open: "Pending" }, hidden: true },
            { key: "ownerId", readOnly: true },
          ],
        },
      ],
    })
    const [owner, status, title] = customers.fields(FormStage.create)[0]?.fields ?? []
    expect(owner).toMatchObject({ key: "ownerId", kind: FieldKind.resource })
    expect(owner?.relation?.name).toBe("owner")
    expect(owner?.readOnly(undefined)).toBe(true)
    expect(status?.hidden({})).toBe(true)
    expect(labelsOf(status)).toEqual(["Pending", "Closed"])
    expect(title).toMatchObject({ label: "About", placeholder: "Short" })
  })
})

describe("numberStep", () => {
  const measure = z.object({
    id: z.number(),
    plain: z.number(),
    half: z.number().multipleOf(0.5),
    cents: z.number().min(0.01).multipleOf(0.01),
    pack: z.number().int().multipleOf(6),
    packFromOne: z.number().int().min(1).multipleOf(6),
  })
  const measures = defineResource<z.infer<typeof measure>>()({
    key: "measures",
    service: memoryService(measure, { rows: [] }),
    schema: measure,
  })
  const field = (key: string) => measures.fields(FormStage.create).find((entry) => entry.key === key)!

  test("is the schema's multipleOf where it lands on valid numbers, and nothing for the default of 1", () => {
    expect(field("cents").multipleOf).toBe(0.01)
    expect(numberStep(field("plain"))).toBeUndefined()
    expect(numberStep(field("half"))).toBe(0.5)
    expect(numberStep(field("cents"))).toBe(0.01)
    expect(numberStep(field("pack"))).toBe(6)
    expect(numberStep(field("packFromOne"))).toBeUndefined()
  })

  test("an amount with cents still moves by whole units", () => {
    expect(numberStep({ ...field("cents"), kind: FieldKind.currency })).toBeUndefined()
    expect(numberStep({ ...field("pack"), kind: FieldKind.currency })).toBe(6)
  })

  test("an integer's own range is no limit", () => {
    expect(field("pack").min).toBeUndefined()
    expect(field("pack").max).toBeUndefined()
    expect(field("packFromOne").min).toBe(1)
  })
})
