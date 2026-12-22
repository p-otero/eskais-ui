import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod/mini"

import {
  bodySchema,
  type CreateInput,
  data,
  defineResource,
  FormStage,
  type ListFilter,
  memoryService,
  recordSchema,
  type Row,
  Stage,
  type UpdateInput,
} from "../../src/index.ts"
import { dataPathsOf } from "../../src/field/field-said.ts"
import { createSchema } from "../../src/openapi/json-schema.ts"
import { issuePath, validate } from "../../src/resource/schema.ts"
import { lines, number, text } from "./shown-fields.ts"

const service = memoryService<{ id: number }, number>(z.object({ id: z.number() }), { rows: [] })
const byCode = memoryService<{ id: string }, string>(z.object({ id: z.string() }), { rows: [] })

const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service,
  title: (row) => row.subject,
  fields: { id: number(), subject: text({ required: true }) },
})

const notes = defineResource("notes", {
  one: "Note",
  other: "Notes",
  service: byCode,
  title: (row) => row.body,
  fields: { id: text({ label: "Reference" }), body: text() },
})

const keysOf = (entries: readonly { key: string }[]) => entries.map(({ key }) => key)

const issuesOf = async (schema: Parameters<typeof validate>[0] | undefined, value: unknown) =>
  schema === undefined
    ? []
    : ((await validate(schema, value)).issues ?? []).map((each) => [issuePath(each), each.message])

test("an id from a field function types the row and the URL, and no body writes it", () => {
  expectTypeOf<Row<typeof tickets>["id"]>().toEqualTypeOf<number>()
  expectTypeOf<Row<typeof notes>["id"]>().toEqualTypeOf<string>()
  expectTypeOf<CreateInput<typeof tickets>>().not.toHaveProperty("id")
  expectTypeOf<CreateInput<typeof tickets>>().toHaveProperty("subject")
  expectTypeOf<UpdateInput<typeof tickets>>().not.toHaveProperty("id")
  expect(tickets.parseId("7")).toBe(7)
  expect(notes.parseId("7")).toBe("7")
  expect(createSchema(tickets)).not.toHaveProperty("properties.id")
})

test("an id is in no column, form or record page until it says a column or a label", () => {
  expect(keysOf(tickets.columns())).toEqual(["subject"])
  expect(keysOf(tickets.recordColumns())).toEqual(["subject"])
  expect(keysOf(tickets.formFields(FormStage.create))).toEqual(["subject"])
  expect(keysOf(notes.columns())).toEqual(["id", "body"])
  expect(notes.columns()[0]?.label).toBe("Reference")
  expect(keysOf(notes.formFields(FormStage.edit))).toEqual(["body"])
})

test("an id of the wrong type from the backend fails, as data(z.number()) did", async () => {
  const schema = recordSchema(tickets.fields)
  expect(await issuesOf(schema, { id: 1, subject: "Printer" })).toEqual([])
  expect(await issuesOf(schema, { id: "1", subject: "Printer" })).toEqual([["id", "Enter a valid value."]])
  expect(await issuesOf(schema, { subject: "Printer" })).toEqual([["id", "This field is required."]])
})

test("a list filters and sorts by its id only when the id says so", () => {
  expectTypeOf<ListFilter<typeof tickets>>().not.toHaveProperty("id")
  expect(keysOf(tickets.filters())).toEqual([])
  expect(tickets.columns().some((column) => column.sortField === "id")).toBe(false)
  const filtered = defineResource("filtered", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => String(row.id),
    fields: { id: number({ filter: true }) },
  })
  expectTypeOf<ListFilter<typeof filtered>>().toHaveProperty("id")
  expect(keysOf(filtered.filters())).toEqual(["id"])
  expect(keysOf(filtered.formFields(FormStage.create))).toEqual([])
})

test("an id a person types says readOnly: false, and a create sends it", async () => {
  const countries = defineResource("countries", {
    one: "Country",
    other: "Countries",
    service: byCode,
    title: (row) => row.name,
    fields: { id: text({ readOnly: false, label: "Code", required: true }), name: text({ required: true }) },
  })
  expectTypeOf<CreateInput<typeof countries>>().toHaveProperty("id").toEqualTypeOf<string>()
  expect(keysOf(countries.formFields(FormStage.create))).toEqual(["id", "name"])
  expect(createSchema(countries)).toMatchObject({ properties: { id: { type: "string" } }, required: ["id", "name"] })
  expect(await issuesOf(bodySchema(countries.fields, Stage.create), { name: "Spain" })).toEqual([
    ["id", "This field is required."],
  ])
})

test("the id of a line is its own field, which an edit sends back", async () => {
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => String(row.id),
    fields: { id: number(), lines: lines({ id: number(), sku: text() }) },
  })
  expectTypeOf<NonNullable<UpdateInput<typeof orders>["lines"]>[number]>().toHaveProperty("id")
  const sent = { lines: [{ id: 4, sku: "A-1" }] }
  expect(await validate(bodySchema(orders.fields, Stage.update), sent)).toEqual({ value: sent })
})

test("data still names an id", () => {
  const kept = defineResource("kept", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.subject,
    fields: { id: data(z.number()), subject: text() },
  })
  expect(kept.parseId("7")).toBe(7)
  expect(keysOf(kept.columns())).toEqual(["subject"])
})

test("an id a filter or a sort reads stays off the record's page until it says a column or a label", () => {
  const sorted = defineResource("sorted", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.subject,
    fields: { id: number({ filter: true, sortable: true }), subject: text() },
  })
  expect(keysOf(sorted.recordColumns())).toEqual(["subject"])
  expect(keysOf(sorted.columns())).toEqual(["subject"])
  expect(keysOf(sorted.filters())).toEqual(["id"])
  expect(sorted.columns(["id"])[0]?.sortField).toBe("id")
  const labelled = defineResource("labelled", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.subject,
    fields: { id: number({ label: "Number", sortable: true }), subject: text() },
  })
  expect(keysOf(labelled.recordColumns())).toEqual(["id", "subject"])
})

const byName = memoryService<{ code: string; name: string }, string>(z.object({ code: z.string(), name: z.string() }), {
  rows: [],
})

describe("the field `id` names follows the same rules", () => {
  const regions = defineResource("regions", {
    one: "Region",
    other: "Regions",
    service: byName,
    id: "code",
    title: (row) => row.name,
    fields: { code: text(), name: text({ required: true }) },
  })

  test("it types the row and the URL, and no body writes it", () => {
    expectTypeOf<Row<typeof regions>["code"]>().toEqualTypeOf<string>()
    expectTypeOf<CreateInput<typeof regions>>().not.toHaveProperty("code")
    expectTypeOf<UpdateInput<typeof regions>>().not.toHaveProperty("code")
    expect(regions.parseId("EU")).toBe("EU")
    expect(regions.idOf({ code: "EU", name: "Europe" })).toBe("EU")
    expect(createSchema(regions)).not.toHaveProperty("properties.code")
  })

  test("the audit log keeps it, as it keeps `id`", () => {
    expect(dataPathsOf(regions.fields, regions.idField)).toEqual([])
  })

  test("it's in no column, form or record page until it says a column or a label", () => {
    expect(keysOf(regions.columns())).toEqual(["name"])
    expect(keysOf(regions.recordColumns())).toEqual(["name"])
    expect(keysOf(regions.formFields(FormStage.create))).toEqual(["name"])
  })

  test("a value of the wrong type from the backend fails", async () => {
    const schema = recordSchema(regions.fields)
    expect(await issuesOf(schema, { code: 1, name: "Europe" })).toEqual([["code", "Enter a valid value."]])
  })

  test("a filter keeps it a field, off the record's page", () => {
    const filtered = defineResource("regions-filtered", {
      one: "Region",
      other: "Regions",
      service: byName,
      id: "code",
      title: (row) => row.name,
      fields: { code: text({ filter: true }), name: text() },
    })
    expectTypeOf<ListFilter<typeof filtered>>().toHaveProperty("code")
    expect(keysOf(filtered.filters())).toEqual(["code"])
    expect(keysOf(filtered.recordColumns())).toEqual(["name"])
    expect(keysOf(filtered.formFields(FormStage.create))).toEqual(["name"])
  })

  test("one a person types says readOnly: false, and a create sends it", () => {
    const typed = defineResource("regions-typed", {
      one: "Region",
      other: "Regions",
      service: byName,
      id: "code",
      title: (row) => row.name,
      fields: { code: text({ readOnly: false, label: "Code", required: true }), name: text({ required: true }) },
    })
    expectTypeOf<CreateInput<typeof typed>>().toHaveProperty("code").toEqualTypeOf<string>()
    expect(keysOf(typed.formFields(FormStage.create))).toEqual(["code", "name"])
  })

  test("the field `id` of a record named by another is an ordinary field", () => {
    const other = defineResource("regions-other", {
      one: "Region",
      other: "Regions",
      service: memoryService<{ id: number; code: string }, string>(z.object({ id: z.number(), code: z.string() }), {
        rows: [],
      }),
      id: "code",
      title: (row) => row.code,
      fields: { id: number({ readOnly: true }), code: text() },
    })
    expect(keysOf(other.recordColumns())).toContain("id")
  })
})
