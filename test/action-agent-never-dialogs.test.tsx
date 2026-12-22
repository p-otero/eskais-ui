import { AgentPolicy, defineAction, defineApp, defineBulkAction, defineResource, memoryService } from "@eskais/app-sdk"
import { DataLayer, useAction, useDialogs } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { data, number, text } from "@/components/ui/fields"

const agent = createAgent({ allow: () => true })

afterEach(cleanup)

const schema = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof schema>
const row: Order = { id: 1, total: 10 }
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService<Order, number>(schema, { rows: [row, { id: 2, total: 20 }] }),
  title: (order) => String(order.id),
  fields: {
    id: data(z.number()),
    total: number({ required: true }),
  },
})

type Policy = typeof AgentPolicy.never | undefined

const confirm = { title: "Ship it?", confirmLabel: "Ship now" }

function confirmed(policy: Policy) {
  const sent = vi.fn(() => Promise.resolve())
  const action = defineAction(orders, {
    id: "orders.ship",
    label: "Ship",
    confirm,
    ...(policy === undefined ? {} : { agent: policy }),
    run: () => sent(),
  })
  return { action, sent }
}

function withInput(policy: Policy) {
  const sent = vi.fn(() => Promise.resolve())
  const action = defineAction(orders, {
    id: "orders.note",
    label: "Note",
    input: {
      note: text(),
    },
    ...(policy === undefined ? {} : { agent: policy }),
    run: () => sent(),
  })
  return { action, sent }
}

function bulk(policy: Policy) {
  const sent = vi.fn(() => Promise.resolve())
  const action = defineBulkAction(orders, {
    id: "orders.archive",
    label: "Archive",
    confirm: { title: "Archive them?", confirmLabel: "Archive now" },
    ...(policy === undefined ? {} : { agent: policy }),
    each: () => sent(),
  })
  return { action, sent }
}

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer app={defineApp({ resources: [orders] })} user={{ id: 1 }} client={new QueryClient()}>
      {children}
      <NavDialogs />
    </DataLayer>
  )
}

const inSnapshot = (label: string) => agent.snapshot().some((entry) => entry.label === label)

type Step = { ref: string; action: string; args?: unknown[] }
type Case = {
  name: string
  open: (policy: Policy) => { sent: () => unknown }
  trigger: string
  dialog: string
  step: Step
}

async function press(name: string) {
  await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name }))
}
const shownDialogs = () => [...screen.queryAllByRole("dialog"), ...screen.queryAllByRole("alertdialog")]
const nameOf = (element: HTMLElement) => element.getAttribute("aria-label") ?? element.textContent

const shipStep = { ref: "Ship it?", action: "press", args: ["Ship now"] }
const noteStep = { ref: "Note", action: "submit", args: [{ note: "Fragile" }] }

const cases: Case[] = [
  {
    name: "its confirmation from useAction (the app's dialogs)",
    open: (policy) => {
      const { action, sent } = confirmed(policy)
      function Press() {
        const state = useAction(action, { on: row })
        return <Button {...state.props}>Ship</Button>
      }
      render(
        <Layer>
          <Press />
        </Layer>,
      )
      return { sent }
    },
    trigger: "Ship",
    dialog: "Ship it?",
    step: shipStep,
  },
  {
    name: "its confirmation from ResourceActionButton",
    open: (policy) => {
      const { action, sent } = confirmed(policy)
      render(
        <Layer>
          <ResourceActionButton action={action} on={row} />
        </Layer>,
      )
      return { sent }
    },
    trigger: "Ship",
    dialog: "Ship it?",
    step: shipStep,
  },
  {
    name: "its form",
    open: (policy) => {
      const { action, sent } = withInput(policy)
      render(
        <Layer>
          <ResourceActionButton action={action} on={row} />
        </Layer>,
      )
      return { sent }
    },
    trigger: "Note",
    dialog: "Note",
    step: noteStep,
  },
  {
    name: "its bulk confirmation",
    open: (policy) => {
      const { action, sent } = bulk(policy)
      render(
        <Layer>
          <ResourceActionButton action={action} on={[row]} />
        </Layer>,
      )
      return { sent }
    },
    trigger: "Archive",
    dialog: "Archive them?",
    step: { ref: "Archive them?", action: "press", args: ["Archive now"] },
  },
  {
    name: "the form a reply's run opens",
    open: (policy) => {
      const { action, sent } = withInput(policy)
      function Open() {
        const dialogs = useDialogs()
        return <Button onClick={() => void dialogs.action({ action, on: row })}>Open</Button>
      }
      render(
        <Layer>
          <Open />
        </Layer>,
      )
      return { sent }
    },
    trigger: "Open",
    dialog: "Note",
    step: noteStep,
  },
]

describe("an action an agent may never run", () => {
  test.each(cases)("hides $name from the agent", async (item) => {
    const { sent } = item.open(AgentPolicy.never)
    await press(item.trigger)
    await waitFor(() => {
      expect(shownDialogs().map(nameOf)).toContainEqual(expect.stringContaining(item.dialog))
    })
    expect(inSnapshot(item.dialog)).toBe(false)
    // Spec: the mark sits on the dialog itself, which the portal puts outside the trigger's hidden wrapper.
    expect(shownDialogs().map((element) => element.hasAttribute("data-agent-hidden"))).not.toContain(false)
    const result = await act(() => agent.act({ steps: [item.step] }))
    expect(result.ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })
})

describe("an action with the default agent policy", () => {
  test.each(cases)("shows $name to the agent", async (item) => {
    item.open(undefined)
    await press(item.trigger)
    await waitFor(() => {
      expect(inSnapshot(item.dialog)).toBe(true)
    })
  })
})
