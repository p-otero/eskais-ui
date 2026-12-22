import { describe, expect, test } from "vitest"
import { z } from "zod/mini"

import { formSchemaOf, issuePath } from "../../src/entry/blocks.ts"
import { data, defineAction, defineResource, FormStage, memoryService } from "../../src/index.ts"
import { bodySchema } from "../../src/field/field-schema.ts"
import { Stage } from "../../src/field/field-constants.ts"
import { validate } from "../../src/resource/schema.ts"
import { fieldsJson } from "../../src/field/field-json.ts"
import { flag, lines, tags, text } from "./shown-fields.ts"

const line = { product: text({ required: true }) }
const fields = {
  id: data(z.number()),
  notes: lines(line, { required: true }),
  items: lines(line, { required: true, min: 1, max: 2 }),
  labels: tags({ min: 1 }),
}
const orders = defineResource("limit-orders", {
  one: "Order",
  other: "Orders",
  service: memoryService({ rows: [] }),
  title: (row) => String(row.id),
  fields,
})
const item = { product: "Box" }
const messages = async (body: unknown, stage: Stage = Stage.create) =>
  ((await validate(bodySchema(fields, stage), body)).issues ?? []).map((issue) => [
    issue.path?.join("."),
    issue.message,
  ])

describe("how many a list holds", () => {
  test("`required` asks for the list, which may be empty", async () => {
    expect(await messages({ notes: [], items: [item], labels: ["new"] })).toEqual([])
    expect(await messages({ items: [item], labels: ["new"] })).toEqual([["notes", "This field is required."]])
  })

  test("`min` and `max` ask for how many, in a create and an edit", async () => {
    expect(await messages({ notes: [], items: [], labels: [] })).toEqual([
      ["items", "Choose at least 1."],
      ["labels", "Choose at least 1."],
    ])
    expect(await messages({ items: [item, item, item] }, Stage.update)).toEqual([["items", "Choose at most 2."]])
  })

  test("a form marks the one that can't be empty", () => {
    const required = orders.formFields(FormStage.create).map((field) => [field.key, field.required])
    expect(Object.fromEntries(required)).toEqual({ notes: false, items: true, labels: true })
  })

  test("the contract says them", () => {
    expect(fieldsJson(fields, Stage.create)).toMatchObject({
      required: ["notes", "items"],
      properties: { items: { type: "array", minItems: 1, maxItems: 2 } },
    })
  })
})

const isClosed = (values: { readonly closed?: boolean }) => values.closed === true

describe("a required list its rule may hide", () => {
  const fieldsWithRule = { id: data(z.number()), closed: flag(), notes: fields.notes, items: fields.items }
  const ruled = defineResource("limit-ruled-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService({ rows: [] }),
    title: (row) => String(row.id),
    fields: fieldsWithRule,
    hidden: { notes: isClosed, items: isClosed },
  })
  const create = formSchemaOf(ruled, FormStage.create, ["closed", "notes", "items"])
  const answer = async (values: Record<string, unknown>) => {
    if (create === undefined) throw new Error("The form has no schema.")
    const result = await validate(create, values)
    return result.issues === undefined ? result.value : result.issues.map((issue) => [issuePath(issue), issue.message])
  }

  test("isn't asked for nor sent while it's hidden, not even by its `min`", async () => {
    expect(await answer({ closed: true })).toEqual({ closed: true })
    expect(await answer({ closed: true, notes: [], items: [] })).toEqual({ closed: true })
  })

  test("while it shows it has to be there, and only `min` asks what's in it", async () => {
    expect(await answer({ closed: false, notes: [], items: [item] })).toEqual({
      closed: false,
      notes: [],
      items: [item],
    })
    expect(await answer({ closed: false, notes: [], items: [] })).toEqual([["items", "Choose at least 1."]])
    expect(await answer({ closed: false })).toEqual([
      ["notes", "This field is required."],
      ["items", "This field is required."],
    ])
  })

  test("an action's input says the same", async () => {
    const { closed, notes, items } = fieldsWithRule
    const pack = defineAction(ruled, {
      id: "pack",
      input: { closed, notes, items },
      hidden: { notes: isClosed, items: isClosed },
      run: () => Promise.resolve(),
    })
    const row = { id: 1, closed: false, notes: [], items: [] }
    const problems = (input: Parameters<typeof pack.problemsOf>[0]) => pack.problemsOf(input, { kind: "row", row })
    expect(problems({ closed: true })).toEqual({})
    expect(problems({ closed: false, notes: [], items: [item] })).toEqual({})
    expect(problems({ closed: false, notes: [], items: [] })).toEqual({})
    await expect(pack.parseInput({ closed: false, notes: [], items: [] })).rejects.toThrow("Choose at least 1.")
    await expect(pack.parseInput({ closed: false, notes: [], items: [item] })).resolves.toBeDefined()
    expect(Object.keys(problems({ closed: false }))).toEqual(["notes", "items"])
  })
})
