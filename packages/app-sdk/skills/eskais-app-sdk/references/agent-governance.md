# Agents acting for a person: grants, previews, approvals and the audit log

An agent that drives the app works for a signed-in person. Four pieces keep it in bounds, and they compose: the agent's session is the person's narrowed (`session.actAs`), an action can say what it would change (`preview`), some calls wait for a person (`defineApproval`), and every call is recorded (`defineAudit`).

## Narrow the agent: `session.actAs`

```ts
import { AgentAccess, ResourceAction } from "@eskais/app-sdk"

const readOnly = session.actAs({ id: "assistant", name: "Assistant" }, { permissions: AgentAccess.readOnly })
const refunds = session.actAs(
  { id: "assistant", name: "Assistant" },
  { permissions: [refund.id, ResourceAction.update] },
)
```

- The agent's `can` asks the person's first, then the grant: it never gets more than the person. `AgentAccess.readOnly` allows `list`, `get`, `history` and `export`; a list allows those uses; `{ readOnly: true, allow: [...] }` combines them. No `permissions` keeps the person's.
- Refusals say the grant is why, in the app's language: "Assistant acts for you read-only", "Assistant wasn't granted orders.remove for you".
- `session.actors` is the chain, agent first. `actAs` on an agent's session narrows again.
- In React, give the `DataLayer` `agent={{ id: "assistant", name: "Assistant", permissions: AgentAccess.readOnly }}`. The registry's agent groups (`ResourceActionAgent` inside `ResourceTable` and `ResourceDetail`) run as that agent; `useAgentSession()` gives the same session to your own agent tools.
- On the server, build the agent's session in the handler's `session` option from its token: `permissions.session({ user, claims }).actAs(agent, { permissions })`.

## Say what it would change: `preview`

```ts
export const refund = defineAction<Order, { reason: string }, Order>({
  id: "orders.refund",
  resource: orders,
  input: z.object({ reason: z.string() }),
  confirm: { title: "Refund this order?" },
  preview: (target, input) => {
    const rows = target.kind === ActionTargetKind.row ? [target.row] : []
    return Promise.resolve({
      summary: `${rows.length} refund: ${input.reason}`,
      records: rows.map((row) => ({
        id: String(row.id),
        changes: [{ path: "state", before: row.state, after: "refunded" }],
      })),
    })
  },
  run: (target, input, context) => api.refund(target, input, context),
})
```

- `preview` returns `{ summary, records }`; each record's `changes` are `{ path, before, after }`, worded with the resource's labels. It must not write anything.
- `ResourceActionButton` shows it in the confirm step. An agent calls the action group's `preview({ target: { id }, input })` and reads `preview` from its snapshot. `useActionPreview(action, target, input)` reads it under your own markup; `actionHandler` answers `{ preview: true }`.
- `action.preview` checks the session like a run. An action without `preview` refuses with "it has no preview".

## Wait for a person: `defineApproval`

```ts
export const approvals = defineApproval({
  audit,
  rules: [
    {
      actions: [refund],
      when: ({ agent, rows }) => agent || rows.some((row) => isRecord(row) && Number(row.total) > 500),
      approvers: (session) => isManager(session) || { allowed: false, reason: "a manager approves refunds" },
      reason: "Refunds by an agent or over 500 need a manager",
    },
    { resource: orders, operations: [ResourceAction.remove], when: ({ agent }) => agent },
  ],
})
```

- Give it to the `DataLayer` (`approvals={approvals}`) and to `resourceHandler` and `actionHandler` on the server. A covered call stores a pending approval with its preview and fails with an `ApprovalRefusedError`: "orders.refund isn't available: it's waiting for a person's approval.", `because: RefusalCause.approvalPending`. Over HTTP it's a 202 that `restService` turns back into the same error. Don't retry it: tell the person it waits.
- A person approves in `ResourceApprovals` (registry item `resource-approvals`) or with `useApprovalDecision().approve(approval)`. Approving runs the call once, even if two people approve at once; the requester's next identical call gets that result. A rejection comes back as a refusal with the person's note. Pending approvals expire (`expiresIn`, a day by default).
- Only a person decides; `approvers` decides which. Approve carries `data-agent-confirm`, so an agent presses it only with its person's say-so.
- `memoryApprovalStore()` is the default store. In production, implement `ApprovalStore` over your database: `transition(id, from, next)` must be a compare-and-set, so a call runs once.
- In the browser of a server-backed app, `restApprovals({ url: "/api/approvals" })` talks to `approvalsHandler(approvals, { session, tenant })`, and `<ResourceApprovals source={…} />` reads it.

## Record everything: `defineAudit`

```ts
export const audit = defineAudit({ sink: memoryAuditSink(), resources: [orders, customers], redact: ["card.number"] })
```

- An entry has who (`actors`, the agent then the person), the tenant, the resource and operation, the ids, the input with password fields and `redact` paths as `"[redacted]"`, the outcome (`AuditOutcome`) and its reason, and the approval's id.
- `resourceHandler({ audit })`, `actionHandler({ audit })` and the `DataLayer`'s `audit` record writes and actions on their own; `audited(audit, entry, run)` records anything else.
- A sink needs `append`; with `list` the log can be read back. `restAuditSink({ url })` posts to your backend. Keep the real log on the server: entries from the browser are a convenience, not evidence.
- `ResourceAuditLog` (registry item `resource-audit-log`) shows the log with outcome and people-or-agents filters and a search; `useAuditLog(audit, filters)` reads it under your own markup.

## Test it

- `session.actAs(agent, { permissions })` with `createSession` is enough to unit-test a grant: assert the refusal's reason.
- For approvals, run the call as the agent, expect `isApprovalRefusal(error)`, decide as a person, and assert the call ran once.
- In the UI, `createAgent({ allow })` refuses Approve until `allow` returns true; Reject needs no say-so.
