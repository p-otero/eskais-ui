import { describe, expect, test } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  choiceField,
  ColumnKind,
  data,
  defineLocale,
  defineResource,
  defineValues,
  FieldKind,
  FilterKind,
  FormStage,
  memoryService,
  msg,
  textField,
} from "../../src/index.ts"
import { isValues } from "../../src/values/values.ts"
import { validate } from "../../src/entry/blocks.ts"

const TicketStatus = { open: "open", pending: "pending", solved: "solved", closed: "closed" } as const

const locale = defineLocale("es", {
  base: es,
  messages: {
    tickets: { status: { open: "Abierto", pending: "Pendiente", solved: "Resuelto" }, all: "Todos los estados" },
    resources: {
      tickets: { values: { status: { open: "Nuevo", closed: "Cerrado (recurso)", solved: "Resuelto (recurso)" } } },
    },
  },
})

const ticketStatus = defineValues({
  open: { label: msg("tickets.status.open"), tone: "info" },
  pending: { label: "Pending", tone: "warning" },
  solved: { label: "Solved", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
})

describe("defineValues", () => {
  test("labels are the entry's words, or its message in the language", () => {
    const local = ticketStatus.in(locale)
    expect(local.label(TicketStatus.open)).toBe("Abierto")
    expect(local.label(TicketStatus.closed)).toBe("Closed")
    expect(local.ownLabel("lost")).toBeUndefined()
    expect(ticketStatus.values.open).toBe("open")
    expect(ticketStatus["~words"]).toMatchObject({ pending: "Pending", solved: "Solved" })
    expect(ticketStatus.in(locale)).toBe(local)
    expect(local.in(undefined)).toBe(ticketStatus)
    // @ts-expect-error a value it doesn't have
    expect(ticketStatus.label("lost")).toBe("lost")
  })

  test("tones, order, options for selects and filters", () => {
    expect(ticketStatus.tone(TicketStatus.pending)).toBe("warning")
    expect(ticketStatus.tone("lost")).toBeUndefined()
    expect(ticketStatus.list).toEqual(["open", "pending", "solved", "closed"])
    expect(defineValues({ closed: "Closed", open: "Open" }).list).toEqual(["closed", "open"])
    expect(ticketStatus.in(locale).options({ all: msg("tickets.all"), except: [TicketStatus.closed] })).toEqual([
      { value: "", label: "Todos los estados" },
      { value: "open", label: "Abierto" },
      { value: "pending", label: "Pending" },
      { value: "solved", label: "Solved" },
    ])
    expect(ticketStatus.options({ only: [TicketStatus.solved] })).toEqual([{ value: "solved", label: "Solved" }])
  })

  test("narrows URL and form values, and validates as a Standard Schema", async () => {
    expect(ticketStatus.parse("open")).toBe("open")
    expect(ticketStatus.parse("OPEN")).toBeUndefined()
    expect(ticketStatus.is(3)).toBe(false)
    expect(await validate(ticketStatus.schema, "solved")).toEqual({ value: "solved" })
    expect(await validate(ticketStatus.in(locale).schema, "lost")).toEqual({
      issues: [{ message: "Este valor no es válido." }],
    })
    expect(isValues(ticketStatus)).toBe(true)
    expect(isValues({ list: [] })).toBe(false)
  })

  test("a field's values serve its column, its control and its filter, worded by the catalog for that field unless a message words itself", () => {
    const ticket = z.object({ id: z.number(), subject: z.string(), status: z.string() })
    const tickets = defineResource("tickets", {
      one: "Ticket",
      other: "Tickets",
      service: memoryService<z.infer<typeof ticket>, number>(ticket, { rows: [] }),
      title: (row) => row.subject,
      fields: {
        id: data(z.number()),
        subject: textField(),
        status: choiceField(ticketStatus, { required: true, filter: true }),
      },
    })
    const local = tickets.in(locale)
    const column = local.columns()[1]!
    expect(column.kind).toBe(ColumnKind.status)
    expect(column.tones).toEqual(ticketStatus.tones)
    expect(column.options).toEqual([
      { value: "open", label: "Abierto" },
      { value: "pending", label: "Pending" },
      { value: "solved", label: "Resuelto (recurso)" },
      { value: "closed", label: "Cerrado (recurso)" },
    ])
    const field = local.formFields(FormStage.edit)[1]!
    expect(field.kind).toBe(FieldKind.select)
    expect(field.options).toEqual([
      { value: "open", label: "Abierto" },
      { value: "pending", label: "Pending" },
      { value: "solved", label: "Resuelto (recurso)" },
      { value: "closed", label: "Cerrado (recurso)" },
    ])
    const filter = local.filters()[0]!
    expect(filter.kind).toBe(FilterKind.select)
    expect(filter.options?.map((option) => option.value)).toEqual(ticketStatus.list)
  })

  test("a choice without tones is a badge, and one with a tone is a status", () => {
    const Kind = { room: "room", desk: "desk" } as const
    const space = z.object({ id: z.number(), kind: z.enum(Kind), status: z.enum(TicketStatus) })
    const spaces = defineResource("spaces", {
      one: "Space",
      other: "Spaces",
      service: memoryService<z.infer<typeof space>, number>(space, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        kind: choiceField(defineValues({ room: "Room", desk: "Desk" }), { required: true }),
        status: choiceField(
          defineValues({
            open: { label: "Open now", tone: "info" },
            pending: "Pending",
            solved: "Solved",
            closed: "Closed",
          }),
          { required: true, column: { empty: "None" } },
        ),
      },
    })
    const [kind, status] = spaces.columns()
    expect(kind!.kind).toBe(ColumnKind.badge)
    expect(status).toMatchObject({ kind: ColumnKind.status, tones: { open: "info" }, empty: "None" })
    expect(status!.options?.[0]).toEqual({ value: "open", label: "Open now" })
  })
})
