# Actions and errors

An action is anything people or agents do to records beyond create, update and delete: mark an order paid, block a customer, issue an invoice. One `defineAction` gives you:

- the row menu entry and the bulk bar's button;
- the palette command and the record page's button;
- the confirmation, the input form, the toasts and Undo;
- the agent's tool.

Never write a button with its own `onClick` → `fetch` → `toast` for this.

## Defining actions

```ts
// admin/actions.ts
import {
  ActionScope,
  ActionTargetKind,
  defineAction,
  defineBulkAction,
  Idempotency,
  msg,
  type ActionTarget,
  type CallContext,
} from "@eskais/app-sdk"
import { z } from "zod"

import { Tone } from "@/lib/tone"

import { customers, orders } from "./resources"
import { CustomerStatus, OrderStatus, type Customer, type Order } from "./schemas"

const rowsOf = <T>(target: ActionTarget<T>): readonly T[] =>
  target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []

const setStatus = (target: ActionTarget<Order>, status: Order["status"], context: CallContext) =>
  Promise.all(rowsOf(target).map((row) => orders.service.update(row.id, { status }, context)))

export const markOrderPaid = defineAction<Order>({
  id: "orders.markPaid",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  can: (row) =>
    row === undefined || row.status === OrderStatus.pending || { allowed: false, reason: msg("orders.onlyPending") },
  run: async (target, _input, context) => {
    await setStatus(target, OrderStatus.paid, context)
  },
  optimistic: (row) => ({ ...row, status: OrderStatus.paid }),
  undo: async (target, _result, context) => {
    await setStatus(target, OrderStatus.pending, context)
  },
  success: msg("orders.markedPaid"),
  idempotency: Idempotency.idempotent,
  shortcut: "p",
})

const blockInput = z.object({ reason: z.string().min(3) })

export const blockCustomer = defineAction<Customer, z.infer<typeof blockInput>>({
  id: "customers.block",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  input: blockInput,
  confirm: {
    tone: Tone.destructive,
    title: msg("customers.blockTitle"),
    description: msg("customers.blockDescription"),
  },
  can: (row) =>
    row?.status === CustomerStatus.blocked ? { allowed: false, reason: msg("customers.alreadyBlocked") } : true,
  request: { path: "block" },
  optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
  success: msg("customers.blocked"),
})

export const cancelOrders = defineBulkAction<Order>({
  id: "orders.cancel",
  resource: orders,
  idempotency: Idempotency.idempotent,
  confirm: { tone: Tone.destructive, title: msg("orders.cancelTitle") },
  can: (row) => (row?.status === OrderStatus.shipped ? { allowed: false, reason: msg("orders.alreadyShipped") } : true),
  each: (row, _input, context) => orders.service.update(row.id, { status: OrderStatus.cancelled }, context),
  parallel: 4,
})
```

**One endpoint of the backend is a `request`, not a `run`.** `POST /orders/{id}/approve` is:

```ts
// admin/approve-order.ts
import { defineAction } from "@eskais/app-sdk"

import { orders } from "./resources"

export const approveOrder = defineAction({
  id: "orders.approve",
  resource: orders,
  request: { path: "{id}/approve" },
})
```

- It goes through the resource's service: its headers, tenant, version, retries and errors. Never make a second service, or call `fetch` or a client in `run`, for that.
- `path` goes after the service's base. `{id}` is the record's; another `{name}` comes from the input (and leaves the body) or the row. `method` is `POST` by default.
- The body is the input, over the fixed values of `body: { approved: true }`; without either it sends none. A path without `{id}` (`customers.block` above) gets the `ids` of the rows too. `body: (input, { row, ids }) => …` writes the whole of it.
- When it answers the record, the cache takes it and nothing reads it again. When it answers something else, say so with `returns: z.object({ assigned: z.number() })`: it's checked, and it's what `success` gets.
- `{id}` runs on one row; for a selection, `defineBulkAction` sends it for each.
- `app-sdk openapi` describes it at its path, and `app-sdk check` fails on a `{name}` nothing fills. In tests and prototypes, `memoryService(schema, { requests: { "{id}/approve": () => ({ status: "paid" }) } })` answers it.

The rest of the options:

- `id` is stable: it's the agent's tool name, and `label` defaults to the catalog's `resources.<resource>.actions.<id past the key>` (`resources.orders.actions.markPaid`).
- `scope`: `ActionScope.row` (the default with a `resource`), `bulk` or `global`.
- `run(target, input, context)` gets an `ActionTarget`:
  - `ActionTargetKind.none`;
  - one `row`;
  - the selected `rows`;
  - a `query` when the person selected every matching row.

  Pass `context` (signal, session, idempotency key) to the service.

- `input` is a Standard Schema. The blocks draw a form for it, and agents pass it as `input`. `defaults: (row) => ({ budget: row?.budget })` is what the form opens with.
- `confirm: { tone: Tone.destructive }` makes it a red button that carries `data-agent-confirm`. `confirmLabel` and `cancelLabel` name its buttons ("Cancel order", "Keep order"; the catalog's `cancel` by default). A `msg(…)` in its `title`, `description`, `confirmLabel` or `cancelLabel` gets `{ count }`, the number of rows it runs on: "Close {count, plural, one {# ticket} other {# tickets}}?" (`action.confirmFor(target)` words it from your own code).
- `can(row, session)` runs after the session's permission (`requires: Op.approve` names an operation, otherwise the action's id is asked) and after `capabilities`. The first refusal's reason turns the control off and fails an agent's step.
- **A label that depends on the row.** `label`, and a `confirm`'s `title`, `description` and `confirmLabel`, may be a function of the row: `label: (row) => (row?.active ? msg("members.deactivate") : msg("members.activate"))`. Menus, inline buttons and the record page word it per row (`action.labelFor(row)`); a bulk or global target passes `undefined`, so read it with `?.`.
- **An action that doesn't apply to a row** takes `visible: (row, session) => boolean`: where it's false it isn't shown at all, and an agent's call on that row is refused with the catalog's `actionNotOffered`. Keep `can` for an action that applies but can't run now: it stays shown, off, with its reason. `action.visibleFor(target, { session })` asks it from your code.
- `fields` declares what its input form shows that the schema can't (options, a record chosen by name with `resource: () => users`, a masked input, a transient repeat): see `references/forms-flows-drafts.md`.
- `optimistic` changes every cached copy at once and puts it back on failure. `undo` adds Undo to the success toast.
- `defineBulkAction` runs `each` row by row. The table then shows "3 done, 2 failed" with the reasons and "Retry failed", and keeps the failed rows selected.
- **A backend with one bulk endpoint** (`POST /api/tickets/bulk-close` with the ids, answering `{ closed }`) is a `defineAction` with `scope: [ActionScope.bulk]`: `request: { path: "bulk-close", returns: z.object({ closed: z.number() }) }` posts them once, and `success: (result) => msg("tickets.closed", { count: result.closed })` words the toast. Don't draw a dialog of your own for the count: the confirmation's `msg(…)` gets it.
- **Who may run it, by the record.** `can` gets the session as its second argument, so "only the author" is `can: (row, session) => (isRecord(session?.user) && session.user.id === row?.authorId) || { allowed: false, reason: msg("posts.notYours") }`. A rule every block asks belongs in `definePermissions` instead (`references/permissions-and-nav.md`, "Ownership").

## Where they show

```tsx
// admin/orders-screen.tsx
"use client"

import { ActionTargetKind } from "@eskais/app-sdk"

import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourcePage } from "@/components/ui/resource-page"

import { cancelOrders, markOrderPaid } from "./actions"
import { orders } from "./resources"
import type { Order } from "./schemas"

export function OrdersScreen() {
  return (
    <ResourcePage
      resource={orders}
      rowActions={[markOrderPaid, cancelOrders]}
      bulkActions={[markOrderPaid, cancelOrders]}
    />
  )
}

export function MarkPaidButton({ order }: { order: Order }) {
  return <ResourceActionButton action={markOrderPaid} target={{ kind: ActionTargetKind.row, row: order }} />
}
```

`ResourceActionButton` takes the dialog's own `title`, `description`, `labels: { submit }`, `defaults`, `fields` and `form` when they differ from the action's.

To have the actions on the record page and in the palette everywhere, list them on the resource: `actions: (): readonly unknown[] => [markOrderPaid]`. Keep the actions in the same module as the resource when you do, since the two refer to each other.

## Status workflows

When a status field has rules (an order goes pending → paid → shipped, and is cancelled with a reason before it ships), declare them once with `defineWorkflow`. Never write the transition table again in `can`s and in `order.status === … && <Button>` checks. Each transition becomes a real `defineAction`, so every place above, the palette and agents get it, refused with the reason.

```ts
// admin/order-workflow.ts
import { ActionScope, defineWorkflow, msg } from "@eskais/app-sdk"
import { z } from "zod"

import { Tone } from "@/lib/tone"

import { Op } from "./permissions"
import { orders } from "./resources"
import { OrderStatus } from "./schemas"
import { orderStatus } from "./values"

export const orderWorkflow = defineWorkflow({
  resource: orders,
  field: "status",
  states: orderStatus,
  final: [OrderStatus.shipped, OrderStatus.cancelled],
  transitions: {
    approve: {
      from: [OrderStatus.pending],
      to: OrderStatus.paid,
      requires: Op.approve,
      scope: [ActionScope.row, ActionScope.bulk],
      confirm: { title: msg("orders.approveTitle") },
      success: msg("orders.approved"),
    },
    ship: { from: [OrderStatus.paid], to: OrderStatus.shipped, requires: Op.write, success: msg("orders.shipped") },
    cancel: {
      from: [OrderStatus.pending, OrderStatus.paid],
      to: OrderStatus.cancelled,
      requires: Op.write,
      input: z.object({ reason: z.string().trim().min(3) }),
      confirm: { tone: Tone.destructive, title: msg("orders.cancelTitle") },
      when: (row) => row.total < 10_000 || { allowed: false, reason: msg("orders.callTheCustomer") },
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
import { orders } from "./resources"
import type { Order } from "./schemas"

export function OrdersWithStatus() {
  return (
    <ResourcePage resource={orders} rowActions={orderWorkflow.all()} bulkActions={[orderWorkflow.actions.approve]} />
  )
}

export function OrderStatusPanel({ order }: { order: Order }) {
  return <ResourceStatus workflow={orderWorkflow} row={order} transitions={StatusTransitions.menu} />
}
```

- The actions are `orders.approve`, `orders.ship` and `orders.cancel`, labelled `resources.orders.actions.<name>` (else "Move to <state>"). Each is allowed only from its `from` states and never out of a `final` one, then the session's `requires` (the action's id without it), `when(row, session)` and `capabilities` decide, and every refusal has a reason: "Mark as shipped needs Paid, and this is Pending."
- Without `run`, a transition writes `{ ...input, [field]: to }` with the row's version, idempotently and optimistically. With an endpoint, give the transition `request: { path: "{id}/approve" }`, or the workflow one for all of them, `request: { path: "{id}/status" }`, which gets `{ [field]: to }` and the input. `input` opens a dialog first (fields labelled `resources.<key>.fields.<name>`, the rest in `fields` and `defaults`), and the state changes once it's done. A destructive `confirm` makes the button, the dialog and the agent carry `data-agent-confirm`.
- `orderWorkflow.move` (`orders.setStatus`) takes `{ to, ...input }` and runs whichever allowed transition reaches `to`. Agents and boards use it; `checkMove(row, to, { session })` answers a board's `accepts`.
- Without `transitions` the workflow is free: any state goes to any other, as in a task board.
- `useWorkflow(workflow, row)` gives `{ state, label, tone, steps, run }` for a screen of your own; `ResourceStatus` is the block (`transitions={StatusTransitions.menu}`, or `buttons` and `none`).
- To list the transitions on the resource itself (`actions: () => orderWorkflow.all()`), declare the workflow in the resource's module, after it: the two refer to each other.

## Running an action from your own component

Use `ResourceActionButton` whenever a button will do. For a control of your own, `useAction` runs the action through the `DataLayer`'s session and error policy, and gives you `allowed` with its reason:

```tsx
// admin/mark-paid-menu-item.tsx
"use client"

import { ActionTargetKind, isRefusal } from "@eskais/app-sdk"
import { useAction, useLocalized } from "@eskais/app-sdk/react"

import { DropdownMenuItem } from "@/components/ui/dropdown-menu"

import { markOrderPaid } from "./actions"
import type { Order } from "./schemas"

export function MarkPaidMenuItem({ order }: { order: Order }) {
  const action = useLocalized(markOrderPaid)
  const markPaid = useAction(markOrderPaid, { kind: ActionTargetKind.row, row: order })
  return (
    <DropdownMenuItem
      disabled={markPaid.allowed !== true || markPaid.isPending}
      title={isRefusal(markPaid.allowed) ? markPaid.allowed.reason : undefined}
      onClick={() => void markPaid.run().catch(() => undefined)}
    >
      {action.label}
    </DropdownMenuItem>
  )
}
```

- `run()` rejects with a `forbidden` failure when refused, and with the classified error when it fails. Either way the state keeps `error` and `errorText`, worded in the `DataLayer`'s language.
- `useActionDialog(action, target?, { onSuccess })` is for an action inside a dialog of your own: the error stays in the dialog, `submit(input)` never rejects, and `onSuccess(result, message)` gets the action's `success` message, as `useActionForm`'s does.
- `useBulkAction(action, { selection })` gives `run(target)`, `failed` and `retryFailed()`.
- `useActionForm(action, target, options)` is the form around an action with `input`: `submit(values)`, `fieldErrors` worded by code, `rootError`, the `message` after success, and a `partial` answer with `retry()`. The `ActionForm` block draws it; see `references/forms-flows-drafts.md`.

## The error policy

Every resource call, action, poll, lease, job and upload goes through `defineErrors`. Failures classify into a stable `ErrorReason`, never by their message, and the catalog words each reason (`errors.<reason>`).

```ts
// admin/errors.ts
import { defineErrors, ErrorReason, Feedback, msg } from "@eskais/app-sdk"

export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  codes: { card_declined: { reason: ErrorReason.validation, message: msg("errors.cardDeclined") } },
  mutations: { success: Feedback.toast },
})
```

Pass it as `<DataLayer errors={errors}>`. The defaults:

- validation and conflicts show inline, an edit conflict in a dialog, an abort silently, and the rest as toasts;
- a write's success is a toast;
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
- A service's `errorFormat` (`ErrorFormat.rest`, `ErrorFormat.spring`) reads the backend's bodies so the codes and fields arrive; see "A real backend" in data-and-services.md.

### The server's own message

`errors.text` never shows the transport's text by default. A backend that writes its business errors for people (a `409` with `{ "detail": "You can't deactivate the last admin." }`) opts in with `messageSource: ErrorMessage.server`, for every error, a reason or a code:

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

- The server's message is the body's `detail` (RFC 9457), `message`, or `error.message` in `{ error: { code, message } }`, kept as the error's `serverMessage`. A status line, a network failure, a timeout and a body with only a `title` carry none, so they keep the catalog's words.
- With `server` and no `serverMessage`, `text` falls back to the catalog: the code's message, the reason's, then `errors.<reason>`.
- A code's `messageSource` wins over its reason's, and a reason's over the options'. Keep `server` and `unknown` on the catalog when the backend can answer a crash with a stack trace in `message`.
- A field error follows it too: with `server` on `ErrorReason.validation` (or for every error) each field shows the server's sentence for it, else its code's words. By default its code's words come first.

### Which sentence a field shows

1. What the server said of the field: its code's words in your catalog, else its own message (its message first with `messageSource: ErrorMessage.server`). It stays while the field keeps the value the server refused, also when a later save is stopped in the page by another field.
2. The sentence the schema's author wrote: `z.string().min(1, "Choose a customer.")`. In Zod, a message on the type (`z.string("Choose a customer.").min(3)`) also covers the checks after it that have none; give each check its own.
3. Your catalog's for that field, by the form's code: `resources.orders.errors.customer.required`, with `{field}` (a line's has no index: `errors.lines.quantity.min`). This one is worded per language, so prefer it to 2 in an app with several.
4. The built-in one: `issues.required`.

A validator's own text ("Invalid input: expected string, received undefined") never shows; it reads as "Enter a valid value.". The schema runs first, so the server only words an empty field if the create schema lets it through (`z.string()`, not `.min(1)`); don't loosen it only for the sentence, word it with 2 or 3.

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

`ActionForm` and `useActionForm` take the same `values`. `formErrorTexts(error, errors, { locale, label, resource, values })` gives `{ fields, root }` for a form of your own: never map `error.fields` to messages by hand.

## Retries and idempotency

Writes never retry unless declared. A retried create that isn't keyed creates twice.

| Declare                                                        | Effect                                                                             |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `defineResource({ idempotency: { create: Idempotency.key } })` | one `Idempotency-Key` per submit, the same on every retry (`restService` sends it) |
| `idempotency: { update: Idempotency.idempotent }`              | the update retries as it is                                                        |
| `defineAction({ idempotency: Idempotency.key })`               | the same for an action; `context.idempotencyKey` reaches `run`                     |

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

import { FormStage } from "@eskais/app-sdk"
import { useEditConflict, useLocalized } from "@eskais/app-sdk/react"

import { NativeSelect } from "@/components/ui/native-select"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"

import { orders } from "./resources"
import { OrderStatus, type Order } from "./schemas"

const statuses = Object.values(OrderStatus)

export function OrderStatusSelect({ order }: { order: Order }) {
  const resource = useLocalized(orders)
  const conflict = useEditConflict(orders, order.id)
  const field = resource.fields(FormStage.edit).find((entry) => entry.key === "status")
  const options = field?.options === undefined || typeof field.options === "function" ? [] : field.options
  return (
    <>
      <NativeSelect
        aria-label={field?.label ?? "status"}
        value={order.status}
        options={options}
        onValueChange={(value) => {
          const status = statuses.find((entry) => entry === value)
          if (status) void conflict.save({ status })
        }}
      />
      <ResourceConflictAlert resource={orders} conflict={conflict} saveAnyway />
    </>
  )
}
```

- `save(change)` sends the version of the cached record; a newer one is held as `conflict`, and any other failure rejects.
- `reload()` puts the server's record in every cached copy; `saveAnyway()` sends the change again over the new version.
- To change the alert's text ("This order was changed by someone else."), set `resources.orders.editConflict.changed` and `changedDescription` in the catalog, or pass `title` and `description` to `ResourceConflictAlert`.
- Settings saved as one record with a version take `defineSettings({ version: "version" })`; `NavSettings` shows the same alert (see `references/session-and-app-state.md`).

From your own code:

```ts
// admin/reprice.ts
import { ConflictChoice, isEditConflict, mergeConflict, type CallContext } from "@eskais/app-sdk"

import { orders } from "./resources"
import type { Order } from "./schemas"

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

An action an agent calls that can't run throws an `AppActionRefusedError` with the reason, so the agent's step fails saying why. It never returns `false` silently. The sentence around the reason is the catalog's `refusal` group in the app's language (`refusal.unavailable`: "{action} no está disponible: {reason}." in `es`), and the error holds the parts in fields, `error.refusal` as `{ action, code, reason }`. Your own `unavailableError(action, why)` and `refusedError(action, why)` word the same way; pass the layer's `labels.refusal` last to follow labels the `DataLayer` overrides. A block's agent tool:

- runs an action through the group named by its id: `run({ target: { id } | { ids } | "selection", input })`;
- asks a person first when the action carries `data-agent-confirm`.

The row menu, the status menu and the ⌘K palette run actions too. In the menus a refused one is off with its reason, which an agent's press on it fails with, and an agent's press on one that runs waits for the run and fails with why it didn't; in the palette an agent's `run` of a refused one fails with the reason. In the core, `nav.navigate`, `view.setFilter`, `setPage` and `setScope` return the refusal (an `Allowed`) and change nothing.

Keep reasons in the catalog and they reach people and agents alike.
