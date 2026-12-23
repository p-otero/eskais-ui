import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  choiceField,
  createSession,
  data,
  defineLocale,
  defineResource,
  defineValues,
  FieldKind,
  FormStage,
  groupField,
  Hidden,
  hasMany,
  linesField,
  memoryService,
  moneyField,
  MoneyUnits,
  numberField,
  relationField,
  RowsMode,
  Stage,
  textField,
  withUi,
  type ChildRules,
  type Fields,
  type ResolvedField,
} from "../../src/index.ts"
import { numberStep } from "../../src/entry/blocks.ts"
import { isFunction } from "../../src/core/guards.ts"

const allowedTo = (permissions: string[]) => createSession({ user: { id: 1 }, permissions })

type Child = ResolvedField<Record<string, unknown>>

const lineStatus = defineValues({ open: "Open", in_stock: "Ready", sold_out: "Sold out", lost: "Lost" })

function childrenOf<const Fs extends Fields>(
  fields: Fs,
  messages: Record<string, unknown> = {},
  rules: ChildRules<Fs> = {},
): Partial<Record<string, Child>> {
  const children: Fields = { lines: linesField(fields, rules), shipping: groupField(fields, rules) }
  const orders = defineResource("child-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(z.object({ id: z.number() }), { rows: [] }),
    title: () => "Order",
    fields: { id: data(z.number()), ...children },
  })
  const locale = defineLocale("en", { messages: { resources: { "child-orders": messages } } })
  const [lines, shipping] = orders.in(locale).formFields(FormStage.create)
  expect(shipping?.fields?.map((child) => child.key)).toEqual(lines?.fields?.map((child) => child.key))
  return Object.fromEntries((lines?.fields ?? []).map((child) => [child.key, child]))
}

function labelsOf(field: Child | undefined) {
  const options = field?.options
  return isFunction(options) ? undefined : options?.map((option) => option.label)
}

const drawOwn = () => "own"
const loadOptions = () => Promise.resolve([{ value: "a", label: "A" }])

describe("a line's fields take what the app declares, as the record's own do", () => {
  test("its words, options and layout, in their order", () => {
    const children = childrenOf({
      sku: textField({ label: "Code", description: "Printed on the box.", placeholder: "AB-1" }),
      status: choiceField(lineStatus, { form: { colSpan: 2 } }),
      note: choiceField([{ value: "a", label: "First" }]),
    })
    expect(Object.keys(children)).toEqual(["sku", "status", "note"])
    const { sku, status, note } = children
    expect(sku).toMatchObject({ label: "Code", description: "Printed on the box.", placeholder: "AB-1" })
    expect(labelsOf(status)).toEqual(["Open", "Ready", "Sold out", "Lost"])
    expect(status?.colSpan).toBe(2)
    expect(note).toMatchObject({ kind: FieldKind.select, options: [{ value: "a", label: "First" }] })
  })

  test("its rules: out of the form, read-only, its stage and its permission", () => {
    const children = childrenOf({
      id: numberField({ form: false }),
      price: numberField({ readOnly: true }),
      note: textField({ only: Stage.update }),
      status: choiceField(lineStatus, { can: ({ has }) => has("orders.status") || Hidden }),
    })
    expect(Object.keys(children)).toEqual(["status"])
    const { status } = children
    expect(status?.can?.({ has: (name) => name === "orders.status", user: null })).toBe(true)
    expect(status?.can?.({ has: () => false, user: null })).toBe(false)
    expect(status?.readOnly(undefined)).toBe(false)
  })

  test("its rules read its own values and the form it's in: hidden, read-only, and who sees it", () => {
    const { id, price, note, status } = childrenOf(
      {
        id: numberField(),
        sku: textField(),
        price: numberField(),
        note: textField(),
        status: choiceField(lineStatus, { can: ({ has }) => has("orders.status") || Hidden }),
      },
      {},
      {
        hidden: { id: () => true, note: (_line, { record }) => record.internal !== true },
        locked: {
          price: (line) => line.sku !== undefined,
          note: (_line, { session }) => session === undefined,
          status: (_line, { has, user }) => !has("orders.status") && user === null,
        },
      },
    )
    const asked = { row: undefined, values: {}, session: undefined }
    expect(id?.hidden({})).toBe(true)
    expect(price?.hidden({})).toBe(false)
    expect(price?.readOnly(undefined, asked)).toBe(false)
    expect(price?.readOnly(undefined, { ...asked, values: { sku: "A" } })).toBe(true)
    expect(note?.hidden({}, asked)).toBe(true)
    expect(note?.hidden({}, { ...asked, record: { internal: true } })).toBe(false)
    expect(note?.readOnly(undefined, { ...asked, session: allowedTo([]) })).toBe(false)
    expect(note?.readOnly(undefined, asked)).toBe(true)
    expect(status?.readOnly(undefined, asked)).toBe(true)
    expect(status?.readOnly(undefined, { ...asked, session: allowedTo(["orders.status"]) })).toBe(false)
    expect(status?.can?.({ has: (name) => name === "orders.status", user: null })).toBe(true)
    expect(status?.can?.({ has: () => false, user: null })).toBe(false)
  })

  test("a rule names one of the fields beside it, and reads their values", () => {
    const fields = { sku: textField(), price: numberField() }
    const typed = [
      linesField(fields, { hidden: { price: (line) => line.sku === "" } }),
      // @ts-expect-error -- a line has no such field
      linesField(fields, { hidden: { cost: () => true } }),
      // @ts-expect-error -- a group has no such field
      groupField(fields, { locked: { cost: () => true } }),
      // @ts-expect-error -- a line has no such value
      linesField(fields, { locked: { price: (line) => line.cost === 1 } }),
    ]
    expect(typed).toHaveLength(4)
  })

  test("its own control, several values and an options loader", () => {
    const code = withUi(textField, { cell: drawOwn, control: drawOwn })
    const { sku, note } = childrenOf({ sku: code(), note: choiceField(loadOptions, { multiple: true }) })
    expect(sku?.ui?.control).toBe(drawOwn)
    expect(note).toMatchObject({ multiple: true, options: loadOptions })
  })

  test("values declared once give its options, their order and labels", () => {
    const { status } = childrenOf({ status: choiceField(defineValues({ lost: "Gone", open: "Open" })) })
    expect(status).toMatchObject({ kind: FieldKind.radio })
    expect(labelsOf(status)).toEqual(["Gone", "Open"])
  })

  test("an amount takes its own currency, and a number none", () => {
    const { price, weight } = childrenOf({
      price: moneyField({ units: MoneyUnits.major, currency: "USD" }),
      weight: numberField(),
    })
    expect(price).toMatchObject({ kind: FieldKind.currency, currency: "USD" })
    expect(weight).not.toHaveProperty("currency")
  })

  test("the catalog words it under the field's key, over the definition's words", () => {
    const { status } = childrenOf(
      { status: choiceField(lineStatus, { label: "Status", description: "From the definition." }) },
      {
        fields: { lines: { status: "State" } },
        descriptions: { lines: { status: "Where it is." } },
        values: { lines: { status: { open: "Waiting" } } },
      },
    )
    expect(status).toMatchObject({ label: "State", description: "Where it is." })
    expect(labelsOf(status)).toEqual(["Waiting", "Ready", "Sold out", "Lost"])
  })

  test("an inline hasMany is edited with its resource's own fields, without the one that points back", () => {
    const customer = z.object({ id: z.number(), name: z.string() })
    const ticket = z.object({
      id: z.number(),
      customerId: z.number(),
      ownerId: z.number(),
      status: z.enum(["open", "done"]),
      title: z.string(),
    })
    const customers = defineResource("child-customers", {
      one: "Customer",
      other: "Customers",
      service: memoryService(customer, { rows: [] }),
      title: (row) => row.name,
      fields: { id: data(z.number()), name: textField({ readOnly: true }) },
      related: {
        tickets: hasMany("child-tickets", {
          foreignKey: "customerId",
          mode: RowsMode.inline,
          locked: { ownerId: () => true },
        }),
      },
    })
    defineResource("child-tickets", {
      one: "Ticket",
      other: "Tickets",
      service: memoryService(ticket, { rows: [] }),
      title: (row) => row.title,
      fields: {
        id: data(z.number()),
        customerId: numberField({ required: true }),
        ownerId: relationField(() => customers, { show: "name", load: true, can: () => Hidden }),
        status: choiceField(defineValues({ open: "Waiting", done: "Closed" })),
        title: textField({ label: "Subject", placeholder: "Short" }),
      },
    })
    const [owner, status, title, ...rest] = customers.formFields(FormStage.create)[0]?.fields ?? []
    expect(rest).toEqual([])
    expect(owner).toMatchObject({ key: "ownerId", kind: FieldKind.resource })
    expect(owner?.relation?.name).toBe("owner")
    expect(owner?.can?.({ has: () => true, user: null })).toBe(false)
    expect(labelsOf(status)).toEqual(["Waiting", "Closed"])
    expect(title).toMatchObject({ label: "Subject", placeholder: "Short" })
  })

  test("an inline hasMany shows the fields named for it, with their own words and rules", () => {
    const customer = z.object({ id: z.number(), name: z.string() })
    const ticket = z.object({ id: z.number(), customerId: z.number(), ownerId: z.number(), title: z.string() })
    const owners = defineResource("child-owners", {
      one: "Owner",
      other: "Owners",
      service: memoryService(customer, { rows: [] }),
      title: (row) => row.name,
      fields: { id: data(z.number()), name: textField() },
    })
    const tickets = defineResource("child-named-tickets", {
      one: "Ticket",
      other: "Tickets",
      service: memoryService(ticket, { rows: [] }),
      title: (row) => row.title,
      fields: {
        id: data(z.number()),
        customerId: numberField({ required: true }),
        ownerId: relationField(() => owners, { show: "name", load: true }),
        status: choiceField(defineValues({ open: "Waiting", done: "Closed" })),
        title: textField({ label: "Subject", placeholder: "Short" }),
      },
    })
    const customers = defineResource("child-named-customers", {
      one: "Customer",
      other: "Customers",
      service: memoryService(customer, { rows: [] }),
      title: (row) => row.name,
      fields: { id: data(z.number()), name: textField({ readOnly: true }) },
      related: {
        tickets: hasMany(() => tickets, {
          foreignKey: "customerId",
          mode: RowsMode.inline,
          fields: {
            ownerId: tickets.fields.ownerId,
            status: choiceField(defineValues({ open: "Pending", done: "Closed" })),
            title: textField({ label: "About", placeholder: "Short" }),
          },
          hidden: { status: () => true },
          locked: { ownerId: () => true },
        }),
      },
    })
    const [owner, status, title, ...rest] = customers.formFields(FormStage.create)[0]?.fields ?? []
    expect(rest).toEqual([])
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
  const measures = defineResource("measures", {
    one: "Measure",
    other: "Measures",
    service: memoryService(measure, { rows: [] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      plain: numberField({ required: true }),
      half: numberField({ required: true, step: 0.5 }),
      cents: numberField({ required: true, min: 0.01, step: 0.01 }),
      pack: numberField({ required: true, integer: true, step: 6 }),
      packFromOne: numberField({ required: true, integer: true, min: 1, step: 6 }),
    },
  })
  const field = (key: string) => measures.formFields(FormStage.create).find((entry) => entry.key === key)!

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
