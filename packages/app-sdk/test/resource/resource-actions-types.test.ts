import { expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import {
  choiceField,
  data,
  defineAction,
  defineResource,
  defineValues,
  memoryService,
  type Action,
  type AnyAction,
} from "../../src/index.ts"

const ticket = z.object({ id: z.number(), status: z.enum(["open", "closed"]) })
type Ticket = z.infer<typeof ticket>

const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: memoryService(ticket, { rows: [{ id: 1, status: "open" }] }),
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
    status: choiceField(defineValues({ open: "Open", closed: "Closed" }), { required: true }),
  },
  actions: () => [close, reassign],
})

const close = defineAction<Ticket, undefined, Ticket>(tickets, {
  id: "tickets.close",
  run: (row) => Promise.resolve({ id: row.id, status: "closed" as const }),
})

const reassign = defineAction<Ticket, { to: string }, number>(tickets, {
  id: "tickets.reassign",
  run: () => Promise.resolve(1),
})

test("a resource and its actions name each other, and actions() keeps each one's row, input and result", () => {
  const listed = tickets.actions()
  expectTypeOf(listed).toEqualTypeOf<(typeof close | typeof reassign)[]>()
  type Listed = (typeof listed)[number]
  expectTypeOf<Extract<Listed, Action<Ticket, { to: string }, number>>>().toEqualTypeOf<typeof reassign>()
  expectTypeOf<Extract<Listed, Action<Ticket, undefined, Ticket>>>().toEqualTypeOf<typeof close>()
  expect(listed.map((action) => action.id)).toEqual(["tickets.close", "tickets.reassign"])
})

test("a resource without actions lists any action", () => {
  const plain = defineResource<Ticket>()("plain", {
    one: "Row",
    other: "Rows",
    service: memoryService(ticket),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      status: choiceField(defineValues({ open: "Open", closed: "Closed" }), { required: true }),
    },
  })
  expectTypeOf(plain.actions()).toEqualTypeOf<readonly AnyAction[]>()
})
