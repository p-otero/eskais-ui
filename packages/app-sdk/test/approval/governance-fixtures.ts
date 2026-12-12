import { vi } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  createSession,
  defineAction,
  defineResource,
  JsonFormat,
  memoryService,
  ResourceAction,
  RevisionKind,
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

export const Operation = { read: "read", write: "write", refund: "orders.refund" } as const

export function governance() {
  const service = memoryService(order, { rows: seed.map((row) => ({ ...row })) })
  const orders = defineResource<Order>()({
    key: "orders",
    label: { one: "Order", other: "Orders" },
    schema: order,
    service,
    title: (row) => `Order ${row.number}`,
  })
  const runs = vi.fn<(id: number, reason: string) => void>()
  const refund = defineAction<Order, { reason: string }, Order>({
    id: "orders.refund",
    label: "Refund",
    resource: orders,
    input: z.object({ reason: z.string() }),
    preview: (target, input) => {
      const row = target.kind === ActionTargetKind.row ? target.row : undefined
      return Promise.resolve({
        summary: `Refunds ${row?.number ?? "nothing"}: ${input.reason}`,
        records: row
          ? [
              {
                id: String(row.id),
                title: `Order ${row.number}`,
                kind: RevisionKind.updated,
                changes: [{ path: "state", before: row.state, after: OrderState.refunded }],
              },
            ]
          : [],
      })
    },
    run: async (target, input, context) => {
      if (target.kind !== ActionTargetKind.row) throw new TypeError("row only")
      runs(target.row.id, input.reason)
      return service.update(target.row.id, { state: OrderState.refunded }, context)
    },
  })
  const archive = defineAction<Order>({
    id: "orders.archive",
    label: "Archive",
    resource: orders,
    requires: false,
    run: (target) => Promise.resolve(target.kind === ActionTargetKind.row ? target.row : seed[0]!),
  })
  return { service, orders, refund, archive, runs }
}

/** A person whose `can` allows reads, writes and refunds, unless `deny` names the use. */
export function person(name = "Ana Ruiz", deny: readonly string[] = [], tenant = "north"): Session {
  return createSession({
    user: { id: name.toLowerCase().replace(/\s+/gu, "-"), name },
    tenant,
    can: (use) => (deny.includes(use) ? { allowed: false, reason: `${name} can't ${use}` } : true),
  })
}

export const reads = [ResourceAction.list, ResourceAction.get] as const
