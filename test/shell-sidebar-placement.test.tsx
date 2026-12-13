import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { InboxIcon, SquareIcon } from "lucide-react"
import { afterEach, expect, test, vi } from "vitest"

import { AccountMenu } from "@/components/ui/account-menu"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Shell, type ShellProps, type ShellRoute } from "@/components/ui/shell"
import { SidebarBrand } from "@/components/ui/sidebar"

import { axeViolations } from "./axe"
import { hoverPastDelay } from "./hover-tooltip"
import { settle } from "./overlay-helpers"

const agent = createAgent()

const routes: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "/inbox", icon: InboxIcon, group: "work" },
  { id: "tasks", label: "Tasks", href: "/tasks", icon: SquareIcon, group: "work" },
]

function AppShell(props: Partial<ShellProps>) {
  return (
    <Shell
      routes={routes}
      currentHref="/tasks"
      brand={
        <SidebarBrand
          icon={<SquareIcon />}
          title="Acme"
          subtitle="Enterprise"
          label="Switch workspace: Acme"
          menu={
            <>
              <DropdownMenuItem value="acme">Acme</DropdownMenuItem>
              <DropdownMenuItem value="globex">Globex</DropdownMenuItem>
            </>
          }
        />
      }
      sidebarFooter={
        <AccountMenu
          placement="sidebar"
          user={{ name: "Ana Ruiz", email: "ana@acme.example" }}
          labels={{ signOut: "Sign out" }}
          onSignOut={() => {}}
        />
      }
      {...props}
    >
      <h1>Tasks</h1>
    </Shell>
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

test("by default the sidebar spans the full height, headed by the brand, and the topbar sits over the main column", async () => {
  const { container } = render(<AppShell />)
  await settle()
  const body = container.querySelector('[data-slot="shell-body"]')!
  expect(body.getAttribute("data-sidebar-placement")).toBe("full-height")
  expect([...body.children].map((child) => child.getAttribute("data-slot"))).toEqual(["shell-sidebar", "shell-column"])
  const column = body.lastElementChild!
  expect(column.firstElementChild?.getAttribute("data-slot")).toBe("topbar")
  expect(column.contains(screen.getByRole("main"))).toBe(true)

  const sidebar = screen.getByRole("navigation", { name: "Main" })
  const header = sidebar.querySelector('[data-slot="sidebar-header"]')!
  expect(within(header as HTMLElement).getByRole("button", { name: "Switch workspace: Acme" })).toBeTruthy()
  expect(sidebar.querySelector('[data-slot="sidebar-footer"]')?.textContent).toContain("Ana Ruiz")

  expect(within(screen.getByRole("banner")).queryByRole("button", { name: "Switch workspace: Acme" })).toBeNull()
  expect(screen.getAllByRole("banner")).toHaveLength(1)
  expect(sidebar.contains(screen.getByRole("banner"))).toBe(false)
  expect(await axeViolations(container)).toEqual([])
})

test("the brand's switcher opens its menu", async () => {
  render(<AppShell />)
  await settle()
  await userEvent.click(screen.getByRole("button", { name: "Switch workspace: Acme" }))
  expect(await screen.findByRole("menuitem", { name: "Globex" })).toBeTruthy()
})

test("in the rail the brand and the account keep only their icon, named in a tooltip, and still open", async () => {
  render(<AppShell defaultCollapsed />)
  await settle()
  const sidebar = screen.getByRole("navigation", { name: "Main" })
  expect(sidebar.hasAttribute("data-collapsed")).toBe(true)
  const brand = within(sidebar).getByRole("button", { name: "Switch workspace: Acme" })
  expect(brand.querySelector('[data-slot="sidebar-brand-icon"]')).not.toBeNull()
  const account = within(sidebar).getByRole("button", { name: "Account: Ana Ruiz" })
  const user = userEvent.setup()
  await hoverPastDelay(user, brand)
  expect(screen.getByRole("tooltip")).toBeTruthy()
  await user.click(account)
  expect(await screen.findByRole("menuitem", { name: "Sign out" })).toBeTruthy()
})

test("an agent finds the switcher and the account by name", async () => {
  render(<AppShell />)
  await settle()
  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label)
  expect(labels).toContain("Switch workspace: Acme")
  expect(labels).toContain("Account: Ana Ruiz")
  expect(labels.filter((label) => label === "Switch workspace: Acme")).toHaveLength(1)
  const result = await agent.act({
    steps: [{ ref: "Switch workspace: Acme", action: "press", args: ["Globex"] }],
  })
  expect(result.ok, result.error?.message).toBe(true)
})

test('sidebarPlacement="below-topbar" keeps the topbar across the width with the brand after the trigger', async () => {
  const { container } = render(<AppShell sidebarPlacement="below-topbar" />)
  await settle()
  const shell = container.querySelector('[data-slot="shell"]')!
  const topbar = shell.querySelector(':scope > [data-slot="topbar"]')!
  expect(topbar).not.toBeNull()
  expect(within(topbar as HTMLElement).getByRole("button", { name: "Switch workspace: Acme" })).toBeTruthy()
  const sidebar = screen.getByRole("navigation", { name: "Main" })
  expect(within(sidebar).queryByRole("button", { name: "Switch workspace: Acme" })).toBeNull()
  expect(container.querySelector('[data-slot="shell-sidebar"]')?.className).toContain("top-(--topbar-height)")
})

test("a collapsed hide sidebar hands the brand to the topbar", async () => {
  const { container } = render(<AppShell collapse="hide" defaultCollapsed />)
  await settle()
  expect(container.querySelector('[data-slot="shell-topbar-brand"]')).toBeNull()
  const topbar = container.querySelector('[data-slot="topbar"]') as HTMLElement
  expect(within(topbar).getByRole("button", { name: "Switch workspace: Acme" })).toBeTruthy()
})

test("the narrow drawer shows the same brand and footer, named by the sidebar's label", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("47.5rem"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  render(<AppShell />)
  await settle()
  await userEvent.click(screen.getByRole("button", { name: "Open navigation" }))
  const drawer = await screen.findByRole("dialog", { name: "Main" })
  expect(within(drawer).getByRole("button", { name: "Switch workspace: Acme" })).toBeTruthy()
  expect(within(drawer).getByRole("button", { name: "Account: Ana Ruiz" })).toBeTruthy()
})

test("the server renders the topbar's copy of the brand for narrow screens only, through CSS", async () => {
  const { renderToString } = await import("react-dom/server")
  const html = renderToString(<AppShell />)
  expect(html).toContain('data-slot="shell-topbar-brand"')
  expect(html).toMatch(/data-slot="shell-topbar-brand" class="hidden min-w-0 narrow:flex"/)
})

test("on a narrow screen the topbar shows the brand", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("47.5rem"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  render(<AppShell />)
  await settle()
  expect(within(screen.getByRole("banner")).getByRole("button", { name: "Switch workspace: Acme" })).toBeTruthy()
})
