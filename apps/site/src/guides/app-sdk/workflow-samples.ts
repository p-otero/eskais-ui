export const valuesCode = `import { defineValues, Filter } from "@eskais/app-sdk"
import { choice } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

// Each value once, in order, with what people read and its tone
export const orderStatus = defineValues({
  pending: { label: "Pending", tone: Tone.warning },
  paid: { label: "Paid", tone: Tone.info },
  shipped: { label: "Shipped", tone: Tone.success },
  cancelled: "Cancelled",
})

// In the resource's fields: the column's pill, the form's options and the filter's
status: choice(orderStatus, { label: "Status", filter: Filter.multiple })

orderStatus.values.paid // "paid", in code
const status = useLocalized(orderStatus) // in the DataLayer's language
status.label(orderStatus.values.paid) // "Paid"
status.options({ all: "Any status", except: [orderStatus.values.cancelled] })
status.parse(searchParams.get("status")) // "paid" | … | undefined`

export const workflowCode = `import { defineWorkflow } from "@eskais/app-sdk/features"
import { text } from "@/components/ui/fields"

const { pending, paid, shipped, cancelled } = orderStatus.values

export const orderWorkflow = defineWorkflow({
  resource: orders,
  field: "status",
  final: [shipped, cancelled],
  transitions: {
    approve: {
      label: "Approve",
      from: [pending],
      to: paid,
      bulk: true, // also on a selection, each order on its own
      confirm: { title: "Approve this order?" },
      can: ({ has }) => has(Permission.ordersApprove), // who may, from GET /me
    },
    ship: { label: "Mark as shipped", from: [paid], to: shipped },
    cancel: {
      label: "Cancel",
      from: [pending, paid],
      to: cancelled,
      input: { reason: text({ label: "Reason", required: true, minLength: 3 }) }, // asked in a dialog first
      confirm: { tone: Tone.destructive, title: "Cancel this order?" },
      run: (row, input, context) =>
        orders.service.update(row.id, { status: cancelled, cancelReason: input.reason }, context),
    },
  },
})

// Every transition is a real action: orders.approve, orders.ship, orders.cancel, and orders.setStatus({ to }).
// Declared in the resource's module, after it, the resource lists them: actions: () => orderWorkflow.all()`

export const statusBlockCode = `import { ResourceStatus, StatusTransitions } from "@/components/ui/resource-status"
import { useWorkflow } from "@eskais/app-sdk/features/react"

// The state as a pill, then a button per transition leaving it: off with why, or behind its dialog
<ResourceStatus workflow={orderWorkflow} row={order} />
<ResourceStatus workflow={orderWorkflow} row={order} transitions={StatusTransitions.menu} />

// Or your own: each transition with allowed and the reason, in the DataLayer's language
const { label, tone, steps, run } = useWorkflow(orderWorkflow, order)
steps.map((step) => [step.label, step.reason]) // [["Mark as shipped", undefined], …]
await run("ship")`

export const boardCode = `import { Board, BoardColumn } from "@/components/ui/board"

// The workflow decides what may drop where; a refused drop never happens
<Board
  aria-label={t("ordersByStatus")}
  value={lists}
  accepts={(key, to) => orderWorkflow.checkMove(rowOf(key), to, { session }).kind === DecisionKind.allowed}
  onValueChange={(_lists, move) => void runAction(client, orderWorkflow.move, { on: rowOf(move.key), input: { to: move.to } }, layer)}
>
  {orderStatus.list.map((state) => (
    <BoardColumn key={state} value={state} title={status.label(state)}>
      {(key) => <OrderCard order={rowOf(key)} />}
    </BoardColumn>
  ))}
</Board>`

export const assigneeCode = `import type { AnyResource, Row } from "@eskais/app-sdk"
import { assigneeTokens, defineAssignee, unassigned } from "@eskais/app-sdk/features"

export const orders = defineResource("orders", {
  // …
  fields: {
    // …
    assignee: relation(() => members, {
      label: "Assignee",
      show: "name",
      input: "assigneeId", // an id, or null
      nullable: true,
      column: { empty: unassigned }, // what nobody reads as
      filter: { tokens: assigneeTokens }, // Me and Unassigned, before each member
    }),
  },
  actions: () => [orderAssignee.assignToMe], // refused when it's yours already, or nobody is signed in
})

export const orderAssignee = defineAssignee<Row<typeof orders>>()({
  resource: (): AnyResource => orders, // the two name each other
  key: "assignee",
  parse: Number,
  can: ({ has }) => has(Permission.ordersAssign), // a permission name GET /me sends
})

// app/api/orders/[[...id]]/route.ts: the backend stores ids, so "me" and "none" become the user and null
list: (query, context) =>
  backend.orders.list({ ...query, filter: orderAssignee.filterFor(query.filter, context.session) }, context)`
