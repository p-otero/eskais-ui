import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { type } from "arktype"
import { Schema } from "effect"
import * as v from "valibot"
import { describe, expect, test } from "vitest"

import {
  choiceField,
  ColumnKind,
  data,
  defineResource,
  defineValues,
  FilterKind,
  flagField,
  FormStage,
  memoryService,
  textField,
  type StandardSchema,
} from "../../src/index.ts"
import { isStandardSchema } from "../../src/entry/blocks.ts"
import { jsonSchemaOf } from "../../src/resource/schema.ts"
import { openApiDocument } from "../../src/openapi/index.ts"
import { z } from "zod"

const TicketStatus = { open: "open", closed: "closed" } as const
type TicketStatus = (typeof TicketStatus)[keyof typeof TicketStatus]

type Ticket = { id: number; title: string; status: TicketStatus; urgent: boolean; notes?: string | undefined }

const libraries: readonly (readonly [string, StandardSchema<unknown, Ticket>])[] = [
  [
    "Valibot",
    toStandardJsonSchema(
      v.object({
        id: v.number(),
        title: v.pipe(v.string(), v.minLength(1), v.title("Subject")),
        status: v.picklist([TicketStatus.open, TicketStatus.closed]),
        urgent: v.boolean(),
        notes: v.optional(v.string()),
      }),
    ),
  ],
  [
    "ArkType",
    type({
      id: "number",
      title: type("string > 0").configure({ title: "Subject" }),
      status: "'open' | 'closed'",
      urgent: "boolean",
      "notes?": "string",
    }),
  ],
  [
    "Effect Schema",
    Schema.toStandardJSONSchemaV1(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          id: Schema.Number,
          title: Schema.String.annotate({ title: "Subject" }),
          status: Schema.Literals([TicketStatus.open, TicketStatus.closed]),
          urgent: Schema.Boolean,
          notes: Schema.optional(Schema.String),
        }),
      ),
    ),
  ],
]

describe.each(libraries)("a %s schema through Standard JSON Schema", (_name, schema) => {
  const tickets = defineResource<Ticket>()("tickets", {
    one: "Ticket",
    other: "Tickets",
    schema,
    service: memoryService(schema, { rows: [] }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField({ label: "Subject", required: true }),
      status: choiceField(defineValues({ open: "Open", closed: "Closed" }), { required: true, filter: true }),
      urgent: flagField({ filter: true }),
      notes: textField(),
    },
  })

  test("is a Standard Schema with a JSON Schema", () => {
    expect(isStandardSchema(schema)).toBe(true)
    expect(jsonSchemaOf(schema)).toMatchObject({ type: "object", properties: { title: { type: "string" } } })
  })

  test("gives the resource its columns, fields and filters", () => {
    expect(
      tickets
        .properties()
        .map((property) => property.key)
        .toSorted(),
    ).toEqual(["id", "notes", "status", "title", "urgent"])
    expect(tickets.properties().find((property) => property.key === "notes")?.required).toBe(false)
    expect(tickets.columns().map((column) => column.key)).toEqual(expect.arrayContaining(["title", "status", "urgent"]))
    expect(tickets.columns().find((column) => column.key === "urgent")?.kind).toBe(ColumnKind.boolean)
    expect(tickets.fieldLabel("title")).toBe("Subject")
    const fields = tickets.formFields(FormStage.create)
    expect(fields.map((field) => field.key)).toEqual(expect.arrayContaining(["title", "status", "urgent", "notes"]))
    expect(Object.fromEntries(fields.map((field) => [field.key, field.required]))).toMatchObject({
      title: true,
      notes: false,
    })
    const [status, urgent] = tickets.filters()
    expect(status?.kind).toBe(FilterKind.select)
    expect(status?.options?.map((option) => option.value).toSorted()).toEqual([TicketStatus.closed, TicketStatus.open])
    expect(urgent?.kind).toBe(FilterKind.boolean)
  })

  test("describes the resource's rows and bodies in OpenAPI", () => {
    const document = openApiDocument({ resources: [tickets] })
    expect(document.components.schemas.tickets).toMatchObject({
      properties: {
        status: { enum: expect.arrayContaining([TicketStatus.open, TicketStatus.closed]) as unknown },
        urgent: { type: "boolean" },
      },
    })
  })
})
