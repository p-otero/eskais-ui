import {
  ActorKind,
  AgentAccess,
  createSession,
  defineAction,
  defineApp,
  defineErrors,
  defineResource,
  defineValues,
  TextFormat,
  memoryRouter,
  memoryService,
  PendingError,
  type AgentPermissions,
  type AnyApp,
} from "@eskais/app-sdk"
import { actorsOf } from "@eskais/app-sdk/blocks"
import { AuditOutcome, defineAudit, memoryAuditSink, type Audit } from "@eskais/app-sdk/history"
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
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceAuditLog } from "@/components/ui/resource-audit-log"
import { data, text, choice } from "@/components/ui/fields"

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
  pin: z.string(),
})
type Order = z.infer<typeof order>

function shop() {
  const service = memoryService(order, {
    rows: [
      { id: 1, number: "A-1", state: OrderState.open, pin: "1111" },
      { id: 2, number: "A-2", state: OrderState.open, pin: "2222" },
    ],
  })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => `Order ${row.number}`,
    fields: {
      id: data(z.number()),
      number: text(),
      state: choice(defineValues({ open: "Open", refunded: "Refunded" }), { required: true }),
      pin: text({ format: TextFormat.password }),
    },
  })
  const runs = vi.fn<(id: number) => void>()
  const refund = defineAction(orders, {
    id: "orders.refund",
    label: "Refund",
    confirm: { title: "Refund this order?", confirmLabel: "Refund" },
    run: async (row, _input, context) => {
      runs(row.id)
      return service.update(row.id, { state: OrderState.refunded }, context)
    },
  })
  return { service, orders, refund, runs }
}

type Person = { id: string; name: string }

const personOf = (name: string): Person => ({ id: name.toLowerCase().replace(/\s+/gu, "-"), name })
const ana = personOf("Ana Ruiz")
const person = (name: string) => createSession({ user: personOf(name) })
const assistant = { id: "assistant", name: "Assistant" }

const open = defineApp()

type LayerProps = {
  children: ReactNode
  app?: AnyApp
  user?: Person
  audit?: Audit
  permissions?: AgentPermissions
}

function Layer({ children, app = open, user = ana, audit, permissions }: LayerProps) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/orders")}
      app={app}
      user={user}
      errors={defineErrors({ retry: { attempts: 0 } })}
      agent={{ id: "assistant", name: "Assistant", ...(permissions === undefined ? {} : { permissions }) }}
      {...(audit ? { audit } : {})}
    >
      {children}
      <NavDialogs />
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

test("a read-only agent can't run an action, even when its person says yes", async () => {
  const { refund, orders, runs } = shop()
  approve = true
  render(
    <Layer permissions={AgentAccess.readOnly}>
      <ResourceActionAgent action={refund} resource={orders} />
    </Layer>,
  )
  const { ref } = entryOf("resource-action", "orders.refund")
  const refused = await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: 1 } }] }] })
  expect(refused.ok).toBe(false)
  expect(refused.error?.message).toContain("Assistant acts for you read-only")
  expect(runs).not.toHaveBeenCalled()
})

function governed() {
  const fixtures = shop()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [fixtures.orders] })
  return { ...fixtures, sink, audit }
}

async function filled() {
  const { orders } = shop()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [orders] })
  const asAna = person("Ana Ruiz")
  await audit.record({
    session: asAna,
    resource: "orders",
    operation: "update",
    input: { pin: "9", number: "A-9" },
    outcome: AuditOutcome.done,
  })
  await audit.record({
    session: asAna.actAs!(assistant),
    resource: "orders",
    operation: "orders.refund",
    label: "Refund",
    outcome: AuditOutcome.pending,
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

describe("every way to write goes through the layer's audit", () => {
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

  test("a row menu's action the backend holds for a person says why, and the log says so", async () => {
    const fixtures = shop()
    const ship = defineAction(fixtures.orders, {
      id: "orders.ship",
      label: "Ship",
      run: (row): Promise<Order> => {
        fixtures.runs(row.id)
        return Promise.reject(new PendingError("A manager ships orders over 1,000."))
      },
    })
    const sink = memoryAuditSink()
    const audit = defineAudit({ sink, resources: [fixtures.orders] })
    const [row] = fixtures.service.rows()
    render(
      <Layer audit={audit} app={defineApp({ resources: [fixtures.orders], actions: [ship], audit })}>
        <ResourceRowActions resource={fixtures.orders} row={row!} actions={[ship]} />
        <ToastRegion />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Actions for Order A-1" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ship" }))
    expect(await screen.findByText(/A manager ships orders over 1,000\./u)).toBeTruthy()
    expect(fixtures.service.rows()[0]!.number).toBe("A-1")
    expect(await entriesOf(sink)).toEqual([["orders.ship", ["Ana Ruiz"], AuditOutcome.pending]])
  })
})
