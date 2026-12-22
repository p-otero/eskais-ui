# Actions and errors

An action is anything people or agents do to records beyond create, update and delete: mark an order paid, block a customer, issue an invoice. One `defineAction` gives you:

- the row menu entry and the bulk bar's button;
- the palette command and the record page's button;
- the confirmation, the input form, the toasts and Undo;
- the agent's tool.

Never write a button with its own `onClick` → `fetch` → `toast` for this.

## Defining actions

An action, its form and its words, in one place:

```ts
// admin/refund-order.ts
import { defineAction, defineValues, defineWords, TextFormat } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { choice, money, text } from "@/components/ui/fields"

import { orders } from "./resources"

export const refundReason = defineValues({ damaged: "Damaged", late: "Late", other: "Other" })

const words = defineWords("refund", {
  overTotal: "More than the order's total.",
  refunded: "Refund {number} sent.",
  already: "This order was refunded already.",
})

export const refundOrder = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: {
    amount: money({ label: "Amount", required: true, min: 1 }),
    reason: choice(refundReason, { label: "Reason", required: true }),
    note: text({ label: "Note", format: TextFormat.multiline }),
  },
  defaults: (row) => ({ amount: row.total }),
  check: ({ amount }, { row }) => (amount > row.total ? { amount: words.overTotal } : undefined),
  hidden: { note: (values) => values.reason !== refundReason.values.other },
  request: { path: "{id}/refund", returns: z.object({ number: z.string() }) },
  success: (refund) => words.refunded({ number: refund.number }),
  error: { 409: words.already },
})
```

The input's fields are the ones a resource takes, so the dialog draws their controls, checks them and types `run`, `check` and `defaults`. A resource's own field goes in as it is: `input: { stock: products.fields.stock }`.

An action over several rows is a `defineBulkAction`. It runs on one row too:

```ts
// admin/actions.ts
import { defineBulkAction, defineWords, Hidden, Idempotency, type CallContext } from "@eskais/app-sdk"

import { text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { Permission } from "./permissions"
import { customers, customerStatus, orders, orderStatus, type Order } from "./resources"

const words = defineWords("order-actions", {
  onlyPending: "Only a pending order can be paid.",
  paid: "{count, plural, one {# order} other {# orders}} marked as paid.",
  shipped: "It has already shipped.",
  blocked: "This customer is already blocked.",
})

const setStatus = (rows: readonly Order[], status: Order["status"], context: CallContext) =>
  Promise.all(rows.map((row) => orders.service.update(row.id, { status }, context)))

export const markOrderPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  can: ({ has, row }) =>
    !has(Permission.ordersWrite)
      ? false
      : row?.status === orderStatus.values.pending || { allowed: false, reason: words.onlyPending },
  batch: async (rows, _input, context) => {
    await setStatus(rows, orderStatus.values.paid, context)
  },
  optimistic: (row) => ({ ...row, status: orderStatus.values.paid }),
  undo: async (rows, _result, context) => {
    await setStatus(rows, orderStatus.values.pending, context)
  },
  success: ({ succeeded }) => words.paid({ count: succeeded.length }),
  idempotency: Idempotency.idempotent,
  shortcut: "p",
})

export const blockCustomer = defineBulkAction(customers, {
  id: "customers.block",
  label: "Block",
  input: { reason: text({ label: "Reason", required: true, minLength: 3 }) },
  confirm: {
    tone: Tone.destructive,
    title: "Block this customer?",
    description: "They can't place orders until you unblock them.",
  },
  can: ({ has, row }) =>
    !has(Permission.customersBlock)
      ? Hidden
      : row?.status !== customerStatus.values.blocked || { allowed: false, reason: words.blocked },
  request: { path: "block" },
  optimistic: (row) => ({ ...row, status: customerStatus.values.blocked }),
  success: "Blocked.",
})

export const cancelOrders = defineBulkAction(orders, {
  id: "orders.cancel",
  label: "Cancel",
  idempotency: Idempotency.idempotent,
  confirm: { tone: Tone.destructive, title: "Cancel the order?", cancelLabel: "Keep it" },
  can: ({ row }) => row?.status !== orderStatus.values.shipped || { allowed: false, reason: words.shipped },
  each: (row, _input, context) => orders.service.update(row.id, { status: orderStatus.values.cancelled }, context),
  parallel: 4,
})
```

**One endpoint of the backend is a `request`, not a `run`.** `POST /orders/{id}/approve` is:

```ts
// admin/approve-order.ts
import { defineAction } from "@eskais/app-sdk"

import { orders } from "./resources"

export const approveOrder = defineAction(orders, {
  id: "orders.approve",
  request: { path: "{id}/approve" },
})
```

- It goes through the resource's service: its headers, tenant, version, retries and errors. Never make a second service, or call `fetch` or a client in `run`, for that.
- `path` goes after the service's base. `{id}` is the record's; another `{name}` comes from the input (and leaves the body) or the row. `method` is `POST` by default.
- The body is the input, over the fixed values of `body: { approved: true }`; without either it sends none. A path without `{id}` (`customers.block` above) gets the `ids` of the rows too. `body: (input, { row, ids }) => …` writes the whole of it.
- When it answers the record, the cache takes it and nothing reads it again. When it answers something else, say so with `returns: z.object({ assigned: z.number() })`: it's checked, and it's what `success` gets.
- `{id}` runs on one row; for a selection, `defineBulkAction` sends it for each.
- `app-sdk openapi` describes it at its path, and `app-sdk check` fails on a `{name}` nothing fills. In tests and prototypes, `memoryService({ requests: { "{id}/approve": () => ({ status: "paid" }) } })` answers it.

The rest of the options:

- `id` is stable: it's the agent's tool name. `label` is its words in the app's source language, and `translate(refundOrder, "es", { label: "Reembolsar", fields: { amount: "Importe" } })` gives another.
- The resource comes first, `defineAction(orders, { … })`; an action of no resource is `defineAction({ id, run: (input, context) => … })`.
- `scope`: `ActionScope.row` (the default with a resource) or `ActionScope.global`. `run` gets what the scope says, then the input and the call's context:
  - `run(row, input, context)` for a row action;
  - `run(input, context)` for a global one.

  An action on a selection is a `defineBulkAction`, never a scope: it runs on one row and on a selection (a select-all of every matching row is read first), and only it shows in the selection bar.

  `undo` takes the same leading arguments. Pass `context` (signal, session, idempotency key) to the service.

- `input` is field functions, the ones a resource's fields take (from `@/components/ui/fields`): `input: { amount: money({ label: "Amount", required: true, min: 1 }), reason: choice(refundReason, { label: "Reason", required: true }) }`. The form, its checks, `run`'s input type and the agent's tool come from them. A resource's own field is reused as it is: `input: { stock: products.fields.stock }`.
- `defaults: (row) => ({ amount: row.total - row.refunded })` is what the form opens with, typed by the input.
- `check: ({ amount }, { row }) => (amount > left(row) ? { amount: words.overLeft } : undefined)` holds the rules that read several fields or the row. Each answer shows beside the field it names, an agent's step fails with it, and nothing is sent. A rule over one value alone is the field's `validate`.
- `hidden: { note: (values, { row }) => values.reason !== "other" }` leaves a field out of the form as its values change.
- `confirm` is the dialog the person who presses sees: `confirm: true`, or its words. `confirm: { tone: Tone.destructive }` makes it a red button. An action with a `confirm` makes an agent ask its person first (`data-agent-confirm`). `confirmLabel` and `cancelLabel` name its buttons ("Cancel order", "Keep order"; the catalog's `cancel` by default). To say how many rows it runs on, write the sentence in the catalog and name it with `msg("orders.cancelTitle")`: a `msg` there gets `{ count }`, "Cancel {count, plural, one {# order} other {# orders}}?" (`action.confirmFor(target)` words it from your own code).
- `agent` says what an agent may do with it. `AgentPolicy.ask`: the agent asks its person first, and a person's press shows no dialog (an email to a customer). `AgentPolicy.never`: an agent can't run it and doesn't see it, in the app's tools, `describe`, the palette or the screen (`data-agent-hidden`), the dialogs it opens for a person included: its form, its confirmation, a bulk run's and the one a reply's `run` opens. Without `agent`, an action with `confirm` asks and one without runs.
- `can({ has, user, row })` says whether the person may run it, from what the backend sent: `has(Permission.ordersRefund)` for a permission in `GET /me`, `row?.can?.refund` for the row's own answer, a state of the row (a customer can't be invoiced without a tax id). `true` allows; `false` turns the control off with the catalog's `notAllowed`; `{ allowed: false, reason }` with that reason; `Hidden` leaves the control out. A global action's `can` gets no `row`, and no `can` gets the input: whether it's valid is the schema's and the server's to say. A row action checked with no row (a header, ⌘K, an agent's tool list, a select-all) gets `row: undefined`, so read it with `row?.`; a `Hidden` one isn't visible (`useAction(…).visible`, `props.hidden`). What `can` refuses is never sent, and its reason also fails an agent's step. The server decides again on every call (`references/permissions-and-nav.md`, "Who may: `can`").
- **A label that depends on the row.** `label`, and a `confirm`'s `title`, `description` and `confirmLabel`, may be a function of the row: `label: (row) => (row?.active ? "Deactivate" : "Activate")`. Menus, inline buttons and the record page word it per row (`action.labelFor(row)`); a bulk or global target passes `undefined`, so read it with `?.`.
- **An action that doesn't apply to a row** answers `Hidden` from `can` there: it isn't shown at all, and an agent's call on that row is refused with the catalog's `actionNotOffered`. Answer `false` or `{ allowed: false, reason }` for an action that applies but can't run now: it stays shown, off, with its reason. `action.visibleFor(target, { session })` asks it from your code.
- `optimistic` changes every cached copy at once and puts it back on failure. `undo` adds Undo to the success toast.
- `defineBulkAction` runs `each` row by row, `batch` once with every row, or a `request`. Its `success`, `undo` and `onSuccess` get the `BulkResult` (`succeeded`, `failed`). The table then shows "3 done, 2 failed" with the reasons and "Retry failed", and keeps the failed rows selected.
- **A backend that answers each row inside one request** (one transaction, the failures listed) is a `defineBulkAction` with `batch` instead of `each`: `batch: (rows, input, context) => api.closeTickets(rows.map((row) => row.id), context).then((answer) => ({ failed: answer.failed.map(({ id, error }) => ({ row: byId(rows, id), error })) }))`. It's sent once with one idempotency key; rows not in `failed` succeeded, a string `error` is the server's sentence, and the table shows the same "3 done, 2 failed" and "Retry failed".
- **Before the app has resources**, a row action names its row type: `defineAction<Order>()({ id: "orders.refund", run: (row, input) => api.refund(row.id, input) })`, nothing of which runs or ships. A row schema the app already has takes the same place: `defineAction(orderSchema, { … })`, a Zod or any Standard Schema. Neither takes a `request`, a type error: a request goes through a resource's service (its base URL, ids, headers and cache), so write the call in `run` and move the action onto the resource when there is one.
- **A backend with one bulk endpoint** (`POST /api/tickets/bulk-close` with the ids) is a `defineBulkAction` with a `request` whose path doesn't name the record: `request: { path: "bulk-close" }` posts every id once (one row's too), and `success: ({ succeeded }) => words.closed({ count: succeeded.length })` words the toast. An answer shaped `{ succeeded?, failed? }` (each failed `{ row, error }`) says which rows it didn't change; any other answer means every row changed. A path with `{id}` (`{id}/close`) goes once per row instead. That is the one form: never a `defineAction` with the ids in its body. Don't draw a dialog of your own for the count: the confirmation's `msg(…)` gets it.
- **Who may run it, by the record.** `can` gets the person as `user`, typed once the app registers it (`interface Register { user: Me }`), so "only the author" is `can: ({ user, row }) => user?.id === row?.authorId || { allowed: false, reason: words.notYours }`. When the backend already decides it per row, send the answer in the row (`row?.can?.publish`, `references/backend-contract.md`) and return it: `can: ({ row }) => row?.can?.publish`.
- **Icons and keys are typed.** Register the icon type once (`interface Register { icon: ComponentType<SVGProps<SVGSVGElement>> }`, beside `permissions` and `user`) and every `icon` takes it; without it, `icon` is `unknown`. `shortcut` is a `Shortcut`: up to three of `mod`, `ctrl`, `meta`, `alt` and `shift`, then a lower-case key (`"mod+shift+r"`), or two keys (`"g o"`); `"mod+shfit+r"` fails to compile, and `app-sdk check` reports one from JavaScript.
- `invalidates: [customers, ["revenue"]]` refreshes other resources and your own query keys after it runs or is undone, besides its own resource.

## Where they show

```tsx
// admin/orders-actions-screen.tsx
"use client"

import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourcePage } from "@/components/ui/resource-page"

import { cancelOrders, markOrderPaid } from "./actions"
import { refundOrder } from "./refund-order"
import { orders, type Order } from "./resources"

export function OrdersActionsScreen() {
  return (
    <ResourcePage
      resource={orders}
      rowActions={[markOrderPaid, refundOrder, cancelOrders]}
      bulkActions={[markOrderPaid, cancelOrders]}
    />
  )
}

export function MarkPaidButton({ order }: { order: Order }) {
  return <ResourceActionButton action={markOrderPaid} on={order} />
}
```

**A list offers no action you didn't list.** `rowActions` puts them in each row's menu, and `bulkActions` over the selection, with the checkboxes. `ResourceAction.update`, `ResourceAction.remove` and `ResourceAction.history` go in the same lists: `rowActions={[ResourceAction.update, refundOrder]}`, `bulkActions={[markOrderPaid, ResourceAction.remove]}`.

`ResourceActionButton` takes the dialog's own `title`, `description`, `labels: { submit }`, `defaults`, `fields` and `form` when they differ from the action's.

To have the actions on the record page and in the palette everywhere, list them on the resource: `actions: () => [markOrderPaid]`. Keep the actions in the same module as the resource when you do, since the two refer to each other. `orders.actions()` keeps each action's type with no annotation, and every `onSuccess` (`useAction`'s, `runActionNow`'s, a list's, `ActionForm`'s and `ResourceActionButton`'s) gets one `{ action, id, result, is }`: in a list it says which one ran, `if (done.is(markOrderPaid)) done.result` is that action's result. `onError` gets `{ action, id, error }`.

A project that emits declarations (a library, a package of the app's definitions) needs no annotation: they name only `@eskais/app-sdk` and `@eskais/app-sdk/react`. Under `isolatedDeclarations`, which asks every export for its type, write it with the types the package exports, and `actions()` keeps each action's:

```ts
// admin/declared-orders.ts
import { defineAction, type Action } from "@eskais/app-sdk"

import { orders, type Order } from "./resources"

export const archiveOrder: Action<Order, void, { archivedAt: string }> = defineAction<
  Order,
  void,
  { archivedAt: string }
>(orders, {
  id: "orders.archive",
  label: "Archive",
  run: () => Promise.resolve({ archivedAt: new Date().toISOString() }),
})
```

## Status workflows

When a status field has rules (an order goes pending → paid → shipped, and is cancelled with a reason before it ships), declare them once with `defineWorkflow`. Never write the transition table again in `can`s and in `order.status === … && <Button>` checks. Each transition becomes a real `defineAction`, so every place above, the palette and agents get it, refused with the reason.

```ts
// admin/order-workflow.ts
import { defineWorkflow } from "@eskais/app-sdk/features"

import { text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { Permission } from "./permissions"
import { orders, orderStatus } from "./resources"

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
      bulk: true,
      confirm: { title: "Approve it?" },
      success: "Approved.",
    },
    ship: { label: "Ship", from: [paid], to: shipped, success: "On its way." },
    cancel: {
      label: "Cancel",
      from: [pending, paid],
      to: cancelled,
      input: { reason: text({ label: "Reason", required: true, minLength: 3 }) },
      confirm: { tone: Tone.destructive, title: "Cancel this order?" },
      // Spec: whether this order may still be cancelled (a large one needs a call first) is the backend's rule.
      can: ({ has, row }) => has(Permission.ordersCancel) && row?.can?.cancel,
    },
  },
})
```

```tsx
// admin/order-status.tsx
"use client"

import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceStatus, StatusTransitions } from "@/components/ui/resource-status"

import { orderWorkflow } from "./order-workflow"
import { orders, type Order } from "./resources"

export function OrdersWithStatus() {
  return (
    <ResourcePage resource={orders} rowActions={orderWorkflow.all()} bulkActions={[orderWorkflow.actions.approve]} />
  )
}

export function OrderStatusPanel({ order }: { order: Order }) {
  return <ResourceStatus workflow={orderWorkflow} row={order} transitions={StatusTransitions.menu} />
}
```

- The actions are `orders.approve`, `orders.ship` and `orders.cancel`, with their `label` (else "Move to <state>"). Each is allowed only from its `from` states and never out of a `final` one, then its `can({ has, user, row })` decides, as an action's, and every refusal has a reason: "Mark as shipped needs Paid, and this is Pending."
- A transition's `hidden` leaves a field of its `input` out as an action's does, and that field is optional in `run`, in `request`'s `body` and in `useWorkflow`'s `run`. TypeScript reads the names of every `hidden` of the workflow together: in a transition that has one, a field another transition hides under the same name is optional too.
- Without `run`, a transition writes `{ ...input, [field]: to }` with the row's version, idempotently and optimistically. With an endpoint, give the transition `request: { path: "{id}/approve" }`, or the workflow one for all of them, `request: { path: "{id}/status" }`, which gets `{ [field]: to }` and the input. `input` opens a dialog first, and the state changes once it's done. A destructive `confirm` makes the button, the dialog and the agent carry `data-agent-confirm`.
- `orderWorkflow.move` (`orders.setStatus`) takes `{ to, ...input }` and runs whichever allowed transition reaches `to`. Agents and boards use it; `checkMove(row, to, { session })` answers a board's `accepts`.
- Without `transitions` the workflow is free: any state goes to any other, as in a task board.
- `useWorkflow(workflow, row)` gives `{ state, label, tone, steps, run }` for a screen of your own; `ResourceStatus` is the block (`transitions={StatusTransitions.menu}`, or `buttons` and `none`).
- To list the transitions on the resource itself (`actions: () => orderWorkflow.all()`), declare the workflow in the resource's module, after it: the two refer to each other.

## How an action ends

An action says what its end means: `success` words a run that went through, `error` one that failed. The caller writes no handling: the words come with the action, the app decides where they show, and a screen only reacts.

`refundOrder` above says both. Its types come from its declaration: the input from its fields, the result from `request.returns` or from what `run` answers, the keys of `error` from its object.

- `success` is a text (a string, or a sentence of `defineWords`), `false` for no notice, or a function of the result and `{ row, input, navigate, run }` that returns one. A function that returns nothing doesn't compile: say the words or `false`. A bulk action's gets the `BulkResult`, a global one's has no `row`. An action with no `success` shows the app's words (the catalog's `done`, "Done").
- `navigate(to)` goes through the app's router. `run(action, { on, input })` runs another action through its own path: its `can`, its form, its confirmation and an agent's policy.
- `error` is the same over the `AppError`, or an object keyed by HTTP status (`409`) or by the backend's `code` (`overTotal`); the code wins over the status. Each key is a `reason` of `run`'s result (`refundOrder.errors.overTotal`, `refundOrder.errors[409]`). Without a reply for it, the error's own words show: the app's codes and reasons, then the server's sentence, then the catalog's.
- The replies run once per run, also when a second press joins a run already going, and never for `app.as(user).run`, which answers its caller. A reply that throws neither fails the run nor retries it: the app's words show, and development logs the error. A `202` is neither success nor error: it's `pending`. In a form, field errors stay on their fields and aren't repeated as a toast. Undo stays on the success notice.
- **Types.** Leave the type arguments out. With `returns`, the answer is typed and checked: `returns: z.object({ number: z.string() })`. For an answer your project already has a type for, name them, `defineAction<Order, RefundInput, Refund, 409 | "overTotal">(orders, { … })`, with the `error` keys fourth: TypeScript infers none of them once one is given. Never write a guessed type beside the action.
- `request.returns` checks the answer at run time: when the backend changes, the run fails naming the field, where type arguments alone would show `undefined`. The backend did the work by then, so that run is never sent again: it resolves `ActionFailure.unreadable` with "Done, but its answer wasn't understood (refunded)", a warning notice with no retry, and the rows are read again.

**The three levels.** The action says what its end means (`success`, `error`). The app says where it shows and what to say when the action is silent: `defineApp({ feedback: { success: { message, place }, error: { message, place } } })`, both a toast with the catalog's words by default. `place` is a `FeedbackPlace`: `toast`, `page` in the page's `<FeedbackRegion />`, `inline` beside the control (`useAction`'s `errorText`), `dialog` or `silent`. `defineErrors`' reasons and codes take their own `place`, over the app's, and an edit conflict opens its dialog. A screen reacts with `onSuccess({ action, id, result, is })` and `onError({ action, id, error })` on `useAction`, `ActionForm`, `ResourceActionButton` and the lists; the notice stays the action's.

An action of no resource infers its types from `run`, and its `error` keys with them:

```ts
// admin/project-actions.ts
import { defineAction, defineWords, problemDetailError } from "@eskais/app-sdk"

async function approve(projectId: string, signal: AbortSignal) {
  const response = await fetch(`/api/projects/${projectId}/approve`, { method: "POST", signal })
  if (!response.ok) throw await problemDetailError(response)
}

const words = defineWords("approve-project", {
  quota: "The team has no quota left.",
  already: "It's approved already.",
})

export const approveProject = defineAction({
  id: "projects.approve",
  label: "Approve",
  error: { 409: words.quota, alreadyApproved: words.already },
  success: "Approved.",
  run: (input: { projectId: string }, context) => approve(input.projectId, context.signal),
})
```

- Without a resource the action is global: `run(input, context)`, and `can` gets no `row`.
- **Where toasts show.** Render one `<ToastStack />` (from `@/components/ui/toast`) under the `DataLayer`: the blocks (`ResourcePage`, `ResourceActionButton`, the action dialogs) send their toasts there. A hook of your own (`useAction`) sends its toasts to the `DataLayer`'s `notify`; give it `showNotice` from `@/components/ui/resource-actions` (`<DataLayer notify={showNotice}>`) and they join the same stack. Without `notify` they show in the page's `<FeedbackRegion />` (from `@/components/ui/resource-feedback`, in `resource-actions`; `useFeedback()` for one of your own), which also holds the failures whose place is `page`. So: `ToastStack` always, `notify={showNotice}` when you use the hooks, and a `FeedbackRegion` where a page shows its failures.

On the page, the button spreads the hook's `props`, which run it with the `input` given to `useAction` (the one at the press, through the confirmation), and one `FeedbackRegion` at the top shows what failed:

```tsx
// admin/project-card.tsx
"use client"

import { useAction } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"
import { FeedbackRegion } from "@/components/ui/resource-feedback"

import { approveProject } from "./project-actions"

export function ProjectCard({ projectId }: { projectId: string }) {
  const approve = useAction(approveProject, { input: { projectId } })
  return (
    <>
      <FeedbackRegion />
      <Button {...approve.props}>Approve</Button>
    </>
  )
}
```

When the caller does care, `run` resolves with a result it can switch over, and never rejects: `useAction`'s, `useActionDialog`'s, `useBulkAction`'s and `app.as(user).run` alike, one way to tell whether it went through. `reason` is `ActionFailure.denied` (with the `decision`: a `can` that refused, or the server's 403 with its reason), `ActionFailure.pending` (the backend took the call and a person decides it later, its 202; or an agent's step its person hasn't confirmed), `ActionFailure.invalid` (with the field errors by form path in `fields`), one of the keys of the action's `error` (`approveProject.errors[409]`) or `ActionFailure.unexpected`; `value` exists only once `ok`. A `default: return result satisfies never` stops compiling when the action declares an error the switch doesn't cover:

```ts
// admin/approve-words.ts
import { ActionFailure, type ActionFailed } from "@eskais/app-sdk"

import { approveProject } from "./project-actions"

export function nextStep(result: ActionFailed<keyof typeof approveProject.errors>): string {
  switch (result.reason) {
    case approveProject.errors[409]:
      return "Ask for a higher quota."
    case approveProject.errors.alreadyApproved:
      return "Nothing to do."
    case ActionFailure.pending:
      return "Waiting for a manager."
    case ActionFailure.unreadable:
      return "Done; reload to see it."
    case ActionFailure.invalid:
      return Object.values(result.fields).join(" ")
    case ActionFailure.denied:
    case ActionFailure.unexpected:
      return result.message
    default:
      return result satisfies never
  }
}
```

An approval is the backend's: it answers `202 Accepted` with a `reason` ("A manager approves refunds over 500 €"), and the run resolves `pending` with that reason as its `message`, shown as a warning notice, and the audit entry reads "Waiting for approval". The REST services do this themselves. A `run` of your own over a client that sees the 202 throws `new PendingError(reason)` (from `@eskais/app-sdk`) for the same result.

## Running an action from your own component

Use `ResourceActionButton` whenever a button will do. For a control of your own, `useAction` runs the action through the `DataLayer`'s session and error policy, and gives you its `decision` (with the reason when it isn't `allowed`):

```tsx
// admin/mark-paid-menu-item.tsx
"use client"

import { useAction, useLocalized } from "@eskais/app-sdk/react"

import { DropdownMenuItem } from "@/components/ui/dropdown-menu"

import { markOrderPaid } from "./actions"
import type { Order } from "./resources"

export function MarkPaidMenuItem({ order }: { order: Order }) {
  const action = useLocalized(markOrderPaid)
  const markPaid = useAction(markOrderPaid, { on: order })
  return <DropdownMenuItem {...markPaid.props}>{action.label}</DropdownMenuItem>
}
```

- `run(input)` takes the action's input type (none for an action without `input`) and never rejects: it resolves to `{ ok: true, value }`, or to `{ ok: false, reason, message }` with the failure also in `error` and `errorText`, worded in the `DataLayer`'s language. `onClick={() => void markPaid.run()}` needs no `catch`, and `{...markPaid.props}` runs it with `disabled`, `aria-busy` and why it can't run as `title`. The registry's `Button` shows that `title` in a tooltip on hover and keyboard focus and stays focusable while it's off, so a refusal needs no condition of yours; on a control of your own, `title` is its accessible description.
- Without a `DataLayer`, give it the person to act as: `useAction(refund, { on: order, as: app.as(user) })` checks and runs as that user, in the app's language, on the nearest `QueryClient` or its own. Inside one, `as` defaults to its session; a `DataLayer` given no `user` loads it with the app's `me()`.
- In development a press that can't show what it needs says so: an action with `confirm` pressed where no `<NavDialogs />` is rendered throws naming it, and a failure notice with no `notify` and no `<FeedbackRegion />` logs a `console.error`. Pass `notify={showNotice}` or render the region under the `DataLayer`, or read the run's result.
- A double click is one run: while a `block` action runs, the same call (action, rows, input and session) joins it, and any other is refused as `unavailable`, "it's already running". `switch` aborts the first, `queue` waits. A person, an agent and `app.as(user).run` get the same answer.
- `useActionDialog(action, { on, onSuccess })` is for an action inside a dialog of your own: the error stays in the dialog, `run(input)` resolves with the same result and never rejects, and `onSuccess(value, message)` gets the action's `success` words, as `useActionForm`'s does.
- `useBulkAction(action, { selection })` gives `run(on)`, `failed` and `retryFailed()`, each resolving with the result: `value` is the `BulkResult`, its `failed` rows staying selected. `retryFailed()` with nothing failed runs nothing.
- `useActionForm(action, { on, as, ...options })` is the form around an action with `input`: `submit(values)`, `fieldErrors` worded by code, `rootError`, the `message` after success, and a `partial` answer with `retry()`. The `ActionForm` block draws it; see `references/forms-flows-drafts.md`.

## A part's actions: one hook per part

A copied block decides nothing itself. It calls one hook per part, spreads `props` and lays out; the hook holds the checks, the wording, the confirmation, the run, its notice and Undo. A fix to any of them reaches every app with the next package.

| Hook                                                     | Part                     | Items                                                                    |
| -------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------ |
| `useRowActions(resource, row, actions, options)`         | a row's menu or buttons  | open, edit, the app's row actions, history, the destructive ones, remove |
| `useBulkActions(resource, view, rows, actions, options)` | the selection bar        | the app's bulk actions, then remove; off while nothing is selected       |
| `useToolbarActions(resource, actions, options)`          | a resource page's header | create, then the app's global actions                                    |
| `useNoticedAction(action, { on, notify })`               | one action's button      | `run`, `runInDialog` and `announce` over `useAction`, with the notice    |

Each item has `id`, `label`, `decision`, `reason` (why it can't run now), `destructive`, the app's `entry`, `props` for a button (`disabled`, `aria-busy`, `data-agent-confirm`, `onClick`) and `itemProps` for a menu item (`value`, `disabled`, `onSelect`). What can't run now is listed off with its reason; what doesn't apply (an edit on a read-only service, history on a resource without `audit.history`, a handler you didn't pass) isn't listed. An action that runs at once runs on press and `onSelect` returns the run, so a menu waits on it and an agent's press fails with why. One that confirms or takes input becomes `opened`, for the part's dialog; remove is `removal`, the confirmation's words and `confirm()`.

```tsx
// components/ui/order-row-buttons.tsx
"use client"

import type { AnyAction, Resource } from "@eskais/app-sdk"
import { useRowActions } from "@eskais/app-sdk/react"
import { type Notice } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"

const notify = (notice: Notice) => {
  toast[notice.tone](notice.title, notice.description === undefined ? {} : { description: notice.description })
}

/** A row's actions as buttons; what it can't do now is off, with why in the tooltip. */
export function OrderRowButtons<T>({
  resource,
  row,
  actions,
}: {
  resource: Resource<T>
  row: T
  actions: readonly AnyAction[]
}) {
  const menu = useRowActions(resource, row, actions, { onEdit: () => undefined, notify })
  return (
    <div role="group" aria-label={menu.label} className="flex gap-inline">
      {menu.items.map((item) => (
        <Button key={item.id} variant="outline" size="sm" {...item.props}>
          {item.label}
        </Button>
      ))}
    </div>
  )
}
```

`notify` shows a run's `Notice` (`tone`, `title`, `description`, an `action` for Undo or a retry of the failed rows) as the app's toast; without it a run tells nobody. `useActionDialog` gives `props` for the button that opens it, and `useActionForm` `props` for its submit button: off while the checks refuse it, busy while it runs.

### What else a copied block may call

Past the hooks, a block that runs an action it picks at run time (a palette, a notification's action, a workflow step) has two functions from `@eskais/app-sdk/react`, on the same path as `useAction().run`. `runActionNow` resolves the result and never rejects.

| Function                                                          | What it does                                                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `runActionNow(action, { on, client, layer, notify, onSuccess? })` | runs one that takes no input and tells the person how it ended, Undo included; `onSuccess` gets its result |
| `throwIfFailed(result)`                                           | the value, or what failed it thrown: an agent's step fails with why                                        |

```ts
// components/ui/order-step.ts
import { TargetKind, type AnyAction } from "@eskais/app-sdk"
import { runActionNow, throwIfFailed, type Notify } from "@eskais/app-sdk/react"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"

/** Runs a step on a person's press (its notice says how it ended) or an agent's (which fails with why). */
export function useOrderStep(notify: Notify) {
  const layer = useDataLayer()
  const client = useQueryClient()
  return (action: AnyAction, row: unknown) =>
    runActionNow(action, { on: row, client, layer, notify }).then(throwIfFailed)
}
```

### One screen's behaviour

A screen changes how its actions behave without a new action: `confirm`, `undo`, `optimistic` and `success`, each keyed by the action's id or `remove`. Every hook takes them in its options, and `ResourcePage`, `ResourceTable`, `ResourceDetail`, `ResourceRowActions`, `ResourceSelectionBar` and `ResourceActionButton` take them as props and pass them on unchanged.

| Key          | Value                                                             | What changes                                                    |
| ------------ | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| `confirm`    | `false`, or `title`, `description`, `confirmLabel`, `cancelLabel` | `false` runs it on a person's press; words replace the dialog's |
| `success`    | `false`, or a sentence                                            | `false` shows no notice; a sentence replaces the action's       |
| `undo`       | `false`                                                           | the notice offers no Undo                                       |
| `optimistic` | `false`                                                           | the list waits for the server instead of changing first         |

```tsx
// admin/orders-quick-screen.tsx
"use client"

import { ResourcePage } from "@/components/ui/resource-page"

import { markOrderPaid } from "./actions"
import { orders } from "./resources"

export function OrdersQuickScreen() {
  return (
    <ResourcePage
      resource={orders}
      rowActions={[markOrderPaid]}
      confirm={{ remove: { title: "Throw this order away?" } }}
      success={{ "orders.markPaid": "Paid. The customer gets the receipt." }}
      undo={{ "orders.markPaid": false }}
    />
  )
}
```

It changes what a person sees on that screen, never the action: without a confirmation a destructive item carries `data-agent-confirm`, so an agent's step still asks its person, and the action's `can` still decides. An action with `input` keeps its form. `useRowActions` also takes `onRemoved`, called after a removal from either path.

## The error policy

Every resource call, action, poll, lease, job and upload goes through `defineErrors`. Failures classify into a stable `ErrorReason`, never by their message, and the catalog words each reason (`errors.<reason>`).

```ts
// admin/errors.ts
import { defineErrors, ErrorReason, FeedbackPlace, msg } from "@eskais/app-sdk"

export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { place: FeedbackPlace.dialog } },
  codes: { card_declined: { reason: ErrorReason.validation, message: msg("errors.cardDeclined") } },
})
```

Pass it as `<DataLayer errors={errors}>`. The defaults:

- an action's failure and success show as toasts (the app's `feedback` changes it), an edit conflict in a dialog, an abort silently; a read's validation and conflicts inline, the rest as toasts;
- queries retry on network, timeout, rate limit and retryable server errors;
- an expired session waits for `useReauthenticate`'s dialog and runs once more.

A service reports failures by throwing:

- `problemDetailError(response)` reads RFC 9457, Spring and JSON:API errors, with their field errors and `Retry-After`;
- `httpServiceError(status, body)` does the same from a parsed body;
- `new ServiceFailure(error)` carries a `ServiceError` you build.

`useErrorText()` words an `AppError` in your own UI.

A backend's own error codes go in the catalog, never in a hand-written map:

```json
{
  "errors": {
    "codes": {
      "required": "{field} es obligatorio.",
      "unknown_email": "No hay ninguna cuenta con este correo.",
      "precondition_required": "Vuelve a abrir el registro antes de guardarlo."
    }
  }
}
```

- `errors.text(error)` (in the app's language) takes the code's message (`codes` in `defineErrors`, then `errors.codes.<code>`) before the reason's.
- `errors.fieldTexts(error, undefined, label)` gives each field error's message by its form path, `{field}` being the label; `ResourceForm` does this for you.
- A service's `errorFormat` (`ErrorFormat.rest`, `ErrorFormat.spring`, or your own `ErrorParser`) reads the backend's bodies so the codes and fields arrive; see "A real backend" in data-and-services.md. Pass the same one to `createBackendClient`, so an action that calls `backend.put` gets its field errors at their fields too. A body under `error` (`{ error: { code, message, fields } }`) needs none. `defineErrors`' `adapters` never see an HTTP failure: it's a `ServiceError` before they run.

### The server's own message

`errors.text` never shows the transport's text. The server's sentence (a `409` with `{ "detail": "You can't deactivate the last admin." }`) is shown by default wherever it gives one, after your own words for its code or reason and before the catalog's. `messageSource: ErrorMessage.server` puts it before your own words too, and `ErrorMessage.catalog` never shows it, for every error, a reason or a code:

```ts
// admin/server-message-errors.ts
import { defineErrors, ErrorMessage, ErrorReason } from "@eskais/app-sdk"

export const errors = defineErrors({
  reasons: {
    [ErrorReason.conflict]: { messageSource: ErrorMessage.server },
    [ErrorReason.validation]: { messageSource: ErrorMessage.server },
  },
  codes: { stale_row: { messageSource: ErrorMessage.catalog } },
})
```

- `messageSource` on the options (`defineErrors({ messageSource: ErrorMessage.server })`) is the whole policy's.
- The server's message is the body's `detail` (RFC 9457), `message`, or `error.message` in `{ error: { code, message } }`, kept as the error's `serverMessage`. A status line, a network failure, a timeout and a body with only a `title` carry none, so they keep the catalog's words.
- With `server` and no `serverMessage`, `text` falls back to the catalog: the code's message, the reason's, then `errors.<reason>`.
- A code's `messageSource` wins over its reason's, and a reason's over the options'. Put `ErrorReason.server` and `unknown` on the catalog when the backend can answer a crash with a stack trace in `message`.
- A field error follows it too: with `server` on `ErrorReason.validation` (or for every error) each field shows the server's sentence for it, else its code's words. By default its code's words come first.

A backend that answers `{ "error": "The thread is archived." }`, `{ "message": "…" }` or a sentence as plain text is read with no adapter, from a service of App SDK or the raw `{ status, body }` a client of your own throws: the status classifies the error and the sentence is its `serverMessage`. A bare `error` or text that isn't a sentence (`"Conflict"`, an HTML page) is left out.

### Which sentence a field shows

1. What the server said of the field: its code's words in your catalog, else its own message (its message first with `messageSource: ErrorMessage.server`). It stays while the field keeps the value the server refused, also when a later save is stopped in the page by another field.
2. Yours: what the field's `validate` or the definition's `check` answered, or the message of a check in the field's `schema`.
3. Your catalog's for that field, by the form's code: `resources.orders.errors.customer.required`, with `{field}` (a line's has no index: `errors.lines.quantity.min`).
4. The built-in one: `issues.required`.

A validator's own text ("Invalid input: expected string, received undefined") never shows; it reads as "Enter a valid value.". A field that says `required` is checked in the page first, so the server never words an empty one.

### Field errors with values

A backend that sends a field error's values (`{ field: "password", code: "min_length", params: { min: 8 } }`, or `meta`) gets them in the message: `"min_length": "{field} needs at least {min} characters."`. Word a code that reads differently on one field under its resource, `resources.<key>.errors.<field>.<code>` (`"end": { "overlaps": "This booking ends inside {with}." }`); `ResourceForm` and `ActionForm` look there first. Values the server doesn't send come from the screen:

```ts
// admin/booking-errors.ts
import type { AppError, Errors, FieldLabel, Locale } from "@eskais/app-sdk"

export function bookingFieldErrors(
  error: AppError,
  errors: Errors,
  locale: Locale | undefined,
  label: FieldLabel,
  maxDuration: number,
) {
  return errors.fieldTexts(error, locale, label, {
    resource: "bookings",
    values: (path, code) => (path === "duration" && code === "too_long" ? { max: maxDuration } : undefined),
  })
}
```

`ActionForm` and `useActionForm` take the same `values`. For a form of your own, `errors.fieldTexts(error, locale, label, { resource, values })` words every field error by its form path and `errors.text(error, locale)` the rest: never map `error.fields` to messages by hand.

## Retries and idempotency

Writes never retry unless declared. A retried create that isn't keyed creates twice.

| Declare                                                   | Effect                                                                             |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| the resource's `idempotency: { create: Idempotency.key }` | one `Idempotency-Key` per submit, the same on every retry (`restService` sends it) |
| `idempotency: { update: Idempotency.idempotent }`         | the update retries as it is                                                        |
| `defineAction({ idempotency: Idempotency.key })`          | the same for an action; `context.idempotencyKey` reaches `run`                     |

A submit sent again after a failure with the same record and input (a lost answer, then the person presses again) keeps its key, from a dialog, `run`, `mutate` or a resource write; a changed input or a success gets a new one.

## Edit conflicts

With `concurrency: { version: (row) => row.updatedAt }` on the resource:

- updates and deletes send the version (`If-Match` with `restService`, or a body field with `version: bodyVersion()`);
- a newer record on the server rejects them with an `EditConflict`: a 412 (the form reads the record again) or a 409 with the record in `current`;
- `ResourceForm` then opens `ResourceConflictDialog` (keep mine, take theirs, merge), or, with `mode: ConflictMode.alert` in `concurrency` (or `conflict={ConflictMode.alert}`), one alert: "This product was changed by someone else.", with Reload and, with `saveAnyway: true`, Save anyway;
- `resourceHandler` answers 412 on the server.

A versioned write that isn't a form (a status select, a toggle) gets the same alert from `useEditConflict`:

```tsx
// admin/order-status-select.tsx
"use client"

import { useEditConflict, useLocalized } from "@eskais/app-sdk/react"

import { NativeSelect } from "@/components/ui/native-select"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"

import { orders, orderStatus, type Order } from "./resources"

export function OrderStatusSelect({ order }: { order: Order }) {
  const resource = useLocalized(orders)
  const status = useLocalized(orderStatus)
  const conflict = useEditConflict(orders, order.id)
  return (
    <>
      <NativeSelect
        aria-label={resource.fieldLabel("status")}
        value={order.status}
        options={status.options()}
        onValueChange={(value) => {
          const next = status.parse(value)
          if (next) void conflict.save({ status: next })
        }}
      />
      <ResourceConflictAlert resource={orders} conflict={conflict} saveAnyway />
    </>
  )
}
```

- `save(change)` sends the version of the cached record; a newer one is held as `conflict`, and any other failure rejects.
- `reload()` puts the server's record in every cached copy; `saveAnyway()` sends the change again over the new version.
- To change the alert's text ("This order was changed by someone else."), give the resource its `messages: { conflict: (row) => … }`, or pass `title` and `description` to `ResourceConflictAlert`.
- Settings saved as one record with a version take `defineSettings({ version: "version" })`; `NavSettings` shows the same alert (see `references/session-and-app-state.md`).

From your own code:

```ts
// admin/reprice.ts
import { ConflictChoice, isEditConflict, mergeConflict, type CallContext } from "@eskais/app-sdk"

import { orders, type Order } from "./resources"

export async function reprice(order: Order, total: number, context: CallContext) {
  try {
    return await orders.service.update(order.id, { total }, { ...context, version: order.updatedAt })
  } catch (error) {
    if (!isEditConflict<Order>(error)) throw error
    const merged = mergeConflict(error, { total: ConflictChoice.theirs })
    return orders.service.update(order.id, merged, { ...context, version: error.current.updatedAt })
  }
}
```

## Agents

An action an agent calls that can't run throws a tagged refusal error whose `decision` is the `Decision` that refused it (`decisionOf(error)` reads it) (`denied`, or `needs-approval` while its person hasn't confirmed it, with the reason), so the agent's step fails saying why. It never returns `false` silently. The sentence around the reason is the catalog's `refusal` group in the app's language (`refusal.unavailable`: "{action} no está disponible: {reason}." in `es`), and the error holds the parts in fields, `error.refusal` as `{ action, code, reason }`. A block's agent tool:

- runs an action through the group named by its id: `run({ target: { id } | { ids } | "selection", input })`;
- asks a person first when the action carries `data-agent-confirm`.

The row menu, the status menu and the ⌘K palette run actions too. In the menus a refused one is off with its reason, which an agent's press on it fails with, and an agent's press on one that runs waits for the run and fails with why it didn't; in the palette an agent's `run` of a refused one fails with the reason. In the core, `nav.navigate`, `view.setFilter`, `setPage` and `setScope` return the refusal (an `Allowed`) and change nothing.

Keep reasons in the catalog and they reach people and agents alike.
