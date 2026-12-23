import { describe, expect, expectTypeOf, test } from "vitest"
import * as z from "zod/mini"

import {
  choiceField,
  data,
  defineResource,
  defineValues,
  flagField,
  FormStage,
  memoryService,
  textField,
} from "../../src/index.ts"
import { jsonSchemaOf } from "../../src/resource/schema.ts"

const ticket = z.object({
  id: z.number(),
  title: z.string().check(z.minLength(3, "Give the ticket a title of three letters or more.")),
  priority: z.enum(["low", "high"]),
  resolved: z.boolean(),
})

type Ticket = z.infer<typeof ticket>

describe("a Zod Mini schema", () => {
  const tickets = defineResource("tickets", {
    one: "Ticket",
    other: "Tickets",
    service: memoryService(ticket, { rows: [{ id: 1, title: "Printer jam", priority: "high", resolved: false }] }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField({ required: true, schema: ticket.shape.title }),
      priority: choiceField(defineValues({ low: "Low", high: "High" }), { required: true }),
      resolved: flagField({ readOnly: true }),
    },
  })

  test("types the rows", () => {
    expectTypeOf(tickets.options.service.list).returns.resolves.toHaveProperty("items")
    expectTypeOf<Ticket>().toEqualTypeOf<{ id: number; title: string; priority: "low" | "high"; resolved: boolean }>()
  })

  test("carries no JSON Schema, so the list and the form show what the resource declares", () => {
    expect(jsonSchemaOf(ticket)).toBeUndefined()
    expect(tickets.columns().map((column) => column.key)).toEqual(["title", "priority", "resolved"])
    expect(tickets.formFields(FormStage.create).map((field) => field.key)).toEqual(["title", "priority"])
  })

  test("validates what the service writes, with the sentence the schema's author wrote", async () => {
    const context = { signal: new AbortController().signal, session: undefined }
    await expect(
      tickets.options.service.create?.({ title: "No", priority: "low", resolved: false }, context),
    ).rejects.toMatchObject({
      error: { fields: [{ path: "title", message: "Give the ticket a title of three letters or more." }] },
    })
    await expect(
      tickets.options.service.create?.({ title: "Projector flickers", priority: "low", resolved: false }, context),
    ).resolves.toMatchObject({ title: "Projector flickers" })
  })
})
