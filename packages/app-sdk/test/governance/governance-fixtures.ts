import { vi } from "vitest"
import { z } from "zod"

import {
  choiceField,
  createSession,
  data,
  defineAction,
  defineResource,
  defineValues,
  JsonFormat,
  memoryService,
  numberField,
  ResourceAction,
  textField,
  TextFormat,
  type CanContext,
  type Session,
} from "../../src/index.ts"

export const OrderState = { open: "open", refunded: "refunded" } as const

export const order = z.object({
  id: z.number(),
  number: z.string(),
  total: z.number(),
  state: z.enum(OrderState),
  tenant: z.string(),
  pin: z.string().meta({ format: JsonFormat.password }),
})
export type Order = z.infer<typeof order>

export const seed: Order[] = [
  { id: 1, number: "A-1", total: 120, state: OrderState.open, tenant: "north", pin: "1111" },
  { id: 2, number: "A-2", total: 900, state: OrderState.open, tenant: "north", pin: "2222" },
  { id: 3, number: "B-1", total: 40, state: OrderState.open, tenant: "south", pin: "3333" },
]

export const Operation = { read: "orders.read", write: "orders.write", refund: "orders.refund" } as const
export type Operation = (typeof Operation)[keyof typeof Operation]

export const reads = [ResourceAction.list, ResourceAction.get] as const

const read = ({ has }: CanContext) => has(Operation.read)
const write = ({ has }: CanContext) => has(Operation.write)

export function governance() {
  const service = memoryService(order, { rows: seed.map((row) => ({ ...row })) })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => `Order ${row.number}`,
    fields: {
      id: data(z.number()),
      number: textField(),
      total: numberField({ required: true }),
      state: choiceField(defineValues({ open: "Open", refunded: "Refunded" }), { required: true }),
      tenant: textField(),
      pin: textField({ format: TextFormat.password }),
    },
    can: { list: read, get: read, create: write, update: write, remove: write, export: write, import: write },
  })
  const runs = vi.fn<(id: number, reason: string) => void>()
  const refund = defineAction(orders, {
    id: "orders.refund",
    label: "Refund",
    input: {
      reason: textField({ required: true }),
    },
    can: ({ has }) => has(Operation.refund),
    run: async (row, input, context) => {
      runs(row.id, input.reason)
      return service.update(row.id, { state: OrderState.refunded }, context)
    },
  })
  const archive = defineAction<Order>(orders, {
    id: "orders.archive",
    label: "Archive",
    run: (row) => Promise.resolve(row),
  })
  return { service, orders, refund, archive, runs }
}

/** A person who holds every `Operation` but the ones `without` names. */
export function person(name = "Ana Ruiz", without: readonly Operation[] = [], tenant = "north"): Session {
  return createSession({
    user: { id: name.toLowerCase().replace(/\s+/gu, "-"), name },
    tenant,
    permissions: Object.values(Operation).filter((permission) => !without.includes(permission)),
  })
}
