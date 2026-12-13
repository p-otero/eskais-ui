import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"

import { Sidebar, SidebarGroup, SidebarItem } from "@/components/ui/sidebar"

import { axeViolations } from "./axe"
import { settle } from "./overlay-helpers"

const agent = createAgent()

function Icon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
    </svg>
  )
}

function RouterLink({ to, children, ...props }: { to: string; children?: ReactNode }) {
  return (
    <a href={`#${to}`} data-router="" {...props}>
      {children}
    </a>
  )
}

function Main(props: Partial<Parameters<typeof Sidebar>[0]>) {
  return (
    <Sidebar label="Main" header={<span>Acme</span>} {...props}>
      <SidebarGroup label="Workspace">
        <SidebarItem href="#/" icon={<Icon />} current>
          Overview
        </SidebarItem>
        <SidebarItem render={<RouterLink to="/projects" />} icon={<Icon />} badge={3}>
          Projects
        </SidebarItem>
      </SidebarGroup>
      <SidebarGroup label="Account">
        <SidebarItem href="#/settings" icon={<Icon />}>
          Settings
        </SidebarItem>
      </SidebarGroup>
    </Sidebar>
  )
}

function mockNarrow(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

afterEach(() => vi.unstubAllGlobals())

test("a sidebar is a named navigation landmark with groups and a current item", async () => {
  const { container } = render(<Main />)
  await settle()
  const nav = screen.getByRole("navigation", { name: "Main" })
  expect(screen.getByRole("list", { name: "Workspace" })).toBeTruthy()
  const overview = screen.getByRole("link", { name: "Overview" })
  expect(overview.getAttribute("aria-current")).toBe("page")
  expect(screen.getByRole("link", { name: /Settings/ }).hasAttribute("aria-current")).toBe(false)
  const projects = screen.getByRole("link", { name: /Projects/ })
  expect(projects.getAttribute("href")).toBe("#/projects")
  expect(projects.hasAttribute("data-router")).toBe(true)
  expect(nav.contains(projects)).toBe(true)
  expect(await axeViolations(container)).toEqual([])
})

test("the toggle collapses it to a rail of items named by tooltips, and expands it again", async () => {
  const user = userEvent.setup({ delay: null })
  const onCollapsedChange = vi.fn()
  const { container } = render(<Main onCollapsedChange={onCollapsedChange} />)
  await settle()
  const toggle = screen.getByRole("button", { name: "Collapse sidebar" })
  expect(toggle.getAttribute("aria-expanded")).toBe("true")

  await user.click(toggle)
  expect(onCollapsedChange).toHaveBeenLastCalledWith(true, expect.objectContaining({ reason: "trigger-press" }))
  const nav = screen.getByRole("navigation", { name: "Main" })
  expect(nav.hasAttribute("data-collapsed")).toBe(true)
  expect(screen.getByRole("button", { name: "Expand sidebar" }).getAttribute("aria-expanded")).toBe("false")
  const tips = screen.getAllByRole("tooltip", { hidden: true })
  expect(tips.map((tip) => tip.textContent)).toEqual(["Expand sidebar", "Overview", "Projects", "Settings"])
  expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Overview" }).getAttribute("aria-current")).toBe("page")
  expect(await axeViolations(container)).toEqual([])

  await user.click(screen.getByRole("button", { name: "Expand sidebar" }))
  expect(nav.hasAttribute("data-collapsed")).toBe(false)
  expect(screen.getAllByRole("tooltip", { hidden: true }).map((tip) => tip.textContent)).toEqual(["Collapse sidebar"])
})

test("a controlled sidebar follows the app, and collapsible={false} has no toggle", async () => {
  const { rerender } = render(<Main collapsed />)
  await settle()
  expect(screen.getByRole("navigation").hasAttribute("data-collapsed")).toBe(true)
  rerender(<Main collapsed={false} />)
  expect(screen.getByRole("navigation").hasAttribute("data-collapsed")).toBe(false)
  rerender(<Main collapsible={false} />)
  expect(screen.queryByRole("button", { name: "Collapse sidebar" })).toBeNull()
})

test("on a narrow screen it opens in a drawer that closes when a link is followed", async () => {
  mockNarrow(true)
  const user = userEvent.setup({ delay: null })
  const { baseElement } = render(<Main labels={{ open: "Open menu" }} />)
  await settle()
  expect(screen.queryByRole("navigation")).toBeNull()
  await user.click(screen.getByRole("button", { name: "Open menu" }))
  await settle()
  const drawer = screen.getByRole("dialog", { name: "Main" })
  expect(drawer.contains(screen.getByRole("navigation", { name: "Main" }))).toBe(true)
  expect(screen.queryByRole("button", { name: "Collapse sidebar" })).toBeNull()
  expect(await axeViolations(baseElement)).toEqual([])

  await user.click(screen.getByRole("link", { name: /Settings/ }))
  await settle(50)
  expect(screen.queryByRole("dialog", { name: "Main" })).toBeNull()
})

test("density gives the sidebar its own data-density, and follows the page when left out", async () => {
  const { rerender } = render(<Main />)
  await settle()
  expect(screen.getByRole("navigation").hasAttribute("data-density")).toBe(false)
  rerender(<Main density="compact" />)
  expect(screen.getByRole("navigation").getAttribute("data-density")).toBe("compact")
  rerender(<Main density="default" />)
  expect(screen.getByRole("navigation").getAttribute("data-density")).toBe("default")
})

test("on a narrow screen the drawer takes the sidebar's density, title and close button included", async () => {
  mockNarrow(true)
  const user = userEvent.setup({ delay: null })
  render(<Main density="compact" />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Open navigation" }))
  await settle()
  const drawer = screen.getByRole("dialog", { name: "Main" })
  expect(drawer.closest("[data-density]")?.getAttribute("data-density")).toBe("compact")
  expect(screen.getByRole("navigation", { name: "Main" }).getAttribute("data-density")).toBe("compact")
})

test("compact group knobs mark the root, and a length sets the token for every group", async () => {
  const { rerender } = render(<Main groupGap="compact" groupHeaderHeight="compact" />)
  await settle()
  const nav = screen.getByRole("navigation")
  expect(nav.getAttribute("data-group-gap")).toBe("compact")
  expect(nav.getAttribute("data-group-header")).toBe("compact")
  expect(nav.style.getPropertyValue("--sidebar-group-gap")).toBe("")

  rerender(<Main groupGap="var(--gap-inline)" groupHeaderHeight="1.5rem" />)
  expect(nav.hasAttribute("data-group-gap")).toBe(false)
  expect(nav.hasAttribute("data-group-header")).toBe(false)
  expect(nav.style.getPropertyValue("--sidebar-group-gap")).toBe("var(--gap-inline)")
  expect(nav.style.getPropertyValue("--sidebar-group-header-height")).toBe("1.5rem")

  rerender(<Main groupGap="default" groupHeaderHeight="default" />)
  expect(nav.hasAttribute("data-group-gap")).toBe(false)
  expect(nav.style.getPropertyValue("--sidebar-group-gap")).toBe("")
  expect(nav.style.getPropertyValue("--sidebar-group-header-height")).toBe("")
})

test("an agent collapses and expands the sidebar by name", async () => {
  render(<Main />)
  await settle()
  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  }
  const entry = components.find((candidate) => candidate.component === "sidebar")
  expect(entry?.label).toBe("Main")
  expect(entry?.actions).toEqual(expect.arrayContaining(["collapse", "expand"]))

  const collapsed = await act(() => agent.act({ steps: [{ ref: "Main", action: "collapse" }] }))
  expect(collapsed.ok, collapsed.error?.message).toBe(true)
  expect(screen.getByRole("navigation", { name: "Main" }).hasAttribute("data-collapsed")).toBe(true)
  for (const rail of agent
    .snapshot()
    .filter((candidate) => !candidate.offPage && candidate.component !== "more" && candidate.component !== "closed")) {
    expect(rail.label, `${rail.component} ${rail.ref} has no name`).toBeTruthy()
  }
  const expanded = await act(() => agent.act({ steps: [{ ref: "Main", action: "expand" }] }))
  expect(expanded.ok, expanded.error?.message).toBe(true)
  expect(screen.getByRole("navigation", { name: "Main" }).hasAttribute("data-collapsed")).toBe(false)
})

function Docs(props: { open?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <Sidebar label="Documentation">
      <SidebarGroup label="Get started" collapsible defaultOpen={false}>
        <SidebarItem href="#/install">Installation</SidebarItem>
      </SidebarGroup>
      <SidebarGroup label="Forms" collapsible open={props.open} onOpenChange={props.onOpenChange}>
        <SidebarItem href="#/input" current>
          Input
        </SidebarItem>
      </SidebarGroup>
    </Sidebar>
  )
}

test("the body scrolls in a ScrollArea named by the sidebar", async () => {
  render(<Main />)
  await settle()
  const nav = screen.getByRole("navigation", { name: "Main" })
  const viewport = nav.querySelector('[data-slot="scroll-area-viewport"]')
  expect(viewport?.getAttribute("aria-label")).toBe("Main")
  expect(viewport?.contains(screen.getByRole("link", { name: "Overview" }))).toBe(true)
  expect(nav.querySelector('[data-slot="scroll-area-scrollbar"]')).toBeTruthy()
})

test("a collapsible group folds its items under a button named by its label", async () => {
  const user = userEvent.setup({ delay: null })
  const { container } = render(<Docs />)
  await settle()
  const start = screen.getByRole("button", { name: "Get started" })
  expect(start.getAttribute("aria-expanded")).toBe("false")
  expect(screen.queryByRole("link", { name: "Installation" })).toBeNull()
  const forms = screen.getByRole("button", { name: "Forms" })
  expect(forms.getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByRole("list", { name: "Forms" }).contains(screen.getByRole("link", { name: "Input" }))).toBe(true)
  expect(await axeViolations(container)).toEqual([])

  await user.click(start)
  expect(start.getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByRole("link", { name: "Installation" })).toBeTruthy()

  forms.focus()
  await user.keyboard("{Enter}")
  await settle(50)
  expect(forms.getAttribute("aria-expanded")).toBe("false")
  expect(screen.queryByRole("link", { name: "Input" })).toBeNull()
  await user.keyboard(" ")
  expect(forms.getAttribute("aria-expanded")).toBe("true")
})

test("a controlled group follows open and reports presses", async () => {
  const user = userEvent.setup({ delay: null })
  const onOpenChange = vi.fn()
  const { rerender } = render(<Docs open={false} onOpenChange={onOpenChange} />)
  await settle()
  const forms = screen.getByRole("button", { name: "Forms" })
  await user.click(forms)
  expect(onOpenChange).toHaveBeenLastCalledWith(true, expect.objectContaining({ reason: "trigger-press" }))
  expect(forms.getAttribute("aria-expanded")).toBe("false")
  rerender(<Docs open onOpenChange={onOpenChange} />)
  expect(forms.getAttribute("aria-expanded")).toBe("true")
})

test("in the icon rail a collapsible group shows its items", async () => {
  render(
    <Sidebar label="Main" collapsed>
      <SidebarGroup label="Workspace" collapsible defaultOpen={false}>
        <SidebarItem href="#/" icon={<Icon />}>
          Overview
        </SidebarItem>
      </SidebarGroup>
    </Sidebar>,
  )
  await settle()
  expect(screen.queryByRole("button", { name: "Workspace" })).toBeNull()
  expect(screen.getByRole("link", { name: "Overview" })).toBeTruthy()
})

test("an agent opens and closes a collapsible group by its label", async () => {
  render(<Docs />)
  await settle()
  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  }
  const group = components.find((candidate) => candidate.label === "Get started")
  expect(group?.actions).toEqual(expect.arrayContaining(["setOpen"]))
  const opened = await act(() => agent.act({ steps: [{ ref: "Get started", action: "setOpen", args: [true] }] }))
  expect(opened.ok, opened.error?.message).toBe(true)
  expect(screen.getByRole("button", { name: "Get started" }).getAttribute("aria-expanded")).toBe("true")
  const closed = await act(() => agent.act({ steps: [{ ref: "Forms", action: "setOpen", args: [false] }] }))
  expect(closed.ok, closed.error?.message).toBe(true)
  expect(screen.getByRole("button", { name: "Forms" }).getAttribute("aria-expanded")).toBe("false")
})

test("an item's badge shares the label's baseline", () => {
  const { container } = render(<Main />)
  const badge = container.querySelector("[data-slot=sidebar-item-badge]")
  expect(badge?.textContent).toBe("3")
  expect(badge?.parentElement?.className).toContain("items-baseline")
  expect(badge?.className).toContain("tabular-nums")
})
