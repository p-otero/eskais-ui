import { AgentPolicy, appTools, defineAction, defineApp, defineResource, memoryService } from "@eskais/app-sdk"
import { DataLayer, useAction } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { data, number } from "@/components/ui/fields"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

afterEach(() => {
  approve = false
  cleanup()
})

const schema = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof schema>
const row: Order = { id: 1, total: 10 }
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService<Order, number>(schema, { rows: [row] }),
  title: (order) => String(order.id),
  fields: {
    id: data(z.number()),
    total: number({ required: true }),
  },
})

type Case = {
  name: string
  confirm?: true
  agent?: AgentPolicy
  dialog: boolean
  agentGets: "runs" | "asks" | "nothing"
}

const cases: readonly Case[] = [
  { name: "neither", dialog: false, agentGets: "runs" },
  { name: "confirm", confirm: true, dialog: true, agentGets: "asks" },
  { name: "ask", agent: AgentPolicy.ask, dialog: false, agentGets: "asks" },
  { name: "never", agent: AgentPolicy.never, dialog: false, agentGets: "nothing" },
  { name: "confirm and ask", confirm: true, agent: AgentPolicy.ask, dialog: true, agentGets: "asks" },
  { name: "confirm and never", confirm: true, agent: AgentPolicy.never, dialog: true, agentGets: "nothing" },
]

function actionFor(given: Case) {
  const sent = vi.fn(() => Promise.resolve())
  const action = defineAction(orders, {
    id: "orders.ship",
    label: "Ship",
    ...(given.confirm ? { confirm: { title: "Ship it?", confirmLabel: "Ship now" } } : {}),
    ...(given.agent === undefined ? {} : { agent: given.agent }),
    run: () => sent(),
  })
  return { action, sent }
}

function Press({ action }: { action: ReturnType<typeof actionFor>["action"] }) {
  const state = useAction(action, { on: row })
  return <Button {...state.props}>{action.label}</Button>
}

function renderPress(action: ReturnType<typeof actionFor>["action"]) {
  const app = defineApp({ resources: [orders], actions: [action] })
  return render(
    <DataLayer app={app} user={{ id: 1 }} client={new QueryClient()}>
      <Press action={action} />
      <NavDialogs />
    </DataLayer>,
  )
}

const withDialog = cases.filter((given) => given.dialog)
const withoutDialog = cases.filter((given) => !given.dialog)
const running = cases.filter((given) => given.agentGets === "runs")
const asking = cases.filter((given) => given.agentGets === "asks")
const barred = cases.filter((given) => given.agentGets === "nothing")
const asks = (given: Case) => ({ ref: given.dialog ? "Ship it?" : "Ship", args: given.dialog ? ["Ship now"] : [] })

async function agentPress(given: Case) {
  const opened = await act(() => agent.act({ steps: [{ ref: "Ship", action: "press" }] }))
  if (!opened.ok || !given.dialog) return opened
  return act(() => agent.act({ steps: [{ ref: "Ship it?", action: "press", args: ["Ship now"] }] }))
}

function appFor(given: Case) {
  const { action, sent } = actionFor(given)
  const me = defineApp({ resources: [orders], actions: [action] }).as(
    { id: 1 },
    { agent: { id: "helper", name: "Helper" } },
  )
  const asked = vi.fn(() => false)
  const run = appTools(me, { allow: asked }).tools.find((tool) => tool.name === "app_run")!
  return { action, sent, me, asked, run }
}

describe.each(withDialog)("a person's press with confirm: $name", (given) => {
  test("shows the dialog and sends once on its confirm", async () => {
    const { action, sent } = actionFor(given)
    renderPress(action)
    const user = userEvent.setup({ delay: null })
    await user.click(screen.getByRole("button", { name: "Ship" }))
    expect(await screen.findByRole("alertdialog", { name: "Ship it?" })).toBeTruthy()
    expect(sent).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Ship now" }))
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1)
    })
  })
})

describe.each(withoutDialog)("a person's press without confirm: $name", (given) => {
  test("sends once with no dialog", async () => {
    const { action, sent } = actionFor(given)
    renderPress(action)
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Ship" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1)
    })
  })
})

describe.each(running)("an agent that runs it: $name", (given) => {
  test("on the screen, a step sends once", async () => {
    const { action, sent } = actionFor(given)
    renderPress(action)
    expect((await agentPress(given)).ok).toBe(true)
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1)
    })
  })

  test("through the app's tools, app_run sends once without asking", async () => {
    const { me, sent, asked, run } = appFor(given)
    expect((await me.describe({ text: "ship" })).operations.map((operation) => operation.id)).toEqual(["orders.ship"])
    expect(await run.execute({ id: "orders.ship", on: 1 })).toMatchObject({ ok: true })
    expect(asked).not.toHaveBeenCalled()
    expect(sent).toHaveBeenCalledTimes(1)
  })
})

describe.each(asking)("an agent that asks its person: $name", (given) => {
  test("on the screen, an unapproved step sends nothing and an approved one sends once", async () => {
    const { action, sent } = actionFor(given)
    renderPress(action)
    expect((await agentPress(given)).ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
    approve = true
    const { ref, args } = asks(given)
    expect((await act(() => agent.act({ steps: [{ ref, action: "press", args }] }))).ok).toBe(true)
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1)
    })
  })

  test("through the app's tools, app_run asks allow and a refusal sends nothing", async () => {
    const { me, action, sent, asked, run } = appFor(given)
    expect((await me.describe({ text: "ship" })).operations.map((operation) => operation.id)).toEqual(["orders.ship"])
    expect(await run.execute({ id: "orders.ship", on: 1 })).toMatchObject({ ok: false })
    expect(asked).toHaveBeenCalledTimes(1)
    expect(sent).not.toHaveBeenCalled()
    expect((await me.run(action, { on: row })).ok).toBe(true)
    expect(sent).toHaveBeenCalledTimes(1)
  })
})

describe.each(barred)("an agent kept from it: $name", (given) => {
  test("on the screen, it isn't there and a step sends nothing", async () => {
    const { action, sent } = actionFor(given)
    renderPress(action)
    expect(agent.snapshot().some((entry) => entry.label === "Ship")).toBe(false)
    expect((await agentPress(given)).ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })

  test("through the app's tools, it isn't described, app_run is refused unasked, and a run is refused", async () => {
    const { me, action, sent, asked, run } = appFor(given)
    expect((await me.describe({ text: "ship" })).operations).toEqual([])
    expect(await run.execute({ id: "orders.ship", on: 1 })).toMatchObject({ ok: false })
    expect(asked).not.toHaveBeenCalled()
    expect((await me.run(action, { on: row })).ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })
})
