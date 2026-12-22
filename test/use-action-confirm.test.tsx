import { AgentPolicy, defineAction, defineApp, defineResource, memoryService } from "@eskais/app-sdk"
import { DataLayer, useAction } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, expect, test, vi } from "vitest"
import { Component, useState, type ReactNode } from "react"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { FeedbackRegion } from "@/components/ui/resource-feedback"
import { data, number, text as textField } from "@/components/ui/fields"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

afterEach(() => {
  approve = false
  cleanup()
})

const schema = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof schema>
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService<Order, number>(schema, { rows: [{ id: 1, total: 10 }] }),
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
    total: number({ required: true }),
  },
})
const Permission = { ordersWrite: "orders.write" } as const
const writer = { id: 1, permissions: [Permission.ordersWrite] }
const wiped = vi.fn()
const wipe = defineAction(orders, {
  id: "orders.wipe",
  label: "Wipe",
  can: ({ has }) => has(Permission.ordersWrite),
  confirm: { tone: "destructive", title: "Wipe the order?", description: "Deletes order 1", confirmLabel: "Wipe now" },
  run: () => {
    wiped()
    return Promise.resolve()
  },
})
const mailed = vi.fn()
const mail = defineAction(orders, {
  id: "orders.mail",
  label: "Mail the customer",
  can: ({ has }) => has(Permission.ordersWrite),
  confirm: true,
  run: () => {
    mailed()
    return Promise.resolve()
  },
})
const pinged = vi.fn()
const ping = defineAction(orders, {
  id: "orders.ping",
  label: "Ping the courier",
  agent: AgentPolicy.ask,
  run: () => {
    pinged()
    return Promise.resolve()
  },
})
const app = defineApp({ resources: [orders], actions: [wipe, mail, ping], permissions: Permission })
const row = { id: 1, total: 10 }

function Press({ action }: { action: typeof wipe }) {
  const state = useAction(action, { on: row })
  return <Button {...state.props}>{action.label}</Button>
}

function renderButtons() {
  wiped.mockClear()
  mailed.mockClear()
  pinged.mockClear()
  return render(
    <DataLayer app={app} user={writer} client={new QueryClient()}>
      <Press action={wipe} />
      <Press action={mail} />
      <Press action={ping} />
      <NavDialogs />
    </DataLayer>,
  )
}

test("useAction().props asks before an action that confirms, and its dialog's button asks an agent's person", async () => {
  renderButtons()
  const user = userEvent.setup({ delay: null })
  await user.click(screen.getByRole("button", { name: "Wipe" }))
  const dialog = await screen.findByRole("alertdialog", { name: "Wipe the order?" })
  expect(wiped).not.toHaveBeenCalled()
  expect(dialog.querySelector("[data-agent-confirm]")?.getAttribute("data-agent-confirm")).toBe("Deletes order 1")

  const confirm = { steps: [{ ref: "Wipe the order?", action: "press", args: ["Wipe now"] }] }
  expect((await act(() => agent.act(confirm))).ok).toBe(false)
  expect(wiped).not.toHaveBeenCalled()
  approve = true
  const done = await act(() => agent.act(confirm))
  expect(done.ok, done.error?.message).toBe(true)
  await waitFor(() => {
    expect(wiped).toHaveBeenCalledTimes(1)
  })
})

test("useAction().props asks before one that confirms, and an agent's person confirms it", async () => {
  renderButtons()
  const opened = await act(() => agent.act({ steps: [{ ref: "Mail the customer", action: "press" }] }))
  expect(opened.ok, opened.error?.message).toBe(true)
  const dialog = await screen.findByRole("alertdialog", { name: "Mail the customer" })
  expect(dialog.querySelector("[data-agent-confirm]")?.getAttribute("data-agent-confirm")).toBe("Mail the customer")
  const confirm = { steps: [{ ref: "Mail the customer", action: "press", args: ["Mail the customer"] }] }
  expect((await act(() => agent.act(confirm))).ok).toBe(false)
  expect(mailed).not.toHaveBeenCalled()
})

test("useAction().props carries data-agent-confirm on one whose agent asks, with no dialog for a press", async () => {
  renderButtons()
  const button = screen.getByRole("button", { name: "Ping the courier" })
  expect(button.getAttribute("data-agent-confirm")).toBe("Ping the courier")
  expect(button.getAttribute("title")).toBeNull()

  const press = { steps: [{ ref: "Ping the courier", action: "press" }] }
  expect((await act(() => agent.act(press))).ok).toBe(false)
  expect(pinged).not.toHaveBeenCalled()
  approve = true
  const done = await act(() => agent.act(press))
  expect(done.ok, done.error?.message).toBe(true)
  await waitFor(() => {
    expect(pinged).toHaveBeenCalledTimes(1)
  })
})

function Own() {
  const state = useAction(mail, { on: row })
  return (
    <button type="button" {...state.props}>
      {mail.label}
    </button>
  )
}

test("useAction().props says why it can't run: a Button keeps focus and shows it in a tooltip, a control of its own in its title", async () => {
  render(
    <DataLayer app={app} user={{ id: 2 }} client={new QueryClient()}>
      <Press action={wipe} />
      <Own />
      <NavDialogs />
    </DataLayer>,
  )
  const user = userEvent.setup({ delay: null })
  const button = screen.getByRole("button", { name: "Wipe" })
  expect(button.getAttribute("aria-disabled")).toBe("true")
  expect(button.hasAttribute("title")).toBe(false)
  await user.tab()
  expect(document.activeElement).toBe(button)
  const tip = await screen.findByRole("tooltip")
  expect(tip.textContent).not.toBe("")
  const described = document.getElementById(button.getAttribute("aria-describedby") ?? "")
  expect(described?.textContent).toBe(tip.textContent)
  await user.click(button)
  expect(wiped).not.toHaveBeenCalled()
  const own = screen.getByRole("button", { name: "Mail the customer" })
  expect(own).toHaveProperty("disabled", true)
  expect(own.getAttribute("title")).toBe(tip.textContent)
})

class Caught extends Component<{ children: ReactNode }, { error: Error | undefined }> {
  override state: { error: Error | undefined } = { error: undefined }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  override render() {
    const { error } = this.state
    return error === undefined ? this.props.children : <p>{error.message}</p>
  }
}

test("useAction() of one that confirms, with no dialog host under the layer, fails in development with what to render", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
  render(
    <DataLayer app={app} user={writer} client={new QueryClient()}>
      <Caught>
        <Press action={wipe} />
      </Caught>
      <FeedbackRegion />
    </DataLayer>,
  )
  expect(await screen.findByText(/render <NavDialogs \/> under it/u)).toBeTruthy()
  logged.mockRestore()
  expect(wiped).not.toHaveBeenCalled()
})

test("useAction(action, { input }).props runs with the input at the press, through the confirmation", async () => {
  const noted = vi.fn()
  const note = defineAction(orders, {
    id: "orders.note",
    label: "Add note",
    input: {
      text: textField(),
    },
    confirm: { title: "Add the note?", confirmLabel: "Add" },
    run: (_row, input) => {
      noted(input.text)
      return Promise.resolve()
    },
  })
  const noting = defineApp({ resources: [orders], actions: [note] })
  function Note() {
    const [text, setText] = useState("first")
    const state = useAction(note, { on: row, input: { text } })
    return (
      <>
        <Button onClick={() => setText("second")}>Change</Button>
        <Button {...state.props}>{note.label}</Button>
      </>
    )
  }
  render(
    <DataLayer app={noting} user={writer} client={new QueryClient()}>
      <Note />
      <NavDialogs />
    </DataLayer>,
  )
  const user = userEvent.setup({ delay: null })
  await user.click(screen.getByRole("button", { name: "Change" }))
  await user.click(screen.getByRole("button", { name: "Add note" }))
  const dialog = await screen.findByRole("alertdialog", { name: "Add the note?" })
  await user.click(within(dialog).getByRole("button", { name: "Add" }))
  await waitFor(() => {
    expect(noted).toHaveBeenCalledWith("second")
  })
})
