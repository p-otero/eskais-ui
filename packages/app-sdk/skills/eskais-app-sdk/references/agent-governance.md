# Agents acting for a person: grants, previews, approvals and the audit log

An agent that drives the app works for a signed-in person. Four pieces keep it in bounds, and they compose: the agent's session is the person's narrowed (`session.actAs`), an action can say what it would change (`preview`), some calls wait for a person (`defineApprovals`), and every call is recorded (`defineAudit`).

## The whole setup in one file

```ts
// admin/governance.ts
import {
  ActionTargetKind,
  AgentAccess,
  createSession,
  defineAction,
  defineApprovals,
  defineAudit,
  defineResource,
  isRecord,
  memoryApprovalStore,
  memoryAuditSink,
  memoryService,
  type Session,
} from "@eskais/app-sdk"
import { z } from "zod"

const OrderState = { open: "open", refunded: "refunded" } as const
const order = z.object({ id: z.number(), number: z.string(), total: z.number(), state: z.enum(OrderState) })
type Order = z.infer<typeof order>

const service = memoryService(order, { rows: [{ id: 1, number: "A-1", total: 120, state: OrderState.open }] })
export const orders = defineResource<Order>()({ key: "orders", schema: order, service, title: (row) => row.number })

export const refund = defineAction<Order, { reason: string }, Order>({
  id: "orders.refund",
  label: "Refund",
  resource: orders,
  input: z.object({ reason: z.string() }),
  confirm: { title: "Refund this order?" },
  preview: (target, input) => {
    const rows = target.kind === ActionTargetKind.row ? [target.row] : []
    return Promise.resolve({
      summary: `${String(rows.length)} refund: ${input.reason}`,
      records: rows.map((row) => ({
        id: String(row.id),
        changes: [{ path: "state", before: row.state, after: OrderState.refunded }],
      })),
    })
  },
  run: (target, _input, context) => {
    if (target.kind !== ActionTargetKind.row) throw new TypeError("Refund one order at a time.")
    return service.update(target.row.id, { state: OrderState.refunded }, context)
  },
})

const isManager = (session: Session | undefined) => isRecord(session?.user) && session.user.role === "manager"

export const audit = defineAudit({ sink: memoryAuditSink(), resources: [orders], redact: ["card.number"] })

export const approvals = defineApprovals({
  store: memoryApprovalStore(),
  audit,
  rules: [
    {
      actions: [refund],
      when: ({ agent, rows }) => agent || rows.some((row) => isRecord(row) && Number(row.total) > 500),
      approvers: (session) => isManager(session) || { allowed: false, reason: "a manager approves refunds" },
      reason: "Refunds by an agent or over 500 need a manager",
    },
  ],
})

const person = createSession({ user: { id: "ana", name: "Ana Ruiz", role: "clerk" }, can: () => true })
export const readOnly = person.actAs?.({ id: "assistant", name: "Assistant" }, { permissions: AgentAccess.readOnly })
export const refunds = person.actAs?.({ id: "assistant", name: "Assistant" }, { permissions: [refund.id] })
```

## Narrow the agent: `session.actAs`

- The agent's `can` asks the person's first, then the grant: it never gets more than the person. `AgentAccess.readOnly` allows `list`, `get`, `history` and `export`; a list allows those uses; `{ readOnly: true, allow: [...] }` combines them. No `permissions` keeps the person's.
- Refusals say the grant is why, in the app's language: "Assistant acts for you read-only", "Assistant wasn't granted orders.remove for you".
- `session.actors` is the chain, agent first. `actAs` on an agent's session narrows again.
- In React, give the `DataLayer` `agent={{ id: "assistant", name: "Assistant", permissions: AgentAccess.readOnly }}`. Every agent tool of the registry runs as that agent: a table's, form's, board's and record's, an action's `run` and the palette's. Its refusals, approvals and audit entries name it. `useAgentSession()` gives the same session to your own agent tools. An agent that presses a visible button acts as the person: what needs their say-so carries `data-agent-confirm`.
- On the server, build the agent's session in the handler's `session` option from its token: `permissions.session({ user, claims }).actAs(agent, { permissions })`.

## Say what it would change: `preview`

- `preview` returns `{ summary, records }`; each record's `changes` are `{ path, before, after }`, worded with the resource's labels. It must not write anything.
- `ResourceActionButton` shows it in the confirm step. An agent calls the action group's `preview({ target: { id }, input })` and reads `preview` from its snapshot. `useActionPreview(action, target, input)` reads it under your own markup; `actionHandler` answers `{ preview: true }`.
- `action.preview` checks the session like a run. An action without `preview` refuses with "it has no preview".

## Wait for a person: `defineApprovals`

- Give it to the `DataLayer` (`approvals={approvals}`). A covered call stores a pending approval with its preview and fails with an `ApprovalRefusedError`: "orders.refund isn't available: it's waiting for a person's approval.", `because: RefusalCause.approvalPending`. A backend that holds a write for approval answers 202 with that refusal as JSON, and `restService` throws the same error. Don't retry it: tell the person it waits.
- A person approves in `ResourceApprovals` (registry item `resource-approvals`) or with `useApprovalDecision().approve(approval)`. Approving runs the call once, even if two people approve at once; the requester's next identical call gets that result. A rejection comes back as a refusal with the person's note. Pending approvals expire (`expiresIn`, a day by default). A run that fails after it was approved shows its reason in the list.
- Approving checks again before it runs: the call is the one the person read, its records haven't changed since, and whoever asked may still do it under their session as it is now, with the agent's grant as it is now. One that fails doesn't run and expires. When your store outlives the page, give `requesterSession: (approval) => …` so that session can be asked; without it the call is refused.
- Nobody approves a call of their own unless the rule says `selfApproval: true`.
- Only a person decides; `approvers` decides which. Approve carries `data-agent-confirm`, so an agent presses it only with its person's say-so.
- `memoryApprovalStore()` is the default store, for one page or a demo. Implement `ApprovalStore` to keep them elsewhere: `transition(id, from, next)` must be a compare-and-set, so a call runs once.
- When the backend keeps the approvals, `restApprovals("/api/approvals")` talks to the routes the OpenAPI contract describes (`app-sdk openapi`): it lists them, and the backend decides and runs. The `DataLayer` needs no `approvals` then, and `<ResourceApprovals source={…} />` reads it.

## Record everything: `defineAudit`

- An entry has who (`actors`, the agent then the person), the tenant, the resource and operation, the ids, the input with password fields and `redact` paths as `"[redacted]"`, the outcome (`AuditOutcome`) and its reason, and the approval's id.
- The `DataLayer`'s `audit` records its writes and actions on its own; `audited(audit, entry, run)` records anything else.
- A sink needs `append`; with `list` the log can be read back. `restAuditSink("/api/audit")` posts to your backend. Keep the real log on the server: entries from the browser are a convenience, not evidence.
- `ResourceAuditLog` (registry item `resource-audit-log`) shows the log with outcome and people-or-agents filters and a search; `useAuditLog(audit, filters)` reads it under your own markup.

## Test it

- `session.actAs(agent, { permissions })` with `createSession` is enough to unit-test a grant: assert the refusal's reason.
- For approvals, run the call as the agent, expect `isApprovalRefusal(error)`, decide as a person, and assert the call ran once.
- In the UI, `createAgent({ allow })` refuses Approve until `allow` returns true; Reject needs no say-so.
