import { expect, expectTypeOf, test, vi } from "vitest"
import { z } from "zod"

import { formSchemaOf, issuePath, validate } from "../../src/entry/blocks.ts"
import {
  data,
  defineAction,
  defineResource,
  FormStage,
  groupField,
  hasMany,
  linesField,
  memoryService,
  moneyField,
  MoneyUnits,
  numberField,
  RowsMode,
  textField,
  type CreateInput,
} from "../../src/index.ts"
import { createSchema } from "../../src/openapi/json-schema.ts"
import { defineImport } from "../../src/import/import.ts"

const order = z.object({
  id: z.number(),
  status: z.string(),
  reason: z.nullable(z.string()),
  lines: z.array(z.object({ id: z.number(), discount: z.number(), why: z.nullable(z.string()) })),
  address: z.object({ country: z.string(), state: z.nullable(z.string()) }),
})
type Order = z.infer<typeof order>

const stored: Order = {
  id: 1,
  status: "cancelled",
  reason: "late",
  lines: [{ id: 1, discount: 5, why: "damaged" }],
  address: { country: "US", state: "TX" },
}

const orders = (key: string, replaces = false) => {
  const service = memoryService(order, { rows: [structuredClone(stored)] })
  return defineResource(key, {
    one: "Order",
    other: "Orders",
    service: { ...service, capabilities: { ...service.capabilities, replaces } },
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      status: textField({ required: true }),
      reason: textField({ required: true, nullable: true }),
      lines: linesField(
        { id: data(z.number()), discount: numberField(), why: textField({ required: true, nullable: true }) },
        { hidden: { why: (line, { record }) => line.discount === 0 || record.status === "draft" } },
      ),
      address: groupField(
        { country: textField({ required: true }), state: textField({ required: true, nullable: true }) },
        { hidden: { state: (address) => address.country !== "US" } },
      ),
    },
    hidden: { reason: (values) => values.status !== cancelled },
  })
}

const checkedBy = async (schema: ReturnType<typeof formSchemaOf>, values: unknown) => {
  if (schema === undefined) throw new Error("The form has no schema.")
  const result = await validate(schema, values)
  return result.issues === undefined
    ? { sent: result.value }
    : { issues: result.issues.map((each) => [issuePath(each), each.message]) }
}

const cancelled = "cancelled"
const other = "other"
const required = "This field is required."
const keys = ["status", "reason", "lines", "address"]

test("a create asks for a field while it shows, and never sends one that's hidden", async () => {
  const create = formSchemaOf(orders("asked-create"), FormStage.create, keys)
  const address = { country: "ES" }
  expect(await checkedBy(create, { status: "open", reason: "typed before", address })).toEqual({
    sent: { status: "open", address },
  })
  expect(await checkedBy(create, { status: "cancelled", reason: "", address })).toEqual({
    issues: [["reason", required]],
  })
})

test("a line's and a group's fields follow their own rules, over the form's values", async () => {
  const create = formSchemaOf(orders("asked-children"), FormStage.create, keys)
  const lines = [{ discount: 0, why: "left over" }, { discount: 3 }]
  expect(await checkedBy(create, { status: "open", lines, address: { country: "US" } })).toEqual({
    issues: [
      ["lines.1.why", required],
      ["address.state", required],
    ],
  })
  expect(await checkedBy(create, { status: "draft", lines, address: { country: "ES", state: "TX" } })).toEqual({
    sent: { status: "draft", lines: [{ discount: 0 }, { discount: 3 }], address: { country: "ES" } },
  })
})

test("an edit keeps what's hidden as the record has it", async () => {
  const lines = [{ id: 1, discount: 0, why: "" }]
  const values = { status: "open", reason: "typed before", lines, address: { country: "ES", state: "" } }
  const kept = {
    status: "open",
    lines: [{ id: 1, discount: 0, why: "damaged" }],
    address: { country: "ES", state: "TX" },
  }
  const patch = formSchemaOf(orders("asked-patch"), FormStage.edit, keys, { record: stored })
  expect(await checkedBy(patch, values)).toEqual({ sent: kept })
  const whole = formSchemaOf(orders("asked-put", true), FormStage.edit, keys, { record: stored })
  expect(await checkedBy(whole, values)).toEqual({ sent: { ...kept, reason: "late" } })
})

test("an edit of one field says which other it makes needed", async () => {
  const resource = orders("asked-one")
  const record = { ...stored, status: "open", reason: null }
  const status = formSchemaOf(resource, FormStage.edit, ["status"], { record })
  expect(await checkedBy(status, { ...record, status: "cancelled" })).toEqual({ issues: [["", `Reason: ${required}`]] })
  expect(await checkedBy(status, { ...record, status: "draft" })).toHaveProperty("sent")
})

test("a contract can't promise a field a rule can hide", () => {
  const resource = orders("asked-json")
  expect(createSchema(resource)).toMatchObject({
    required: ["status"],
    properties: { address: { required: ["country"] }, lines: { items: {} } },
  })
  expect(JSON.stringify(createSchema(resource))).not.toContain('"required":["why"]')
  expectTypeOf<CreateInput<typeof resource>["reason"]>().toEqualTypeOf<string | null | undefined>()
  expectTypeOf<CreateInput<typeof resource>["status"]>().toEqualTypeOf<string>()
})

test("an action asks and sends the same way, for its row and session", () => {
  const run = vi.fn((_row: Order, _input: { kind: string; reason?: string }) => Promise.resolve("done"))
  const close = defineAction<Order>()({
    id: "close",
    input: { kind: textField({ required: true }), reason: textField({ required: true }) },
    hidden: {
      reason: (values, { row, session }) => values.kind !== other || row.id === 2 || session?.has("close.any") === true,
    },
    run,
  })
  const go = (row: Order, input: { kind: string; reason?: string }) => close.sentInput(input, { kind: "row", row })
  expect(go(stored, { kind: "late", reason: "typed before" })).toEqual({ kind: "late" })
  expect(go(stored, { kind: "other", reason: "x" })).toEqual({ kind: "other", reason: "x" })
  const problems = (row: Order) => close.problemsOf({ kind: "other" }, { kind: "row", row })
  expect(problems(stored)).toEqual({ reason: required })
  expect(problems({ ...stored, id: 2 })).toEqual({})
})

test("a rule over a field that's only in the form is the form's to judge", () => {
  const send = defineAction({
    id: "send",
    input: { other: textField({ transient: true }), reason: textField({ required: true }) },
    hidden: { reason: (values) => values.other === undefined },
    run: () => Promise.resolve(),
  })
  expect(send.sentInput({ reason: "x" }, { kind: "none" })).toEqual({ reason: "x" })
  expect(send.problemsOf({}, { kind: "none" })).toEqual({})
})

test("an import leaves out what's hidden and asks for what shows", async () => {
  const resource = orders("asked-import")
  const both = await defineImport(resource).check([
    { status: "open", reason: "typed", address: { country: "ES" } },
    { status: "cancelled", address: { country: "ES" } },
  ])
  expect(both.valid.map((row) => row.values)).toEqual([{ status: "open", address: { country: "ES" } }])
  expect(both.invalid[0]?.issues).toEqual([{ field: "reason", message: required }])
})

test("an import counts the values it left out, by field and row, of the rows it saved", async () => {
  const resource = orders("asked-left-out")
  const importer = defineImport(resource, {
    chunk: 2,
    run: (rows) => Promise.resolve({ ok: rows.length, failed: [] }),
  })
  const line = { id: 1, discount: 0, why: "typed" }
  const { valid, invalid } = await importer.check([
    { status: "open", reason: "typed", address: { country: "ES" } },
    { status: "open", reason: "again", lines: [line, { ...line, id: 2 }], address: { country: "ES", state: "TX" } },
    { status: "open", reason: "", address: { country: "ES" } },
    { status: "cancelled", reason: "kept", address: { country: "ES" } },
    { status: "", reason: "typed", address: { country: "ES" } },
  ])
  expect(valid.map((row) => row.leftOut)).toEqual([
    ["reason"],
    ["reason", "lines.0.why", "lines.1.why", "address.state"],
    undefined,
    undefined,
  ])
  expect(invalid).toHaveLength(1)
  const { leftOut, created } = await importer.run(valid)
  expect(created).toBe(4)
  expect(leftOut).toEqual([
    { field: "reason", count: 2, lines: [2, 3] },
    { field: "lines.why", count: 2, lines: [3] },
    { field: "address.state", count: 1, lines: [3] },
  ])

  const failing = defineImport(resource, {
    chunk: 1,
    run: (rows) =>
      rows[0]?.address?.state === undefined && rows[0]?.lines === undefined
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({ ok: 1, failed: [] }),
  })
  const some = await failing.run(valid.slice(0, 2))
  expect(some.leftOut.map((entry) => entry.lines)).toEqual([[3], [3], [3]])
  const stop = new AbortController()
  stop.abort()
  expect((await importer.run(valid, { signal: stop.signal })).leftOut).toEqual([])
})

test("a hasMany's currency that's no field of its row nor of the record fails with its path", () => {
  const item = defineResource("asked-items", {
    one: "Item",
    other: "Items",
    service: memoryService(z.object({ id: z.number(), order_id: z.number(), unit: z.string(), price: z.number() }), {
      rows: [],
    }),
    title: (row) => String(row.id),
    fields: { id: data(z.number()), order_id: data(z.number()), unit: textField(), price: numberField() },
  })
  const withPrice = (currencyField: string) =>
    defineResource(`asked-parent-${currencyField}`, {
      one: "Order",
      other: "Orders",
      service: memoryService(z.object({ id: z.number(), currency: z.string() }), { rows: [] }),
      title: (row) => String(row.id),
      fields: { id: data(z.number()), currency: textField() },
      related: {
        items: hasMany(() => item, {
          foreignKey: "order_id",
          mode: RowsMode.inline,
          fields: { price: moneyField({ currencyField, units: MoneyUnits.minor }) },
        }),
      },
    }).formFields(FormStage.create)
  expect(() => withPrice("currency")).not.toThrow()
  expect(() => withPrice("unit")).not.toThrow()
  expect(() => withPrice("curency")).toThrow('"items.price" has `currencyField: "curency"`')
})
