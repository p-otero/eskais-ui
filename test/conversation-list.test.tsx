import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { expect, test, vi } from "vitest"

import { ConversationList, type ConversationListItem } from "@/components/conversation-list"

import { axeViolations } from "./axe"

const renameNothing = (_id: string, _title: string): unknown => undefined
let allowed = false
const agent = createAgent({ allow: (step) => !step.confirm || allowed })

const now = "2026-11-30T12:00:00Z"
const seed: ConversationListItem[] = [
  { id: "c1", title: "Release checklist", updatedAt: "2026-11-30T11:58:00Z", running: true },
  { id: "c2", title: "Flaky upload test", updatedAt: "2026-11-30T10:00:00Z", unread: true },
  { id: "c3", title: "Pricing copy", updatedAt: "2026-11-29T09:00:00Z" },
]

const text = {
  rename: "Rename",
  delete: "Delete",
  deleteTitle: (title: string) => `Delete “${title}”?`,
  deleteConfirm: "Delete for good",
  deleteAgentConfirm: "Deletes a conversation and its messages",
  renameError: "Couldn't rename it",
}

function Threads({
  onRename = renameNothing,
  onDelete,
}: {
  onRename?: (id: string, title: string) => unknown
  onDelete?: (id: string) => void
}) {
  const [items, setItems] = useState(seed)
  const [current, setCurrent] = useState("c1")
  return (
    <ConversationList
      label="Conversations"
      conversations={items}
      current={current}
      onSelect={setCurrent}
      now={now}
      locale="en"
      text={text}
      onRename={(id, title) => {
        const result = onRename(id, title)
        if (result instanceof Promise) return result
        setItems((list) => list.map((item) => (item.id === id ? { ...item, title } : item)))
        return undefined
      }}
      onDelete={(id) => {
        onDelete?.(id)
        setItems((list) => list.filter((item) => item.id !== id))
      }}
    />
  )
}

const row = (title: string) => screen.getByText(title).closest<HTMLElement>("[data-slot=list-item]")!

test("rows read title, state and time in order, the current one marked, with a menu after", async () => {
  const { container } = render(<Threads />)
  const list = screen.getByRole("list", { name: "Conversations" })
  const first = within(list).getAllByRole("listitem")[0]!
  const order = [...first.querySelectorAll("button, [data-slot=status-dot]:not(.invisible), time")].map(
    (node) => node.getAttribute("aria-label") ?? node.textContent,
  )
  expect(order[0]).toBe("Release checklist")
  expect(order).toContain("Running")
  expect(order.at(-1)).toBe("Actions for Release checklist")
  expect(screen.getByRole("button", { name: "Release checklist" }).getAttribute("aria-current")).toBe("true")
  expect(row("Flaky upload test").textContent).toContain("Unread")
  expect(await axeViolations(container)).toEqual([])
})

test("arrows and j/k move between rows; Enter opens one", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Threads />)
  screen.getByRole("button", { name: "Release checklist" }).focus()
  await user.keyboard("j")
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Flaky upload test" }))
  await user.keyboard("{ArrowDown}")
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pricing copy" }))
  await user.keyboard("{Enter}")
  expect(screen.getByRole("button", { name: "Pricing copy" }).getAttribute("aria-current")).toBe("true")
})

test("rename in place from the row's menu: Enter saves, Escape cancels, focus returns to the menu", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Threads />)
  await user.click(screen.getByRole("button", { name: "Actions for Pricing copy" }))
  await user.click(await screen.findByRole("menuitem", { name: "Rename" }))
  const field = await screen.findByRole("textbox", { name: "Rename Pricing copy" })
  await waitFor(() => expect(document.activeElement).toBe(field))
  await user.keyboard("{Escape}")
  expect(screen.getByRole("button", { name: "Pricing copy" })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Actions for Pricing copy" }))
  await user.click(screen.getByRole("button", { name: "Actions for Pricing copy" }))
  await user.click(await screen.findByRole("menuitem", { name: "Rename" }))
  const again = await screen.findByRole("textbox", { name: "Rename Pricing copy" })
  await user.clear(again)
  await user.type(again, "Pricing page copy{Enter}")
  await waitFor(() => expect(screen.getByRole("button", { name: "Pricing page copy" })).toBeTruthy())
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Actions for Pricing page copy" })),
  )
})

test("a rename saved by leaving the field keeps focus where the person went", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Threads />)
  await user.click(screen.getByRole("button", { name: "Actions for Pricing copy" }))
  await user.click(await screen.findByRole("menuitem", { name: "Rename" }))
  const field = await screen.findByRole("textbox", { name: "Rename Pricing copy" })
  await waitFor(() => expect(document.activeElement).toBe(field))
  await user.type(field, " 2")
  await user.click(screen.getByRole("button", { name: "Release checklist" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Pricing copy 2" })).toBeTruthy())
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Release checklist" }))
})

test("a failed rename keeps the field with the error", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Threads onRename={() => Promise.reject(new Error("offline"))} />)
  await user.click(screen.getByRole("button", { name: "Actions for Pricing copy" }))
  await user.click(await screen.findByRole("menuitem", { name: "Rename" }))
  const field = await screen.findByRole("textbox", { name: "Rename Pricing copy" })
  await user.type(field, " 2{Enter}")
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Couldn't rename it"))
  expect(screen.getByRole("textbox", { name: "Rename Pricing copy" }).getAttribute("aria-invalid")).toBe("true")
})

test("delete asks first, then focus goes to the next row", async () => {
  const user = userEvent.setup({ delay: null })
  const onDelete = vi.fn()
  render(<Threads onDelete={onDelete} />)
  await user.click(screen.getByRole("button", { name: "Actions for Flaky upload test" }))
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }))
  await screen.findByRole("alertdialog", { name: "Delete “Flaky upload test”?" })
  await user.click(screen.getByRole("button", { name: "Delete for good" }))
  await waitFor(() => expect(onDelete).toHaveBeenCalledWith("c2"))
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pricing copy" })))
})

test("agents select and rename; deleting waits for a person", async () => {
  allowed = false
  const onDelete = vi.fn()
  render(<Threads onDelete={onDelete} />)
  const renamed = await agent.act({
    steps: [{ ref: "Conversations: rename", action: "rename", args: ["c3", "Prices"] }],
  })
  expect(renamed.ok, renamed.error?.message).toBe(true)
  await waitFor(() => expect(screen.getByRole("button", { name: "Prices" })).toBeTruthy())
  const remove = { steps: [{ ref: "Conversations: delete", action: "remove", args: ["c2"] }] }
  expect((await agent.act(remove)).ok).toBe(false)
  expect(onDelete).not.toHaveBeenCalled()
  allowed = true
  expect((await agent.act(remove)).ok).toBe(true)
  expect(onDelete).toHaveBeenCalledWith("c2")
  const missing = await agent.act({ steps: [{ ref: "Conversations: rename", action: "rename", args: ["nope", "x"] }] })
  expect(missing.ok).toBe(false)
  expect(missing.error?.message).toContain('has no conversation "nope"')
})

test("server render", () => {
  const html = renderToString(<Threads />)
  expect(html).toContain("Release checklist")
  expect(html).toContain('aria-label="Actions for Pricing copy"')
})
