import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, test, vi } from "vitest"

import type { ShellRoute } from "@/components/ui/shell"

const chunk = vi.hoisted(() => ({ loads: [] as (() => void)[], fails: false }))

vi.mock("@/components/ui/shell-search-body", async (original) => {
  await new Promise<void>((resolve) => {
    chunk.loads.push(resolve)
  })
  if (chunk.fails) throw new Error("The chunk failed to load.")
  return original()
})

const arrives = async (fails: boolean) => {
  await waitFor(() => {
    expect(chunk.loads.length).toBeGreaterThan(0)
  })
  chunk.fails = fails
  await act(async () => {
    for (const load of chunk.loads.splice(0)) load()
    await vi.dynamicImportSettled()
  })
}

const routes: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "/inbox" },
  { id: "tasks", label: "Tasks", href: "/tasks" },
  { id: "settings", label: "Settings", href: "/settings" },
]

test("a palette opened before its list has loaded keeps what is typed, says a failed load and hands the text over", async () => {
  // Imported here, after the setup's `loadLazyModules`, so the palette's list hasn't loaded.
  const { Shell } = await import("@/components/ui/shell")
  const followed = vi.fn()
  const searched = vi.fn()
  const user = userEvent.setup()
  render(<Shell routes={routes} currentHref="/tasks" onNavigate={followed} onSearchQueryChange={searched} />)

  await user.keyboard("{Control>}k{/Control}")
  const dialog = await screen.findByRole("dialog", { name: "Command palette" })
  const early = within(dialog).getByRole("textbox", { name: "Find a page or command" })
  await waitFor(() => {
    expect(document.activeElement).toBe(early)
  })
  await user.keyboard("set")
  expect(early).toHaveProperty("value", "set")
  expect(within(dialog).queryByRole("option")).toBeNull()

  await arrives(true)
  expect(within(dialog).getByRole("alert").textContent).toContain("The palette couldn't load")
  expect(within(dialog).getByRole("textbox", { name: "Find a page or command" })).toHaveProperty("value", "set")

  await user.click(within(dialog).getByRole("button", { name: "Try again" }))
  await arrives(false)
  const input = await within(dialog).findByRole("combobox", { name: "Find a page or command" })
  expect(input).toHaveProperty("value", "set")
  expect(searched.mock.lastCall?.[0]).toBe("set")
  await waitFor(() => {
    expect(document.activeElement).toBe(input)
  })
  expect(within(dialog).queryByRole("option", { name: "Inbox" })).toBeNull()

  await user.keyboard("{Enter}")
  expect(followed).toHaveBeenCalledWith("/settings", expect.objectContaining({ id: "settings" }))
})
