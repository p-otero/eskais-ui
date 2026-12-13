import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { expect, test, vi } from "vitest"

import { LiquidLens } from "@/components/ui/liquid-lens"
import { MobileNav, type MobileNavItem, type MobileNavProps } from "@/components/ui/mobile-nav"

import { axeViolations, settle } from "./overlay-helpers"

const agent = createAgent()

function Icon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
    </svg>
  )
}

const items: MobileNavItem[] = [
  { label: "Home", href: "#home", icon: <Icon /> },
  { label: "Inbox", href: "#inbox", icon: <Icon />, badge: 3, current: true },
  { label: "Projects", href: "#projects", icon: <Icon /> },
  { label: "Agents", href: "#agents", icon: <Icon /> },
]

test("is a named navigation with the current page marked and the badge in its name", async () => {
  const { container } = render(<MobileNav label="Primary" items={items} />)
  const nav = screen.getByRole("navigation", { name: "Primary" })
  const links = within(nav).getAllByRole("link")
  expect(links.map((link) => link.textContent)).toEqual(["Home", "Inbox, 3", "Projects", "Agents"])
  expect(
    within(nav)
      .getByRole("link", { name: /^Inbox\W+3$/ })
      .getAttribute("aria-current"),
  ).toBe("page")
  expect(links.filter((link) => link.hasAttribute("aria-current"))).toHaveLength(1)
  expect(within(nav).queryByRole("button", { name: "More" })).toBeNull()
  expect(nav.className).toContain("narrow:flex")
  expect(await axeViolations(container)).toEqual([])
})

test("past five, or with overflow, the fifth slot is More and opens the rest", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <MobileNav
      label="Primary"
      always
      items={[
        ...items,
        { label: "Usage", href: "#usage", icon: <Icon /> },
        { label: "Docs", href: "#docs", icon: <Icon /> },
      ]}
      overflow={[{ label: "Settings", href: "#settings", icon: <Icon />, current: false }]}
    />,
  )
  const nav = screen.getByRole("navigation", { name: "Primary" })
  expect(nav.className).not.toContain("hidden")
  expect(within(nav).getAllByRole("link")).toHaveLength(4)
  const more = within(nav).getByRole("button", { name: "More" })
  await user.click(more)
  expect(more.getAttribute("aria-expanded")).toBe("true")
  expect(
    within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Home", "Inbox, 3", "Projects", "Agents", "Usage", "Docs", "Settings"])
  expect(await axeViolations(document.body)).toEqual([])
})

test("More reads as current when the current page is inside it", () => {
  render(
    <MobileNav
      label="Primary"
      items={items.map((item) => ({ ...item, current: false }))}
      overflow={[{ label: "Settings", href: "#settings", icon: <Icon />, current: true }]}
    />,
  )
  expect(screen.getByRole("button", { name: "More" }).hasAttribute("data-current")).toBe(true)
})

test("renderLink uses the router's link", () => {
  render(
    <MobileNav
      label="Primary"
      items={items}
      renderLink={(item) => <a href={`/app${item.href?.slice(1) ?? ""}`} data-router="" aria-label={item.label} />}
    />,
  )
  expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/apphome")
})

test("an agent finds every control by name and opens More", async () => {
  render(<MobileNav label="Primary" items={items} overflow={[{ label: "Settings", href: "#s", icon: <Icon /> }]} />)
  await settle()
  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  }
  const result = await act(() => agent.act({ steps: [{ ref: "Primary", action: "setValue", args: ["more"] }] }))
  expect(result.ok, result.error?.message).toBe(true)
  expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy()
})

const five: MobileNavItem[] = [...items, { label: "Wellness", href: "#wellness", icon: <Icon /> }]

test("five routes and no overflow fill all five slots, without More", () => {
  render(<MobileNav label="Primary" always items={five} />)
  const nav = screen.getByRole("navigation", { name: "Primary" })
  expect(
    within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Home", "Inbox, 3", "Projects", "Agents", "Wellness"])
  expect(within(nav).queryByRole("button", { name: "More" })).toBeNull()
})

test("five routes with overflow keep four in the bar, and More opens the fifth before the overflow", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <MobileNav
      label="Primary"
      always
      items={five}
      overflow={[{ label: "Settings", href: "#settings", icon: <Icon /> }]}
    />,
  )
  const nav = screen.getByRole("navigation", { name: "Primary" })
  expect(within(nav).getAllByRole("link")).toHaveLength(4)
  await user.click(within(nav).getByRole("button", { name: "More" }))
  await settle()
  const links = within(nav)
    .getAllByRole("link")
    .map((link) => link.textContent)
  expect(links.slice(4)).toEqual(["Wellness", "Settings"])
})

test("labels never truncate: they step down to the meta size and wrap instead", () => {
  render(<MobileNav label="Primary" always items={five} />)
  const labels = document.querySelectorAll("[data-slot=mobile-nav-label]")
  expect(labels).toHaveLength(5)
  for (const label of labels) {
    expect(label.className).not.toContain("truncate")
    expect(label.className).toContain("wrap-break-word")
    expect(label.className).toContain("@max-[4.5rem]/mobile-nav-item:text-meta")
  }
})

const floatingNav = (props: Partial<MobileNavProps> = {}) => (
  <MobileNav label="Primary" variant="floating" always items={items} {...props} />
)

const lenses = () => document.querySelectorAll("#eskais-liquid-lens").length

const pillOf = (nav: HTMLElement) => nav.querySelector<HTMLElement>("[data-slot=mobile-nav-pill]")!

test("floating: a pill of liquid glass whose indicator sits on the current slot", async () => {
  const { container, rerender } = render(floatingNav())
  const nav = screen.getByRole("navigation", { name: "Primary" })
  expect(nav.dataset.mobileNav).toBe("floating")
  expect(nav.dataset.material).toBe("liquid")
  expect(nav.className).toContain("h-(--mobile-nav-offset)")
  expect(pillOf(nav).style.getPropertyValue("--mobile-nav-slots")).toBe("4")
  expect(pillOf(nav).style.getPropertyValue("--mobile-nav-current")).toBe("1")
  const indicator = nav.querySelector("[data-slot=mobile-nav-indicator]")!
  expect(indicator.className).toContain("motion-reduce:transition-none")
  expect(indicator.className).not.toContain(" opacity-0")
  expect(await axeViolations(container)).toEqual([])

  rerender(floatingNav({ material: "surface", items: items.map((item) => ({ ...item, current: false })) }))
  expect(nav.dataset.material).toBe("surface")
  expect(nav.querySelector("[data-slot=mobile-nav-indicator]")!.className).toContain("opacity-0")
})

test("floating: five routes stay beside More, four with an action, and More holds the indicator for the rest", () => {
  const settings = { label: "Settings", href: "#settings", icon: <Icon />, current: true }
  const { rerender } = render(
    floatingNav({ items: five.map((item) => ({ ...item, current: false })), overflow: [settings] }),
  )
  const nav = screen.getByRole("navigation", { name: "Primary" })
  expect(within(nav).getAllByRole("link")).toHaveLength(5)
  expect(within(nav).getByRole("button", { name: "More" })).toBeTruthy()
  expect(pillOf(nav).style.getPropertyValue("--mobile-nav-slots")).toBe("6")
  expect(pillOf(nav).style.getPropertyValue("--mobile-nav-current")).toBe("5")

  rerender(floatingNav({ items: five, overflow: [settings], action: { label: "Search", icon: <Icon />, href: "#s" } }))
  expect(pillOf(nav).style.getPropertyValue("--mobile-nav-slots")).toBe("5")
  expect(within(nav).getByRole("link", { name: "Search" }).getAttribute("href")).toBe("#s")
})

test("floating: the glass is no ancestor of anything, so a panel never nests one blur in another", () => {
  render(floatingNav({ action: { label: "Search", icon: <Icon />, onClick: () => {} } }))
  const surfaces = document.querySelectorAll("[data-slot=mobile-nav-surface]")
  expect(surfaces).toHaveLength(2)
  for (const surface of surfaces) expect(surface.childElementCount).toBe(0)
})

test("bar: no action, no material, no glass", () => {
  render(<MobileNav label="Primary" always items={items} action={{ label: "Search", icon: <Icon /> }} />)
  const nav = screen.getByRole("navigation", { name: "Primary" })
  expect(nav.dataset.mobileNav).toBe("bar")
  expect(nav.dataset.material).toBeUndefined()
  expect(within(nav).queryByRole("button", { name: "Search" })).toBeNull()
  expect(document.querySelector("[data-slot=mobile-nav-surface]")).toBeNull()
})

test("floating: an agent presses the action by name and opens More", async () => {
  const onClick = vi.fn<() => void>()
  render(
    floatingNav({
      overflow: [{ label: "Settings", href: "#s", icon: <Icon /> }],
      action: { label: "Search", icon: <Icon />, onClick },
    }),
  )
  await settle()
  for (const entry of agent
    .snapshot()
    .filter((candidate) => !candidate.offPage && candidate.component !== "more" && candidate.component !== "closed")) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  }
  const result = await act(() =>
    agent.act({
      steps: [
        { ref: "Search", action: "press" },
        { ref: "Primary", action: "setValue", args: ["more"] },
      ],
    }),
  )
  expect(result.ok, result.error?.message).toBe(true)
  expect(onClick).toHaveBeenCalledOnce()
  expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy()
})

test("floating: the server's HTML hydrates cleanly with the indicator in place", async () => {
  const nav = floatingNav({ action: { label: "Search", icon: <Icon />, onClick: () => {} } })
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(nav)
  expect(container.innerHTML).toContain("--mobile-nav-current:1")
  expect(container.querySelector("[data-slot=liquid-lens]")).toBeNull()
  const errors: unknown[] = []
  let root: Root | undefined
  await act(async () => {
    root = hydrateRoot(container, nav, { onRecoverableError: (error) => errors.push(error) })
  })
  expect(errors).toEqual([])
  await act(async () => root?.unmount())
  container.remove()
})

test("however many lenses are mounted, the page has one", () => {
  vi.stubGlobal("navigator", { ...navigator, userAgentData: { brands: [{ brand: "Chromium" }] } })
  const first = render(<LiquidLens />)
  render(floatingNav())
  expect(lenses()).toBe(1)
  first.unmount()
  expect(lenses()).toBe(1)
  vi.unstubAllGlobals()
})

test("a short label shows in the slot and in More, and the name keeps the label that contains it", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <MobileNav
      label="Primary"
      always
      items={[
        { label: "Purchase orders", shortLabel: "Orders", href: "#orders", icon: <Icon />, badge: 2 },
        { label: "Home", shortLabel: "Home", href: "#home", icon: <Icon /> },
      ]}
      overflow={[
        { label: "Account settings", shortLabel: "Settings", href: "#settings", icon: <Icon /> },
        { label: "Knowledge base", shortLabel: "Docs", href: "#docs", icon: <Icon /> },
      ]}
    />,
  )
  const nav = screen.getByRole("navigation", { name: "Primary" })
  const orders = within(nav).getByRole("link", { name: /^Purchase orders\W+2$/ })
  expect(orders.querySelector("[data-slot='mobile-nav-label']")?.textContent).toBe("Orders")
  const home = within(nav).getByRole("link", { name: "Home" })
  expect(home.querySelector("[data-slot='mobile-nav-label']")?.getAttribute("aria-hidden")).toBeNull()
  await user.click(within(nav).getByRole("button", { name: "More" }))
  const settings = within(nav).getByRole("link", { name: "Account settings" })
  expect(within(settings).getByText("Settings").getAttribute("aria-hidden")).toBe("true")
  const docs = within(nav).getByRole("link", { name: "Docs", description: "Knowledge base" })
  expect(within(docs).getByText("Docs").getAttribute("aria-hidden")).toBeNull()
  expect(await axeViolations(document.body)).toEqual([])
})
