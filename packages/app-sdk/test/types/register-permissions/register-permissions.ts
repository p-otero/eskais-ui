// Spec: compiled alone by `bun run typecheck`: the augmentation below types `has` in every file it reaches.
import { z } from "zod"

import {
  ActionScope,
  data,
  defineAction,
  defineApp,
  defineResource,
  Hidden,
  memoryService,
  numberField,
} from "../../../src/index.ts"

const Permission = { ordersRefund: "orders.refund", ordersExport: "orders.export" } as const

type Me = { id: string; permissions: readonly string[] }

type Icon = (props: { className?: string }) => unknown
const RefundIcon: Icon = () => null

declare module "../../../src/index.ts" {
  interface Register {
    permissions: typeof Permission
    user: Me
    icon: Icon
  }
}

const order = z.object({
  id: z.string(),
  total: z.number(),
  can: z.object({ refund: z.object({ allowed: z.boolean() }) }),
})
type Order = z.infer<typeof order>

const orders = defineResource<Order>()("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order),
  title: (row) => row.id,
  fields: { id: data(z.string()), total: numberField({ required: true }), can: data(order.shape.can) },
})

defineAction(orders, {
  id: "orders.refund",
  icon: RefundIcon,
  can: ({ has, row, user }) => {
    const id: string | undefined = user?.id
    return id !== undefined && has(Permission.ordersRefund) && row?.can.refund.allowed === true
  },
  run: (row) => Promise.resolve(row.total),
})

defineAction(orders, {
  id: "orders.exportOne",
  // @ts-expect-error an icon of another type than the registered one
  icon: "download",
  // @ts-expect-error a permission the app doesn't declare
  can: ({ has }) => has("orders.exprt"),
  run: (row) => Promise.resolve(row.id),
})

defineAction({
  id: "orders.exportAll",
  can: ({ has }) => has(Permission.ordersExport) || Hidden,
  run: () => Promise.resolve(1),
})

defineAction(orders, {
  id: "orders.archiveAll",
  scope: ActionScope.global,
  // @ts-expect-error a global action is asked without a row
  can: ({ row }) => row !== undefined,
  run: (input: void) => Promise.resolve(input),
})

defineApp({
  id: "shop",
  resources: [orders],
  permissions: Permission,
  me: () => Promise.resolve<Me>({ id: "1", permissions: [] }),
})
