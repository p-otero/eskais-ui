import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionScope,
  ActionTargetKind,
  createSession,
  defineAction,
  defineLocale,
  defineResource,
  isRecord,
  memoryService,
  msg,
} from "../../src/index.ts"

const Role = { admin: "admin", member: "member" } as const
type Role = (typeof Role)[keyof typeof Role]
type User = { id: number; role: Role }

const booking = z.object({ id: z.number(), title: z.string(), userId: z.number() })
type Booking = z.infer<typeof booking>

const bookings = defineResource<Booking>()({ key: "bookings", schema: booking, service: memoryService(booking) })

const locale = defineLocale("en", {
  messages: {
    bookings: { notYours: "Only its owner or an admin can cancel this booking." },
    tickets: { closeTitle: "Close {count, plural, one {# ticket} other {# tickets}}?", closed: "{count} closed." },
  },
})

const sessionOf = (user: User) => createSession({ user, can: () => true })

describe("an ownership rule in an action's can", () => {
  const cancel = defineAction<Booking>({
    id: "bookings.cancel",
    resource: bookings,
    can: (row, session) =>
      row === undefined ||
      (isRecord(session?.user) && (session.user.role === Role.admin || session.user.id === row.userId)) || {
        allowed: false,
        reason: msg("bookings.notYours"),
      },
    run: () => Promise.resolve(),
  })
  const pax: Booking = { id: 1, title: "Standup", userId: 7 }

  test("the owner and an admin may run it; anyone else is refused with the reason, in the session's language", () => {
    const row = { kind: ActionTargetKind.row, row: pax } as const
    const localized = cancel.in(locale)
    expect(localized.check(row, sessionOf({ id: 7, role: Role.member }))).toBe(true)
    expect(localized.check(row, sessionOf({ id: 1, role: Role.admin }))).toBe(true)
    expect(localized.check(row, sessionOf({ id: 2, role: Role.member }))).toEqual({
      allowed: false,
      reason: "Only its owner or an admin can cancel this booking.",
    })
  })

  test("check takes { session, notAllowed } as it takes the deprecated positional session", () => {
    const row = { kind: ActionTargetKind.row, row: pax } as const
    const stranger = sessionOf({ id: 2, role: Role.member })
    const localized = cancel.in(locale)
    expect(localized.check(row, { session: stranger })).toEqual(localized.check(row, stranger))
    expect(localized.check(row, { session: sessionOf({ id: 7, role: Role.member }) })).toBe(true)
    const closed = defineAction<Booking>({ id: "bookings.close", can: () => false, run: () => Promise.resolve() })
    expect(closed.check(row, { notAllowed: "Not yours." })).toEqual({ allowed: false, reason: "Not yours." })
    expect(closed.check(row, undefined, "Not yours.")).toEqual({ allowed: false, reason: "Not yours." })
  })

  test("a bulk target is refused when any row isn't the person's", () => {
    const rows = { kind: ActionTargetKind.rows, rows: [pax, { ...pax, id: 2, userId: 2 }] } as const
    expect(cancel.in(locale).check(rows, sessionOf({ id: 7, role: Role.member }))).toMatchObject({ allowed: false })
  })
})

describe("one endpoint for a bulk action, with the count in its confirmation", () => {
  const ticket = z.object({ id: z.number(), subject: z.string() })
  type Ticket = z.infer<typeof ticket>
  const tickets = defineResource<Ticket>()({ key: "tickets", schema: ticket, service: memoryService(ticket) })
  const sent: number[][] = []
  const closeSelected = defineAction<Ticket, void, { closed: number }>({
    id: "tickets.closeSelected",
    resource: tickets,
    scope: [ActionScope.bulk],
    confirm: { title: msg("tickets.closeTitle"), tone: "destructive" },
    run: (target) => {
      const ids = target.kind === ActionTargetKind.rows ? target.rows.map((row) => row.id) : []
      sent.push(ids)
      return Promise.resolve({ closed: ids.length })
    },
    success: (result) => msg("tickets.closed", { count: result.closed }),
  })
  const three = {
    kind: ActionTargetKind.rows,
    rows: [
      { id: 1, subject: "A" },
      { id: 2, subject: "B" },
      { id: 3, subject: "C" },
    ],
  } as const

  test("confirmFor words the title with the selection's size", () => {
    const localized = closeSelected.in(locale)
    expect(localized.confirmFor(three)?.title).toBe("Close 3 tickets?")
    expect(localized.confirmFor({ kind: ActionTargetKind.rows, rows: [three.rows[0]] })?.title).toBe("Close 1 ticket?")
    expect(localized.confirmFor(three)?.tone).toBe("destructive")
  })

  test("run sends every id in one call and its answer words the toast", async () => {
    const localized = closeSelected.in(locale)
    const result = await localized.execute(three, undefined)
    expect(sent).toEqual([[1, 2, 3]])
    expect(localized.successText(result, 3)).toBe("3 closed.")
  })
})
