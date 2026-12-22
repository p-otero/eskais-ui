# Agents acting for a person: grants, pending calls and the audit log

An agent that drives the app works for a signed-in person. Four pieces keep it in bounds, and they compose: the agent acts as its person, narrowed (`app.as(user, { agent })`), a step that confirms waits for its person, the backend can hold a call for someone else's yes (a 202, `pending`), and every call is recorded (`defineAudit`).

## The whole setup in one file

```ts
// admin/governance.ts
import {
  AgentAccess,
  defineAction,
  defineApp,
  defineResource,
  defineValues,
  memoryService,
  MoneyUnits,
} from "@eskais/app-sdk"
import { defineAudit, memoryAuditSink } from "@eskais/app-sdk/history"

import { choice, money, number, text } from "@/components/ui/fields"

export const Permission = { ordersRefund: "orders.refund" } as const

const orderState = defineValues({ open: "Open", refunded: "Refunded" })

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService({
    rows: [{ id: 1, number: "A-1", total: 120, state: orderState.values.open }],
  }),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Order" }),
    total: money({ label: "Total" }),
    state: choice(orderState, { label: "State" }),
  },
})

export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: { reason: text({ label: "Reason", required: true }) },
  confirm: { title: "Refund this order?" },
  can: ({ has }) => has(Permission.ordersRefund),
  run: (row, _input, context) => orders.service.update(row.id, { state: orderState.values.refunded }, context),
})

type User = { id: string; name: string; permissions: readonly string[] }

export const audit = defineAudit({ sink: memoryAuditSink(), resources: [orders], redact: ["card.number"] })

export const app = defineApp({
  resources: [orders],
  actions: [refund],
  permissions: Permission,
  audit,
  money: { currency: "EUR", units: MoneyUnits.major },
})

const ana: User = { id: "ana", name: "Ana Ruiz", permissions: [Permission.ordersRefund] }
export const readOnly = app.as(ana, { agent: { id: "assistant", name: "Assistant", grant: AgentAccess.readOnly } })
export const refunds = app.as(ana, { agent: { id: "assistant", name: "Assistant", grant: [refund.id] } })
```

## Narrow the agent: `app.as(user, { agent })`

- The agent's checks ask the person's first, then the grant: it never gets more than the person. `AgentAccess.readOnly` allows `list`, `get`, `history` and `export`; a list allows those uses; `{ readOnly: true, allow: [...] }` combines them. No `grant` keeps the person's. What only a person may do is held by the grant, or by the backend, which sees the agent on the call.
- Refusals say the grant is why, in the app's language: "Assistant acts for you read-only", "Assistant wasn't granted orders.remove for you".
- `session.actors` is the chain, agent first. `actAs(agent, { permissions })` on any session narrows it the same way, and on an agent's session narrows again.
- In React, give the `DataLayer` `agent={{ id: "assistant", name: "Assistant", permissions: AgentAccess.readOnly }}`. Every agent tool of the registry runs as that agent: a table's, form's, board's and record's, an action's `run` and the palette's. Its refusals and audit entries name it. `useAgentSession()` gives the same session to your own agent tools. An agent that presses a visible button acts as the person: what needs their say-so carries `data-agent-confirm`.
- On the server, act as the agent in the handler's `session` option, from its token: `app.as(user, { agent: { id, name, grant } })`.

## The app's logic as tools: `appTools`

UI SDK's tools act on what's on the screen. `appTools` gives the browser's agent the app's operations, under the checks a person meets, with no screen: what exists, what it may do to order 7 and why not.

```ts
// app/agent-tools.ts
import { appTools, defineApp } from "@eskais/app-sdk"
import { createAgent, registerTools } from "@ui-sdk/react/agent"

type User = { id: string }

const app = defineApp<User>()
const agent = createAgent()
const allow = (step: { confirm?: string }) => (step.confirm === undefined ? true : window.confirm(step.confirm))

export function registerAgent(user: User) {
  registerTools(agent, { allow })
  return appTools(app.as(user, { agent: { id: "assistant", name: "Assistant" } }), { allow }).register()
}
```

| Tool           | Takes                          | Answers                                                                               |
| -------------- | ------------------------------ | ------------------------------------------------------------------------------------- |
| `app_describe` | `resource`, `on` (ids), `text` | the operations (`orders.refund`, `orders.update`) and, with `on`, each one's decision |
| `app_run`      | `{ id, on, input }`            | `{ ok: true, result }`, or `{ ok: false, decision }` with the reason or what's needed |

One `allow` decides both sets of tools. A step whose action asks (`agent: AgentPolicy.ask`, or a `confirm` with no `agent`) asks it with `confirm` set; without `allow` the step answers `needs-approval`. An action with `agent: AgentPolicy.never` is in neither tool, and a run as an agent is refused; the dialogs it opens for a person (its form, its confirmation, a bulk run's, the one a reply's `run` opens) carry `data-agent-hidden`, so an agent neither reads nor fills them. `me.describe({ on, text })` is the same list, for your own code.

## Wait for a person

Two kinds of waiting, and neither is decided by rules in the app:

- **The agent's own person.** A step whose action asks (`agent: AgentPolicy.ask`, or a `confirm` with no `agent`) carries `data-agent-confirm`, and the agent asks its person through the bridge's `allow` before it runs. Without a yes the step answers `needs-approval` and nothing runs; `run` resolves `{ ok: false, reason: ActionFailure.pending }`.
- **Someone else, decided by the backend.** The backend keeps who approves what: it takes the call and answers `202 Accepted` with `{ reason }` ("A manager approves refunds over 500 €"). The REST services turn that into a `pending` result whose `message` is the reason, the blocks' toast shows it, and an agent's step reports it. A `run` of your own throws `new PendingError(reason)` for a 202 it sees. Don't retry a pending call: tell the person it waits.

The backend lists, decides and runs what it holds, with its own screen or one of yours over its endpoints; when it ran, the next read shows the change.

## Record everything: `defineAudit`

- An entry has who (`actors`, the agent then the person), the tenant, the resource and operation, the ids, the input with password fields and `redact` paths as `"[redacted]"`, the outcome (`AuditOutcome`: `done`, `refused`, `failed`, `pending` for a 202, `rejected` when a person said no to an agent's step) and its reason.
- The app's `audit` (`defineApp({ audit })`, which the `DataLayer` takes unless given its own) records its writes and actions on its own; `audited(audit, entry, run)` records anything else.
- A sink needs `append`; with `list` the log can be read back. `restAuditSink("/api/audit")` posts to your backend. Keep the real log on the server: entries from the browser are a convenience, not evidence.
- `ResourceAuditLog` (registry item `resource-audit-log`) shows the log with outcome and people-or-agents filters and a search; `useAuditLog(audit, filters)` reads it under your own markup.

## Test it

- `app.as(user, { agent: { id, name, grant } }).check(…)` is enough to unit-test a grant: assert the decision's reason.
- For a call the backend holds, answer 202 with `{ reason }` from the test's service (or throw `new PendingError(reason)` from a `run`), and expect the result's `reason` to be `ActionFailure.pending` with that `message`.
- In the UI, `createAgent({ allow })` refuses a step that confirms until `allow` returns true.
