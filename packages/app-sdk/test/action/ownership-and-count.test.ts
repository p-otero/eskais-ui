import { z } from "zod"

import { runGoverned } from "../../src/action/governed.ts"
import { noScreen } from "../../src/action/action-outcome.ts"
import { describe, expect, test } from "vitest"

import {
  createSession,
  data,
  defineAction,
  defineBulkAction,
  defineLocale,
  defineResource,
  memoryService,
  msg,
  numberField,
  TargetKind,
  textField,
} from "../../src/index.ts"
import { checkAction, isRecord } from "../../src/entry/blocks.ts"
import { allowed, denied } from "../decisions.ts"

const Role = { admin: "admin", member: "member" } as const
type Role = (typeof Role)[keyof typeof Role]
type User = { id: number; role: Role }

const booking = z.object({ id: z.number(), title: z.string(), userId: z.number() })
type Booking = z.infer<typeof booking>

const bookings = defineResource("bookings", {
  one: "Booking",
  other: "Bookings",
  service: memoryService(booking),
  title: (row) => row.title,
  fields: {
    id: data(z.number()),
    title: textField(),
    userId: numberField({ required: true }),
  },
})

const locale = defineLocale("en", {
  messages: {
    bookings: { notYours: "Only its owner or an admin can cancel this booking." },
    tickets: { closeTitle: "Close {count, plural, one {# ticket} other {# tickets}}?", closed: "{count} closed." },
  },
})

const sessionOf = (user: User) => createSession({ user })

describe("an ownership rule in an action's can", () => {
  const cancel = defineAction(bookings, {
    id: "bookings.cancel",
    can: ({ row, user }) =>
      (isRecord(user) && (user.role === Role.admin || user.id === row?.userId)) || {
        allowed: false,
        reason: msg("bookings.notYours"),
      },
    run: () => Promise.resolve(),
  })
  const pax: Booking = { id: 1, title: "Standup", userId: 7 }

  test("the owner and an admin may run it; anyone else is refused with the reason, in the session's language", () => {
    const row = { kind: TargetKind.row, row: pax } as const
    const localized = cancel.in(locale)
    expect(checkAction(localized, row, { session: sessionOf({ id: 7, role: Role.member }) })).toEqual(allowed)
    expect(checkAction(localized, row, { session: sessionOf({ id: 1, role: Role.admin }) })).toEqual(allowed)
    expect(checkAction(localized, row, { session: sessionOf({ id: 2, role: Role.member }) })).toEqual(
      denied("Only its owner or an admin can cancel this booking.", { rule: "bookings.cancel:can" }),
    )
  })

  test("check takes { session, notAllowed }", () => {
    const row = { kind: TargetKind.row, row: pax } as const
    expect(checkAction(cancel.in(locale), row, { session: sessionOf({ id: 7, role: Role.member }) })).toEqual(allowed)
    const closed = defineAction(bookings, { id: "bookings.close", can: () => false, run: () => Promise.resolve() })
    expect(checkAction(closed, row, { notAllowed: "Not yours." })).toEqual(denied("Not yours."))
  })

  test("a bulk target is refused when any row isn't the person's", () => {
    const rows = { kind: TargetKind.rows, rows: [pax, { ...pax, id: 2, userId: 2 }] } as const
    expect(checkAction(cancel.in(locale), rows, { session: sessionOf({ id: 7, role: Role.member }) })).toEqual(denied())
  })
})

describe("one endpoint for a bulk action, with the count in its confirmation", () => {
  const ticket = z.object({ id: z.number(), subject: z.string() })
  const tickets = defineResource("tickets", {
    one: "Ticket",
    other: "Tickets",
    service: memoryService(ticket),
    title: (row) => row.subject,
    fields: {
      id: data(z.number()),
      subject: textField(),
    },
  })
  const sent: number[][] = []
  const closeSelected = defineBulkAction(tickets, {
    id: "tickets.closeSelected",
    confirm: { title: msg("tickets.closeTitle"), tone: "destructive" },
    batch: (rows) => {
      sent.push(rows.map((row) => row.id))
      return Promise.resolve()
    },
    success: (result) => msg("tickets.closed", { count: result.succeeded.length }),
  })
  const three = {
    kind: TargetKind.rows,
    rows: [
      { id: 1, subject: "A" },
      { id: 2, subject: "B" },
      { id: 3, subject: "C" },
    ],
  } as const

  test("confirmFor words the title with the selection's size", () => {
    const localized = closeSelected.in(locale)
    expect(localized.confirmFor(three)?.title).toBe("Close 3 tickets?")
    expect(localized.confirmFor({ kind: TargetKind.rows, rows: [three.rows[0]] })?.title).toBe("Close 1 ticket?")
    expect(localized.confirmFor(three)?.tone).toBe("destructive")
  })

  test("run sends every id in one call and its answer words the toast", async () => {
    const localized = closeSelected.in(locale)
    const result = await runGoverned(localized, three, undefined)
    expect(sent).toEqual([[1, 2, 3]])
    expect(localized.successWords(result, { row: undefined, input: undefined, count: 3, ...noScreen("t") })).toBe(
      "3 closed.",
    )
  })
})
