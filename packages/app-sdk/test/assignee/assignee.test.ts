import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, test } from "vitest"

import es from "../../locales/es.json"
import {
  choiceField,
  createSession,
  data,
  defineLocale,
  defineResource,
  FilterKind,
  memoryService,
  numberField,
  relationField,
  TargetKind,
  textField,
  ActionRefusedError,
  type AnyResource,
} from "../../src/index.ts"
import { assigneeTokens, AssigneeToken, defineAssignee, unassigned } from "../../src/entry/features.ts"
import { defineQueryCodec } from "../../src/entry/auth.ts"
import { denied } from "../decisions.ts"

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
  const tickets = defineResource("tickets", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.subject,
    fields: {
      id: data(z.number()),
      subject: textField(),
      assigneeId: numberField({ required: true, nullable: true }),
    },
  })
  const assignedTo = defineAssignee<Ticket>()({ resource: () => tickets, key: "assigneeId", parse: Number })
  return { service, tickets, assignedTo }
}

const agent = createSession({ user: { id: 7, name: "Ana" } })
const signedOut = createSession({ user: null })
const users = [
  { value: "7", label: "Ana" },
  { value: "9", label: "Marc" },
]

describe("defineAssignee", () => {
  test("filter options put Me and Unassigned before the users, in the locale", () => {
    const { assignedTo } = setup()
    expect(assignedTo.filterOptions(users, locale)).toEqual([
      { value: AssigneeToken.me, label: "Yo" },
      { value: AssigneeToken.none, label: "Sin asignar" },
      ...users,
    ])
    expect(assignedTo.fieldOptions(users)).toEqual([{ value: "", label: "Unassigned" }, ...users])
  })

  test("reads an empty assignee as Unassigned, in the locale", () => {
    const { assignedTo } = setup()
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
    expect(checkAction(action.in(locale), { kind: TargetKind.row, row: mine! }, { session: agent })).toEqual(
      denied("Ya está asignado a ti."),
    )
    expect(checkAction(action, { kind: TargetKind.row, row: free! }, { session: signedOut })).toEqual(
      denied("Only a signed-in user can take it."),
    )
    expect(assignedTo.isMine(mine!, agent)).toBe(true)
    await runGoverned(action, { kind: TargetKind.row, row: free! }, undefined, { session: agent })
    expect(service.rows()[0]!.assigneeId).toBe(7)
    const refused = await runGoverned(action, { kind: TargetKind.row, row: free! }, undefined, {
      session: signedOut,
    }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ActionRefusedError)
  })

  test("`me` reads the id from a user of any shape", () => {
    const { tickets } = setup()
    const assignedTo = defineAssignee<Ticket>()({
      resource: () => tickets,
      key: "assigneeId",
      parse: Number,
      me: (user) => (user === "ana" ? 7 : undefined),
    })
    expect(assignedTo.meOf(createSession({ user: "ana" }))).toBe(7)
  })

  test("defineAssignee mirrors its options", () => {
    const { tickets, assignedTo } = setup()
    expect(assignedTo.options.key).toBe("assigneeId")
    const declared = defineAssignee<Ticket>()({ resource: () => tickets, key: "assigneeId" })
    expect(declared.options.resource()).toBe(tickets)
  })
})

const agents = defineResource("agents", {
  one: "Agent",
  other: "Agents",
  service: memoryService<{ id: number }, number>(z.object({ id: z.number() }), { rows: [] }),
  title: (row) => row.name,
  fields: { id: data(z.number()), name: textField({ label: "Name" }) },
})

type Call = { id: number; assignee: { id: number; name: string } | null }

const callService = memoryService<Call, number>(
  z.object({ id: z.number(), assignee: z.nullable(z.object({ id: z.number(), name: z.string() })) }),
  { rows: [] },
)

const sent: unknown[] = []

const callAssignee = defineAssignee<Call>()({ resource: (): AnyResource => calls, key: "assignee", parse: Number })

const calls = defineResource("calls", {
  one: "Call",
  other: "Calls",
  service: {
    ...callService,
    update(id: number, input: unknown) {
      sent.push([id, input])
      return Promise.resolve({ id, assignee: { id: 7, name: "Ana" } })
    },
  },
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
    assignee: relationField(() => agents, {
      label: "Assignee",
      show: "name",
      input: "assignee_id",
      nullable: true,
      column: { empty: unassigned },
      filter: { tokens: assigneeTokens },
    }),
  },
  actions: () => [callAssignee.assignToMe],
})

describe("a field to a user, whose record the row carries", () => {
  const mine = { id: 1, assignee: { id: 7, name: "Ana" } }
  const free = { id: 2, assignee: null }

  test("its column reads Unassigned, and its filter offers Me and Unassigned", () => {
    const local = calls.in(locale)
    expect(local.columns()[0]).toMatchObject({ key: "assignee", empty: "Sin asignar" })
    expect(local.filters()[0]).toMatchObject({
      key: "assignee_id",
      kind: FilterKind.resource,
      tokens: [
        { value: AssigneeToken.me, label: "Yo" },
        { value: AssigneeToken.none, label: "Sin asignar" },
      ],
    })
  })

  test("Assign to me knows it's already theirs, and writes the id under the field's input", async () => {
    expect(callAssignee.isMine(mine, agent)).toBe(true)
    expect(callAssignee.isMine(free, agent)).toBe(false)
    expect(checkAction(callAssignee.assignToMe, { kind: TargetKind.row, row: mine }, { session: agent })).toEqual(
      denied("It's already assigned to you."),
    )
    await runGoverned(callAssignee.assignToMe, { kind: TargetKind.row, row: free }, undefined, { session: agent })
    expect(sent).toEqual([[2, { assignee_id: 7 }]])
    expect(callAssignee.filterFor({ assignee_id: "me" }, agent)).toEqual({ assignee_id: 7 })
  })
})

test("a field to one of a fixed list of people filters by each of them, Me and Unassigned", async () => {
  const people = [
    { value: 7, label: "Ana" },
    { value: 9, label: "Marc" },
  ]
  const shifts = defineResource("shifts", {
    one: "Shift",
    other: "Shifts",
    service: memoryService({
      rows: [
        { id: 1, person: 7 },
        { id: 2, person: 9 },
        { id: 3, person: null },
      ],
    }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      person: choiceField(people, {
        nullable: true,
        filter: { tokens: assigneeTokens },
        column: { empty: unassigned },
      }),
    },
  })
  const [filter] = shifts.in(locale).filters()
  expect(filter).toMatchObject({
    key: "person",
    kind: FilterKind.select,
    options: users,
    tokens: [{ label: "Yo" }, { label: "Sin asignar" }],
  })
  const assignee = defineAssignee<{ id: number; person: number | null }>()({
    resource: (): AnyResource => shifts,
    key: "person",
    parse: Number,
  })
  const filterFor = (person: string) =>
    assignee.filterFor<{ person?: number }>(Object.fromEntries([["person", person]]), agent)
  const idsFor = async (person: string) => {
    const page = await shifts.service.list(
      { filter: filterFor(person), sort: [], size: 10, position: { page: 1 } },
      { signal: new AbortController().signal, session: agent },
    )
    return page.items.map((row) => row.id)
  }
  expect(await idsFor("9")).toEqual([2])
  expect(await idsFor(AssigneeToken.me)).toEqual([1])
  expect(filterFor(AssigneeToken.none)).toEqual({ person: null })
})
