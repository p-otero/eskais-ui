import { act, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { MobileActionBar } from "@/components/ui/action-bar"
import { Button } from "@/components/ui/button"
import { MobileNav } from "@/components/ui/mobile-nav"

import { axeViolations } from "./axe"

const observers = new Set<FakeResizeObserver>()
const heights = new Map<string, number>()
const slotOf = (element: Element) => (element instanceof HTMLElement ? (element.dataset.slot ?? "") : "")

class FakeResizeObserver {
  readonly #notify: ResizeObserverCallback
  readonly #targets = new Set<Element>()
  constructor(notify: ResizeObserverCallback) {
    this.#notify = notify
    observers.add(this)
  }
  observe(target: Element) {
    this.#targets.add(target)
  }
  unobserve(target: Element) {
    this.#targets.delete(target)
  }
  disconnect() {
    this.#targets.clear()
  }
  notify(slot: string) {
    for (const target of this.#targets) {
      if (slotOf(target) !== slot) continue
      const height = heights.get(slot) ?? 0
      const entry = { target, borderBoxSize: [{ blockSize: height, inlineSize: 390 }], contentRect: { height } }
      this.#notify([entry as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
  }
}

const resize = (slot: string, height: number) =>
  act(() => {
    heights.set(slot, height)
    for (const observer of observers) observer.notify(slot)
  })

const pinned = document.createElement("style")

beforeEach(() => {
  observers.clear()
  heights.clear()
  vi.stubGlobal("ResizeObserver", FakeResizeObserver)
  pinned.textContent = "[data-slot=mobile-action-bar], [data-slot=mobile-nav] { position: fixed }"
  document.head.append(pinned)
})

afterEach(() => {
  pinned.remove()
  vi.unstubAllGlobals()
})

const bar = () => screen.getByRole("region", { name: "Session" })
const space = () => bar().parentElement!
const rootStyle = (name: string) => document.documentElement.style.getPropertyValue(name)
const items = [{ label: "Home", href: "#home", icon: null }]

function Bar(props: Partial<ComponentProps<typeof MobileActionBar>>) {
  return (
    <MobileActionBar label="Session" {...props}>
      <Button>Finish</Button>
    </MobileActionBar>
  )
}

test("a named region that takes its own height, kept free below what's scrolled into view", async () => {
  const { container, unmount } = render(
    <main>
      <Bar />
    </main>,
  )
  resize("mobile-action-bar", 61)
  expect(space().style.getPropertyValue("--action-bar-height")).toBe("61px")
  expect(rootStyle("scroll-padding-bottom")).toBe("61px")
  expect(rootStyle("--bottom-bar-inset")).toBe("61px")
  expect(await axeViolations(container)).toEqual([])
  unmount()
  expect(rootStyle("scroll-padding-bottom")).toBe("")
  expect(rootStyle("--bottom-bar-inset")).toBe("")
})

test("sits above a bottom navigation that mounts later, and comes down when it hides or goes", () => {
  const { rerender } = render(<Bar />)
  resize("mobile-action-bar", 61)
  rerender(
    <>
      <Bar />
      <MobileNav label="Primary" items={items} />
    </>,
  )
  resize("mobile-nav", 57)
  expect(space().style.getPropertyValue("--action-bar-nav")).toBe("57px")
  expect(rootStyle("--bottom-bar-inset")).toBe("118px")
  resize("mobile-nav", 0)
  expect(space().style.getPropertyValue("--action-bar-nav")).toBe("")
  resize("mobile-nav", 57)
  rerender(
    <>
      <Bar />
    </>,
  )
  expect(space().style.getPropertyValue("--action-bar-nav")).toBe("")
  expect(rootStyle("--bottom-bar-inset")).toBe("61px")
})

test("finds a navigation that was there first", () => {
  const { rerender } = render(<MobileNav label="Primary" items={items} />)
  rerender(
    <>
      <MobileNav label="Primary" items={items} />
      <Bar />
    </>,
  )
  resize("mobile-nav", 57)
  expect(space().style.getPropertyValue("--action-bar-nav")).toBe("57px")
})

test("a bar that isn't fixed, like on a wide screen, reserves nothing", () => {
  pinned.textContent = ""
  render(<Bar />)
  resize("mobile-action-bar", 61)
  expect(rootStyle("scroll-padding-bottom")).toBe("")
  expect(rootStyle("--bottom-bar-inset")).toBe("")
})

test("fixed only on narrow screens unless always", () => {
  const { rerender } = render(<Bar />)
  expect(bar().className).toContain("narrow:fixed")
  expect(bar().className.split(" ")).not.toContain("fixed")
  rerender(<Bar always whileTyping="hide" />)
  expect(bar().className.split(" ")).toContain("fixed")
  expect(bar().dataset.whileTyping).toBe("hide")
})

test("the server's page keeps room and hydrates cleanly", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(<Bar />)
  expect(container.querySelector("[data-slot=mobile-action-bar-space]")?.className).toContain("--action-bar-height")
  const root = await act(async () => hydrateRoot(container, <Bar />))
  expect(error).not.toHaveBeenCalled()
  act(() => root.unmount())
  container.remove()
  error.mockRestore()
})
