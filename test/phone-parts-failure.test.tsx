import { render, screen, within } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"

import { Shell, type ShellRoute } from "@/components/ui/shell"

vi.mock("@/components/ui/mobile-nav", () => Promise.reject(new Error("The chunk failed to load.")))
vi.mock("@/components/ui/sidebar-drawer", () => Promise.reject(new Error("The chunk failed to load.")))

const routes: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "/inbox", mobile: true },
  { id: "tasks", label: "Tasks", href: "/tasks", mobile: true },
]

afterEach(() => {
  vi.unstubAllGlobals()
})

test("on a narrow screen whose bottom bar and drawer failed to load, the page renders and the sidebar still navigates", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  render(
    <Shell routes={routes} currentHref="/tasks" brand={<span>Acme</span>}>
      <h1>Tasks</h1>
    </Shell>,
  )
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy()
  expect(screen.queryByRole("navigation", { name: "Bottom bar" })).toBeNull()
  const sidebar = screen.getByRole("navigation", { name: "Main" })
  expect(within(sidebar).getByRole("link", { name: "Inbox" }).getAttribute("href")).toBe("/inbox")
  expect(within(sidebar).getByRole("link", { name: "Tasks" }).getAttribute("aria-current")).toBe("page")
})
