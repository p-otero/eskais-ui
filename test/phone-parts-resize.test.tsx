import { act, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { Shell, type ShellRoute } from "@/components/ui/shell"

import { settle } from "./overlay-helpers"

const routes: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "/inbox", mobile: true },
  { id: "tasks", label: "Tasks", href: "/tasks", mobile: true },
]

/** A screen whose width the test sets, telling every media query that listens. */
function screenWidth(narrow: boolean) {
  const listeners = new Set<() => void>()
  let matches = narrow
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return matches
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }))
  return (next: boolean) => {
    matches = next
    for (const listener of listeners) listener()
  }
}

const page = (
  <Shell routes={routes} currentHref="/tasks" brand={<span>Acme</span>}>
    <h1>Tasks</h1>
    <Button>Save</Button>
  </Shell>
)

let root: Root | undefined

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
})

test("a phone hydrates the server's HTML into its bottom bar and drawer, with no mismatch", async () => {
  const html = renderToString(page)
  screenWidth(true)
  const errors = vi.spyOn(console, "error").mockImplementation(() => {})
  const container = document.createElement("div")
  container.innerHTML = html
  document.body.append(container)
  await act(async () => {
    root = hydrateRoot(container, page)
  })
  await settle()
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy()
  expect(
    within(screen.getByRole("navigation", { name: "Bottom bar" })).getByRole("link", { name: "Tasks" }),
  ).toBeTruthy()
  expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull()
})

test("crossing the breakpoint keeps the page and its focus; a drawer left open closes with the narrow layout, as it did", async () => {
  const user = userEvent.setup({ delay: null })
  const resize = screenWidth(false)
  const container = document.createElement("div")
  document.body.append(container)
  const { createRoot } = await import("react-dom/client")
  await act(async () => {
    root = createRoot(container)
    root.render(page)
  })
  await settle()
  const save = screen.getByRole("button", { name: "Save" })
  save.focus()

  await act(async () => resize(true))
  await settle()
  expect(screen.getByRole("navigation", { name: "Bottom bar" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Save" })).toBe(save)
  expect(document.activeElement).toBe(save)

  await user.click(within(screen.getByRole("banner")).getAllByRole("button")[0]!)
  await settle()
  expect(screen.getByRole("dialog", { name: "Main" })).toBeTruthy()

  await act(async () => resize(false))
  await settle()
  expect(screen.queryByRole("navigation", { name: "Bottom bar" })).toBeNull()
  expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Save" })).toBe(save)

  await act(async () => resize(true))
  await settle()
  expect(screen.queryByRole("dialog", { name: "Main" })).toBeNull()
  expect(screen.getByRole("button", { name: "Save" })).toBe(save)
})
