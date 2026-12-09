import { describe, expect, test } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  ActionTargetKind,
  AppActionRefusedError,
  assignee,
  defineAssignee,
  AssigneeToken,
  createSession,
  defineLocale,
  defineQueryCodec,
  defineResource,
  FilterKind,
  memoryService,
} from "../../src/index.ts"

const ticket = z.object({ id: z.number(), subject: z.string(), assigneeId: z.number().nullable() })
type Ticket = z.infer<typeof ticket>

const locale = defineLocale("es", { base: es })

function setup() {
  const service = memoryService<Ticket, number>(ticket, {
    rows: [
      { id: 1, subject: "Refund", assigneeId: null },
      { id: 2, subject: "Login", assigneeId: 7 },
      { id: 3, subject: "Invoice", assigneeId: 9 },
    ],
  })
  const tickets = defineResource<Ticket>()({ key: "tickets", schema: ticket, service })
  const assignedTo = assignee<Ticket>()({ resource: () => tickets, key: "assigneeId", parse: Number })
  return { service, tickets, assignedTo }
}

const agent = createSession({ user: { id: 7, name: "Ana" } })
const signedOut = createSession({ user: null })
const users = [
  { value: "7", label: "Ana" },
  { value: "9", label: "Marc" },
]

describe("assignee", () => {
  test("filter options put Me and Unassigned before the users, in the locale", () => {
    const { assignedTo } = setup()
    expect(assignedTo.filterOptions(users, locale)).toEqual([
      { value: AssigneeToken.me, label: "Yo" },
      { value: AssigneeToken.none, label: "Sin asignar" },
      ...users,
    ])
    expect(assignedTo.fieldOptions(users)).toEqual([{ value: "", label: "Unassigned" }, ...users])
  })

  test("a resource filter and column on the key, read in the resource's locale", () => {
    const { assignedTo, service } = setup()
    const tickets = defineResource<Ticket>()({
      key: "tickets",
      schema: ticket,
      service,
      columns: [{ key: "subject" }, assignedTo.column({ cell: (row) => (row.assigneeId === 7 ? "Ana" : undefined) })],
      filters: [assignedTo.filter(users)],
    })
    const local = tickets.in(locale)
    expect(local.filters()[0]).toMatchObject({
      key: "assigneeId",
      kind: FilterKind.select,
      options: [{ value: "me", label: "Yo" }, { value: "none", label: "Sin asignar" }, ...users],
    })
    expect(local.columns()[1]).toMatchObject({ key: "assigneeId", empty: "Sin asignar" })
    expect(assignedTo.text(null, locale)).toBe("Sin asignar")
    expect(assignedTo.text("Ana")).toBe("Ana")
  })

  test("form and filter values: empty is null, me is the session's user", () => {
    const { assignedTo } = setup()
    expect(assignedTo.value("")).toBeNull()
    expect(assignedTo.value(null)).toBeNull()
    expect(assignedTo.value(AssigneeToken.none)).toBeNull()
    expect(assignedTo.value("9")).toBe(9)
    expect(assignedTo.resolve(AssigneeToken.me, agent)).toBe(7)
    expect(assignedTo.resolve(AssigneeToken.none, agent)).toBeNull()
    expect(assignedTo.resolve(undefined, agent)).toBeUndefined()
    expect(assignedTo.filterFor({ assigneeId: "me", q: "x" }, agent)).toEqual({ assigneeId: 7, q: "x" })
    expect(assignedTo.filterFor({ q: "x" }, agent)).toEqual({ q: "x" })
    expect(assignedTo.meOf(signedOut)).toBeUndefined()
  })

  test("the query writes the backend's tokens", () => {
    const tickets = setup().tickets
    const assignedTo = defineAssignee<Ticket>()({
      resource: () => tickets,
      key: "assigneeId",
      tokens: { none: "unassigned" },
    })
    const codec = defineQueryCodec({ params: { assigneeId: assignedTo.param } })
    const encoded = codec.encode({ filter: { assigneeId: AssigneeToken.none } })
    expect(encoded.toString()).toBe("assigneeId=unassigned")
    expect(codec.decode(new URLSearchParams("assigneeId=unassigned")).filter).toEqual({ assigneeId: "none" })
    expect(assignedTo.resolve("unassigned", agent)).toBeNull()
  })

  test("Assign to me writes the session's user and refuses when it's already theirs or nobody signed in", async () => {
    const { assignedTo, service } = setup()
    const [free, mine] = service.rows()
    const action = assignedTo.assignToMe
    expect(action.id).toBe("tickets.assignToMe")
    expect(action.in(locale).label).toBe("Asignármelo")
    expect(action.in(locale).check({ kind: ActionTargetKind.row, row: mine! }, agent)).toEqual({
      allowed: false,
      reason: "Ya está asignado a ti.",
    })
    expect(action.check({ kind: ActionTargetKind.row, row: free! }, signedOut)).toEqual({
      allowed: false,
      reason: "Only a signed-in user can take it.",
    })
    expect(assignedTo.isMine(mine!, agent)).toBe(true)
    await action.execute({ kind: ActionTargetKind.row, row: free! }, undefined, { session: agent })
    expect(service.rows()[0]!.assigneeId).toBe(7)
    const refused = await action
      .execute({ kind: ActionTargetKind.row, row: free! }, undefined, { session: signedOut })
      .catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(AppActionRefusedError)
  })

  test("`me` reads the user's id from a session of any shape", () => {
    const { tickets } = setup()
    const assignedTo = defineAssignee<Ticket>()({
      resource: () => tickets,
      key: "assigneeId",
      parse: Number,
      me: (session) => (session?.user === "ana" ? 7 : undefined),
    })
    expect(assignedTo.meOf(createSession({ user: "ana" }))).toBe(7)
  })

  test("defineAssignee mirrors its options, and the deprecated assignee is the same factory", () => {
    const { tickets, assignedTo } = setup()
    expect(assignedTo.options.key).toBe("assigneeId")
    const declared = defineAssignee<Ticket>()({ resource: () => tickets, key: "assigneeId" })
    expect(declared.options.resource()).toBe(tickets)
    expect(assignee).toBe(defineAssignee)
  })
})
