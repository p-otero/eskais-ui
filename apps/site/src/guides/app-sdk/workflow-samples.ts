export const valuesCode = `import { defineResource, defineValues, FilterKind } from "@eskais/app-sdk"
import { Tone } from "@/lib/tone"

export const OrderStatus = { pending: "pending", paid: "paid", shipped: "shipped", cancelled: "cancelled" } as const

// Labels from resources.orders.values.status.<value>, tones for the pills, the order for selects and filters
export const orderStatus = defineValues(OrderStatus, {
  messages: "resources.orders.values.status",
  tones: {
    [OrderStatus.pending]: Tone.warning,
    [OrderStatus.paid]: Tone.info,
    [OrderStatus.shipped]: Tone.success,
    [OrderStatus.cancelled]: Tone.neutral,
  },
})

export const orders = defineResource<Order>()({
  key: "orders",
  …
  // The column's pill, the form's options and the filter's all come from the values
  columns: [{ key: "number" }, { key: "status", values: orderStatus }],
  filters: [{ key: "status", as: FilterKind.multiSelect }],
})

const status = useLocalized(orderStatus) // in the DataLayer's language
status.label(OrderStatus.paid) // "Paid"
status.options({ all: msg("orders.anyStatus"), except: [OrderStatus.cancelled] })
status.parse(searchParams.get("status")) // "paid" | … | undefined`

export const workflowCode = `import { ActionScope, defineWorkflow, msg } from "@eskais/app-sdk"
import { z } from "zod"

export const orderWorkflow = defineWorkflow({
  resource: orders,
  field: "status",
  states: orderStatus,
  final: [OrderStatus.shipped, OrderStatus.cancelled],
  transitions: {
    approve: {
      from: [OrderStatus.pending],
      to: OrderStatus.paid,
      requires: Op.approve, // and the permissions' own rule: over the limit, an administrator
      scope: [ActionScope.row, ActionScope.bulk],
      confirm: { title: msg("orders.approveTitle") },
    },
    ship: { from: [OrderStatus.paid], to: OrderStatus.shipped, requires: Op.write },
    cancel: {
      from: [OrderStatus.pending, OrderStatus.paid],
      to: OrderStatus.cancelled,
      requires: Op.write,
      input: z.object({ reason: z.string().min(3) }), // asked in a dialog first
      confirm: { tone: Tone.destructive, title: msg("orders.cancelTitle") },
      run: (row, input, context) =>
        orders.service.update(row.id, { status: OrderStatus.cancelled, cancelReason: input.reason }, context),
    },
  },
})

// Every transition is a real action: orders.approve, orders.ship, orders.cancel, and orders.setStatus({ to }).
// Declared in the resource's module, after it, the resource lists them: actions: () => orderWorkflow.all()`

export const statusBlockCode = `import { ResourceStatus, StatusTransitions } from "@/components/ui/resource-status"
import { useWorkflow } from "@eskais/app-sdk/react"

// The state as a pill, then a button per transition leaving it: off with why, or behind its dialog
<ResourceStatus workflow={orderWorkflow} row={order} />
<ResourceStatus workflow={orderWorkflow} row={order} transitions={StatusTransitions.menu} />

// Or your own: each transition with allowed and the reason, in the DataLayer's language
const { label, tone, transitions, run } = useWorkflow(orderWorkflow, order)
transitions.map((step) => [step.label, step.reason]) // [["Mark as shipped", undefined], …]
await run("ship")`

export const boardCode = `import { Board, BoardColumn } from "@/components/ui/board"

// The workflow decides what may drop where; a refused drop never happens
<Board
  aria-label={t("ordersByStatus")}
  value={lists}
  accepts={(key, to) => orderWorkflow.checkMove(rowOf(key), to, { session }) === true}
  onValueChange={(_lists, move) => void runAction(client, orderWorkflow.move, rowTarget(move.key), { to: move.to }, layer)}
>
  {orderStatus.list.map((state) => (
    <BoardColumn key={state} value={state} title={status.label(state)}>
      {(key) => <OrderCard order={rowOf(key)} />}
    </BoardColumn>
  ))}
</Board>`

export const assigneeCode = `import { defineAssignee, AssigneeToken } from "@eskais/app-sdk"

export const orderAssignee = defineAssignee<Order>()({
  resource: () => orders, // read when "Assign to me" runs
  key: "assigneeId", // a user's id, or null
  parse: Number,
  requires: Op.write,
})

export const orders = defineResource<Order>()({
  …
  // "Unassigned" when cell gives nothing; a filter with Me, Unassigned and each member
  columns: [orderAssignee.column({ cell: (row) => memberName(row.assigneeId) })],
  filters: [orderAssignee.filter(teamOptions)],
  actions: () => [orderAssignee.assignToMe], // refused when it's yours already, or nobody is signed in
})

// A select whose "Unassigned" is "" and is saved as null
<NativeSelect
  options={orderAssignee.fieldOptions(teamOptions, i18n)}
  value={String(order.assigneeId ?? "")}
  onValueChange={(raw) => void update(order.id, { assigneeId: orderAssignee.value(raw) })}
/>

// app/api/orders/[[...id]]/route.ts: the backend stores ids, so "me" and "none" become the user and null
list: (query, context) =>
  backend.orders.list({ ...query, filter: orderAssignee.filterFor(query.filter, context.session) }, context)`
