import { describe, expect, test } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  ColumnKind,
  defineLocale,
  defineResource,
  defineValues,
  FieldKind,
  FilterKind,
  FormStage,
  isValues,
  memoryService,
  msg,
  validate,
} from "../../src/index.ts"

const TicketStatus = { open: "open", pending: "pending", solved: "solved", closed: "closed" } as const

const locale = defineLocale("es", {
  base: es,
  messages: {
    tickets: { status: { open: "Abierto", pending: "Pendiente", solved: "Resuelto" }, all: "Todos los estados" },
    resources: { tickets: { values: { status: { closed: "Cerrado (recurso)", solved: "Resuelto (recurso)" } } } },
  },
})

const ticketStatus = defineValues(TicketStatus, {
  messages: "tickets.status",
  labels: { pending: msg("tickets.status.pending") },
  tones: { open: "info", pending: "warning", solved: "success", closed: "neutral" },
})

describe("defineValues", () => {
  test("labels from `labels`, then the catalog, then the value", () => {
    const local = ticketStatus.in(locale)
    expect(local.label(TicketStatus.open)).toBe("Abierto")
    expect(local.label(TicketStatus.closed)).toBe("closed")
    expect(local.ownLabel(TicketStatus.closed)).toBeUndefined()
    expect(ticketStatus.label(TicketStatus.open)).toBe("open")
    expect(ticketStatus.in(locale)).toBe(local)
    expect(local.in(undefined)).toBe(ticketStatus)
  })

  test("tones, order, options for selects and filters", () => {
    expect(ticketStatus.tone(TicketStatus.pending)).toBe("warning")
    expect(ticketStatus.tone("lost")).toBeUndefined()
    expect(ticketStatus.list).toEqual(["open", "pending", "solved", "closed"])
    const reordered = defineValues(TicketStatus, { order: [TicketStatus.closed, TicketStatus.open] })
    expect(reordered.list).toEqual(["closed", "open"])
    expect(ticketStatus.in(locale).options({ all: msg("tickets.all"), except: [TicketStatus.closed] })).toEqual([
      { value: "", label: "Todos los estados" },
      { value: "open", label: "Abierto" },
      { value: "pending", label: "Pendiente" },
      { value: "solved", label: "Resuelto" },
    ])
    expect(ticketStatus.options({ only: [TicketStatus.solved] })).toEqual([{ value: "solved", label: "solved" }])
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

  test("a resource's column shares its values with the field and the filter of the same key", () => {
    const ticket = z.object({ id: z.number(), subject: z.string(), status: z.string() })
    const tickets = defineResource<z.infer<typeof ticket>>()({
      key: "tickets",
      schema: ticket,
      service: memoryService<z.infer<typeof ticket>, number>(ticket, { rows: [] }),
      columns: [{ key: "subject" }, { key: "status", values: ticketStatus, valueLabels: { open: "Nuevo" } }],
      fields: [{ key: "subject" }, { key: "status" }],
      filters: [{ key: "status" }],
    })
    const local = tickets.in(locale)
    const column = local.columns()[1]!
    expect(column.kind).toBe(ColumnKind.status)
    expect(column.tones).toEqual(ticketStatus.tones)
    expect(column.options).toEqual([
      { value: "open", label: "Nuevo" },
      { value: "pending", label: "Pendiente" },
      { value: "solved", label: "Resuelto" },
      { value: "closed", label: "Cerrado (recurso)" },
    ])
    const field = local.fields(FormStage.edit)[1]!
    expect(field.kind).toBe(FieldKind.select)
    expect(field.options).toEqual([
      { value: "open", label: "Nuevo" },
      { value: "pending", label: "Pendiente" },
      { value: "solved", label: "Resuelto" },
      { value: "closed", label: "Cerrado (recurso)" },
    ])
    const filter = local.filters()[0]!
    expect(filter.kind).toBe(FilterKind.select)
    expect(filter.options?.map((option) => option.value)).toEqual(ticketStatus.list)
  })

  test("a column without tones is a badge, and columns keep `tones` and `valueLabels` alone", () => {
    const Kind = { room: "room", desk: "desk" } as const
    const space = z.object({ id: z.number(), kind: z.enum(Kind), status: z.enum(TicketStatus) })
    const spaces = defineResource<z.infer<typeof space>>()({
      key: "spaces",
      schema: space,
      service: memoryService<z.infer<typeof space>, number>(space, { rows: [] }),
      columns: [
        { key: "kind", values: defineValues(Kind) },
        { key: "status", tones: { open: "info" }, valueLabels: { open: "Open now" }, empty: "None" },
      ],
    })
    const [kind, status] = spaces.columns()
    expect(kind!.kind).toBe(ColumnKind.badge)
    expect(status).toMatchObject({ kind: ColumnKind.status, tones: { open: "info" }, empty: "None" })
    expect(status!.options?.[0]).toEqual({ value: "open", label: "Open now" })
  })
})
