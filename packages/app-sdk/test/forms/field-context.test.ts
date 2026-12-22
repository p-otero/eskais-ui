import { describe, expect, test } from "vitest"
import { z } from "zod"

import { checkFields } from "../../src/entry/blocks.ts"
import {
  createSession,
  data,
  defineResource,
  flagField,
  FormStage,
  memoryService,
  numberField,
  textField,
  type Session,
} from "../../src/index.ts"

type Invoice = { id: number; paid: boolean; note: string; total: number }
const invoice = z.object({ id: z.number(), paid: z.boolean(), note: z.string(), total: z.number() })
const admin = createSession({ user: { id: "ana", admin: true } })
const isAdmin = (session: Session | undefined) => session === admin

const invoices = defineResource("field-context-invoices", {
  one: "Invoice",
  other: "Invoices",
  service: memoryService(invoice, { rows: [] }),
  title: (row) => row.note,
  fields: {
    id: data(z.number()),
    paid: flagField({ readOnly: true }),
    note: textField(),
    total: numberField({ required: true }),
  },
  hidden: { note: (_values, { row, session }) => row?.paid === true && !isAdmin(session) },
  locked: { total: (_values, { row, session }) => row !== undefined && !isAdmin(session) },
})
const paid: Invoice = { id: 1, paid: true, note: "", total: 3 }

describe("a resource field's hidden and readOnly context", () => {
  test("they're asked with the record and the session, and with neither when none is given", () => {
    const [note, total] = invoices.formFields(FormStage.edit)
    expect(note?.hidden(paid, { row: paid, values: paid, session: undefined })).toBe(true)
    expect(note?.hidden(paid, { row: paid, values: paid, session: admin })).toBe(false)
    expect(note?.hidden(paid)).toBe(false)
    expect(total?.readOnly(paid, { row: paid, values: paid, session: undefined })).toBe(true)
    expect(total?.readOnly(paid, { row: paid, values: paid, session: admin })).toBe(false)
    expect(total?.readOnly(undefined)).toBe(false)
  })

  test("checkFields skips a field hidden for the record and the session", () => {
    const note = invoices.formFields(FormStage.edit)[0]!
    const fields = [{ key: "note", validate: () => "required", hidden: note.hidden }]
    expect(checkFields(fields, paid, undefined, { row: paid })).toEqual({})
    expect(checkFields(fields, paid, undefined, { row: paid, session: admin })).toEqual({ note: "required" })
  })
})
