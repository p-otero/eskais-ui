import {
  ActionTargetKind,
  ActorKind,
  actorsOf,
  AgentAccess,
  ApprovalStatus,
  AuditOutcome,
  createSession,
  defineAction,
  defineApprovals,
  defineAudit,
  defineErrors,
  defineResource,
  JsonFormat,
  memoryAuditSink,
  memoryRouter,
  memoryService,
  RevisionKind,
  type AgentPermissions,
  type Approvals,
  type Audit,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { ResourceRowActions } from "@/components/ui/resource-row-actions"
import { ToastRegion } from "@/components/ui/toast"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceApprovals } from "@/components/ui/resource-approvals"
import { ResourceAuditLog } from "@/components/ui/resource-audit-log"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeEach(() => {
  approve = false
})
afterEach(cleanup)

const OrderState = { open: "open", refunded: "refunded" } as const
const order = z.object({
  id: z.number(),
  number: z.string(),
  state: z.enum(OrderState),
  pin: z.string().meta({ format: JsonFormat.password }),
})
type Order = z.infer<typeof order>

function shop() {
  const service = memoryService(order, {
    rows: [
      { id: 1, number: "A-1", state: OrderState.open, pin: "1111" },
      { id: 2, number: "A-2", state: OrderState.open, pin: "2222" },
    ],
  })
  const orders = defineResource<Order>()({
    key: "orders",
    label: { one: "Order", other: "Orders" },
    schema: order,
    service,
    title: (row) => `Order ${row.number}`,
  })
  const runs = vi.fn<(id: number) => void>()
  const refund = defineAction<Order, undefined, Order>({
    id: "orders.refund",
    label: "Refund",
    resource: orders,
    confirm: { title: "Refund this order?", confirmLabel: "Refund" },
    preview: (target) => {
      const row = target.kind === ActionTargetKind.row ? target.row : undefined
      return Promise.resolve({
        summary: `Refunds ${row?.number ?? "nothing"} in full`,
        records: row
          ? [
              {
                id: String(row.id),
                title: `Order ${row.number}`,
                kind: RevisionKind.updated,
                changes: [{ path: "number", before: row.number, after: `${row.number}-R` }],
              },
            ]
          : [],
      })
    },
    run: async (target, _input, context) => {
      if (target.kind !== ActionTargetKind.row) throw new TypeError("row only")
      runs(target.row.id)
      return service.update(target.row.id, { state: OrderState.refunded }, context)
    },
  })
  return { service, orders, refund, runs }
}

const person = (name: string) =>
  createSession({ user: { id: name.toLowerCase().replace(/\s+/gu, "-"), name }, can: () => true })

type LayerProps = {
  children: ReactNode
  session?: Session
  approvals?: Approvals
  audit?: Audit
  permissions?: AgentPermissions
}

function Layer({ children, session = person("Ana Ruiz"), approvals, audit, permissions }: LayerProps) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/orders")}
      session={session}
      errors={defineErrors({ retry: { attempts: 0 } })}
      agent={{ id: "assistant", name: "Assistant", ...(permissions === undefined ? {} : { permissions }) }}
      {...(approvals ? { approvals } : {})}
      {...(audit ? { audit } : {})}
    >
      {children}
    </DataLayer>
  )
}

function entryOf(component: string, label?: string) {
  const entry = agent
    .snapshot()
    .find((item) => item.component === component && !item.offPage && (label === undefined || item.label === label))
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry
}

describe("an action's preview", () => {
  test("the confirm step shows what it would change before anything runs", async () => {
    const { refund, runs, service } = shop()
    const row = (await service.get(1, { signal: new AbortController().signal })) as Order
    render(
      <Layer>
        <ResourceActionButton action={refund} target={{ kind: ActionTargetKind.row, row }} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Refund" }))
    const dialog = await screen.findByRole("alertdialog", { name: "Refund this order?" })
    const preview = await within(dialog).findByRole("region", { name: "What it changes" })
    expect(within(preview).getByText("Refunds A-1 in full")).toBeTruthy()
    const change = within(preview).getByText("A-1-R").closest("li")
    expect(change?.textContent).toBe("NumberA-1A-1-R")
    expect(runs).not.toHaveBeenCalled()
  })

  test("an agent reads it from the action's snapshot, nothing committed; a read-only agent can't run it", async () => {
    const { refund, orders, runs } = shop()
    const { unmount } = render(
      <Layer permissions={[refund.id]}>
        <ResourceActionAgent action={refund} resource={orders} />
      </Layer>,
    )
    const { ref } = entryOf("resource-action", "orders.refund")
    const step = await agent.act({ steps: [{ ref, action: "preview", args: [{ target: { id: 1 } }] }] })
    expect(step.ok).toBe(true)
    await waitFor(() => {
      expect(entryOf("resource-action", "orders.refund")).toMatchObject({
        preview: { summary: "Refunds A-1 in full", records: [{ id: "1", kind: RevisionKind.updated }] },
      })
    })
    expect(runs).not.toHaveBeenCalled()
    unmount()

    render(
      <Layer permissions={AgentAccess.readOnly}>
        <ResourceActionAgent action={refund} resource={orders} />
      </Layer>,
    )
    const readOnly = entryOf("resource-action", "orders.refund").ref
    const refused = await agent.act({ steps: [{ ref: readOnly, action: "run", args: [{ target: { id: 1 } }] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Assistant acts for you read-only")
    expect(runs).not.toHaveBeenCalled()
  })
})

test("preview on an action without one fails the step with why", async () => {
  const { orders } = shop()
  const archive = defineAction<Order>({
    id: "orders.archive",
    label: "Archive",
    resource: orders,
    run: () => Promise.resolve(null),
  })
  render(
    <Layer>
      <ResourceActionAgent action={archive} resource={orders} />
    </Layer>,
  )
  const { ref } = entryOf("resource-action", "orders.archive")
  const step = await agent.act({ steps: [{ ref, action: "preview", args: [{ target: { id: 1 } }] }] })
  expect(step.ok).toBe(false)
  expect(step.error?.message).toContain("preview isn't available: this action has no preview")
  expect(entryOf("resource-action", "orders.archive")).toMatchObject({ preview: null })
})

function governed(approvers?: (session: Session | undefined) => true | { allowed: false; reason: string }) {
  const fixtures = shop()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [fixtures.orders] })
  const approvals = defineApprovals({
    audit,
    rules: [
      {
        actions: [fixtures.refund],
        when: ({ agent: byAgent }) => byAgent,
        reason: "Refunds by an agent need a person",
        ...(approvers ? { approvers } : {}),
      },
    ],
  })
  return { ...fixtures, sink, audit, approvals }
}

describe("ResourceApprovals", () => {
  test("an agent's run waits; the person sees it with its preview, and approving runs it once", async () => {
    const { refund, orders, runs, approvals, audit, service } = governed()
    render(
      <Layer approvals={approvals} audit={audit}>
        <ResourceActionAgent action={refund} resource={orders} />
        <ResourceApprovals />
      </Layer>,
    )
    await screen.findByText("Nothing is waiting for approval.")
    approve = true
    const { ref } = entryOf("resource-action", "orders.refund")
    const waiting = await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: 1 } }] }] })
    expect(waiting.ok).toBe(false)
    expect(waiting.error?.message).toContain("orders.refund isn't available: it's waiting for a person's approval.")
    approve = false

    const item = await screen.findByRole("listitem", { name: /^Refunds A-[12] in full$/u })
    expect(within(item).getByText("Asked by Assistant for Ana Ruiz")).toBeTruthy()
    expect(within(item).getByText("Why: Refunds by an agent need a person")).toBeTruthy()
    expect(within(item).getByRole("heading", { name: "Refunds A-1 in full" })).toBeTruthy()
    expect(within(item).getByText("A-1-R").tagName).toBe("INS")

    const approveButton = entryOf("button", "Approve Refund Order A-1")
    const unapproved = await agent.act({ steps: [{ ref: approveButton.ref, action: "press" }] })
    expect(unapproved.ok).toBe(false)
    expect(runs).not.toHaveBeenCalled()

    fireEvent.click(within(item).getByRole("button", { name: "Approve Refund Order A-1" }))
    await screen.findByText("Nothing is waiting for approval.")
    expect(runs).toHaveBeenCalledTimes(1)
    expect((await service.get(1, { signal: new AbortController().signal })).state).toBe(OrderState.refunded)
  })

  test("a run that fails after the approval says why, at once and in the approved ones", async () => {
    const { refund, orders, runs, approvals } = governed()
    runs.mockImplementation(() => {
      throw new Error("The bank is closed")
    })
    const row = { id: 2, number: "A-2", state: OrderState.open, pin: "2222" }
    const asking = { session: person("Ana Ruiz").actAs!({ id: "assistant", name: "Assistant" }) }
    await approvals.execute(refund, { kind: ActionTargetKind.row, row }, undefined, asking).catch(() => undefined)
    render(
      <Layer approvals={approvals}>
        <ResourceApprovals resources={[orders]} />
        <ResourceApprovals resources={[orders]} status={ApprovalStatus.approved} />
        <ToastRegion />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("button", { name: "Approve Refund Order A-2" }))
    expect(await screen.findByText(/^Something went wrong: The bank is closed/u)).toBeTruthy()
    expect((await screen.findAllByText(/The bank is closed/u)).length).toBe(2)
    expect(runs).toHaveBeenCalledTimes(1)
  })

  test("Reject needs no say-so; a person the rule doesn't name sees why on disabled buttons", async () => {
    const { refund, orders, approvals, runs } = governed((session) =>
      actorsOf(session)[0]?.id === "bea-gil" ? true : { allowed: false, reason: "only Bea approves refunds" },
    )
    await approvals
      .execute(
        refund,
        { kind: ActionTargetKind.row, row: { id: 2, number: "A-2", state: OrderState.open, pin: "2222" } },
        undefined,
        { session: person("Ana Ruiz").actAs!({ id: "assistant", name: "Assistant" }) },
      )
      .catch(() => undefined)
    const { unmount } = render(
      <Layer approvals={approvals}>
        <ResourceApprovals resources={[orders]} />
      </Layer>,
    )
    const item = await screen.findByRole("listitem", { name: /^Refunds A-[12] in full$/u })
    const button = within(item).getByRole("button", { name: "Approve Refund Order A-2" })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(
      agent.snapshot().some((entry) => entry.label === "Reject Refund Order A-2" && entry.confirm !== undefined),
    ).toBe(false)
    unmount()

    render(
      <Layer approvals={approvals} session={person("Bea Gil")}>
        <ResourceApprovals />
      </Layer>,
    )
    await screen.findByRole("listitem", { name: /^Refunds A-[12] in full$/u })
    const rejecting = await agent.act({
      steps: [{ ref: entryOf("button", "Reject Refund Order A-2").ref, action: "press" }],
    })
    expect(rejecting.ok).toBe(true)
    await screen.findByText("Nothing is waiting for approval.")
    expect(runs).not.toHaveBeenCalled()
  })
})

async function filled() {
  const { orders } = shop()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [orders] })
  const ana = person("Ana Ruiz")
  await audit.record({
    session: ana,
    resource: "orders",
    operation: "update",
    input: { pin: "9", number: "A-9" },
    outcome: AuditOutcome.done,
  })
  await audit.record({
    session: ana.actAs!({ id: "assistant", name: "Assistant" }),
    resource: "orders",
    operation: "orders.refund",
    label: "Refund",
    outcome: AuditOutcome.awaitingApproval,
  })
  return audit
}

describe("ResourceAuditLog", () => {
  test("lists who did what, hides secrets, and filters by people or agents and by search", async () => {
    const audit = await filled()
    render(
      <Layer audit={audit}>
        <ResourceAuditLog />
      </Layer>,
    )
    const log = await screen.findByRole("region", { name: "Audit log" })
    await waitFor(() => expect(within(log).getAllByRole("listitem")).toHaveLength(2))
    expect(within(log).getByText("pin: Hidden · number: A-9")).toBeTruthy()
    expect(within(log).getByText(/Assistant for Ana Ruiz/u)).toBeTruthy()
    expect(within(log).getByText("Waiting for approval")).toBeTruthy()

    const who = entryOf("segmented-control", "Who")
    const set = await agent.act({ steps: [{ ref: who.ref, action: "setValue", args: [ActorKind.agent] }] })
    expect(set.ok).toBe(true)
    await waitFor(() => expect(within(log).getAllByRole("listitem")).toHaveLength(1))
    expect(within(log).getByText("Refund")).toBeTruthy()

    const search = entryOf("input", "Search the log")
    const steps = await agent.act({
      steps: [
        { ref: who.ref, action: "setValue", args: ["any"] },
        { ref: search.ref, action: "setValue", args: ["update"] },
      ],
    })
    expect(steps.ok).toBe(true)
    await waitFor(() => expect(within(log).getAllByRole("listitem")).toHaveLength(1))
    expect(within(log).getByText("update")).toBeTruthy()
  })

  test("a sink that only writes says the log is kept elsewhere", () => {
    render(
      <Layer audit={defineAudit({ sink: { append: () => Promise.resolve() } })}>
        <ResourceAuditLog />
      </Layer>,
    )
    expect(screen.getByText("This log is kept elsewhere and can't be read here.")).toBeTruthy()
    expect(screen.queryByRole("searchbox")).toBeNull()
  })
})

async function entriesOf(sink: ReturnType<typeof memoryAuditSink>) {
  const page = await sink.list?.({}, { signal: new AbortController().signal, session: person("Ana Ruiz") })
  return page?.items.map((entry) => [entry.operation, actorsOf(entry).map((actor) => actor.name), entry.outcome])
}

describe("every way to write goes through the layer's audit and approvals", () => {
  test("a record tool writes as the agent for the person, named in the log", async () => {
    const { orders, sink, audit, service } = governed()
    render(
      <Layer audit={audit}>
        <ResourceAgent resource={orders} />
      </Layer>,
    )
    const { ref } = entryOf("resource", "Orders records")
    const update = await agent.act({ steps: [{ ref, action: "update", args: [{ id: 1, values: { number: "A-9" } }] }] })
    expect(update.ok, update.error?.message).toBe(true)
    expect(service.rows()[0]!.number).toBe("A-9")
    await waitFor(async () => {
      expect(await entriesOf(sink)).toEqual([["update", ["Assistant", "Ana Ruiz"], AuditOutcome.done]])
    })
  })

  test("a record tool is refused what the agent wasn't granted, though the person may", async () => {
    const { orders, service } = governed()
    render(
      <Layer permissions={[]}>
        <ResourceAgent resource={orders} />
      </Layer>,
    )
    const { ref } = entryOf("resource", "Orders records")
    const update = await agent.act({ steps: [{ ref, action: "update", args: [{ id: 1, values: { number: "A-9" } }] }] })
    expect(update.error?.message).toContain("Assistant wasn't granted")
    expect(service.rows()[0]!.number).toBe("A-1")
  })

  test("a row menu's action that needs approval asks for it instead of running, and the log says so", async () => {
    const fixtures = shop()
    const ship = defineAction<Order, undefined, Order>({
      id: "orders.ship",
      label: "Ship",
      resource: fixtures.orders,
      run: (target, _input, context) => {
        if (target.kind !== ActionTargetKind.row) throw new TypeError("row only")
        fixtures.runs(target.row.id)
        return fixtures.service.update(target.row.id, { number: "shipped" }, context)
      },
    })
    const sink = memoryAuditSink()
    const audit = defineAudit({ sink, resources: [fixtures.orders] })
    const approvals = defineApprovals({ audit, rules: [{ actions: [ship], when: () => true }] })
    const [row] = fixtures.service.rows()
    render(
      <Layer audit={audit} approvals={approvals}>
        <ResourceRowActions resource={fixtures.orders} row={row!} actions={[ship]} />
        <ToastRegion />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Actions for Order A-1" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ship" }))
    expect(await screen.findByText("it's waiting for a person's approval")).toBeTruthy()
    expect(fixtures.runs).not.toHaveBeenCalled()
    expect(await entriesOf(sink)).toEqual([["orders.ship", ["Ana Ruiz"], AuditOutcome.awaitingApproval]])
  })
})
