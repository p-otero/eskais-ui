import { act, render, screen } from "@testing-library/react"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, expect, test, vi } from "vitest"

import {
  createScrollAreaController,
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaViewport,
} from "@/components/ui/scroll-area"
import { scrollArea } from "@/components/ui/scroll-area-primitive"

import { axeViolations } from "./axe"

const markup = `<root><viewport aria-label="Notes"><content><p>Text</p></content></viewport><scrollbar orientation="vertical"><thumb orientation="vertical"></thumb></scrollbar><corner></corner></root>`

function layOut(el: HTMLElement, sizes: { client: number; scroll: number; top?: number }) {
  let top = sizes.top ?? 0
  Object.defineProperties(el, {
    clientHeight: { configurable: true, get: () => sizes.client },
    scrollHeight: { configurable: true, get: () => sizes.scroll },
    clientWidth: { configurable: true, get: () => 100 },
    scrollWidth: { configurable: true, get: () => 100 },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value
      },
    },
  })
  el.scrollTo = ((options: ScrollToOptions) => {
    if (options.top !== undefined) top = options.top
    el.dispatchEvent(new Event("scroll"))
  }) as typeof el.scrollTo
  return {
    scrollTo(value: number) {
      top = value
      el.dispatchEvent(new Event("scroll"))
    },
  }
}

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

let views: { unmount: () => void }[] = []
afterEach(() => {
  for (const view of views) view.unmount()
  views = []
})

function mountArea(content = "<p>Text</p>") {
  const view = mount(scrollArea, {}, markup.replace("<p>Text</p>", content))
  views.push(view)
  const viewport = view.part("viewport")!
  return { view, viewport }
}

test("primitive: renders on the server", () => {
  checkServer(scrollArea, { type: "auto" }, markup)
})

test("primitive: a scroll updates the edges and the thumb in the scroll event, without waiting for a frame", () => {
  const frame = vi.spyOn(window, "requestAnimationFrame")
  const { view, viewport } = mountArea()
  const { scrollTo } = layOut(viewport, { client: 100, scroll: 400 })
  scrollTo(0)
  expect(view.root.hasAttribute("data-at-y-start")).toBe(true)
  scrollTo(150)
  expect(view.state.overflowY).toBe(true)
  expect(view.root.hasAttribute("data-at-start")).toBe(false)
  expect(view.root.hasAttribute("data-scrolling")).toBe(true)
  expect(view.root.style.getPropertyValue("--scroll-area-overflow-y-start")).toBe("150px")
  expect(view.root.style.getPropertyValue("--scroll-area-overflow-y-end")).toBe("150px")
  expect(view.root.style.getPropertyValue("--scroll-area-progress-y")).toBe("0.5")
  scrollTo(300)
  expect(view.root.hasAttribute("data-at-end")).toBe(true)
  expect(frame).not.toHaveBeenCalled()
  frame.mockRestore()
})

test("primitive: a scroller inside the viewport doesn't make it measure again", () => {
  const { view, viewport } = mountArea(`<div data-inner="">Inner</div>`)
  const { scrollTo } = layOut(viewport, { client: 100, scroll: 400 })
  scrollTo(0)
  const reads = vi.fn(() => 0)
  Object.defineProperty(viewport, "scrollTop", { configurable: true, get: reads })
  viewport.querySelector("[data-inner]")!.dispatchEvent(new Event("scroll"))
  expect(reads).not.toHaveBeenCalled()
  expect(view.root.hasAttribute("data-scrolling")).toBe(false)
})

test("primitive: an overflowing viewport with nothing focusable is a tab stop, until something focusable arrives", async () => {
  const { viewport } = mountArea()
  const { scrollTo } = layOut(viewport, { client: 100, scroll: 400 })
  expect(viewport.getAttribute("tabindex")).toBe("-1")
  scrollTo(0)
  expect(viewport.getAttribute("tabindex")).toBe("0")
  const button = document.createElement("button")
  viewport.firstElementChild!.append(button)
  await tick()
  expect(viewport.hasAttribute("tabindex")).toBe(false)
  button.disabled = true
  await tick()
  expect(viewport.getAttribute("tabindex")).toBe("0")
  button.disabled = false
  await tick()
  expect(viewport.hasAttribute("tabindex")).toBe(false)
  button.remove()
  await tick()
  expect(viewport.getAttribute("tabindex")).toBe("0")
})

test("primitive: a roving tabindex moving between rows never rescans the content", async () => {
  const rows = Array.from(
    { length: 50 },
    (_, index) => `<div tabindex="${index === 0 ? 0 : -1}">Row ${String(index)}</div>`,
  )
  const { viewport } = mountArea(rows.join(""))
  layOut(viewport, { client: 100, scroll: 4000 }).scrollTo(0)
  expect(viewport.hasAttribute("tabindex")).toBe(false)
  const scans = vi.spyOn(viewport, "querySelectorAll")
  const items = [...viewport.querySelectorAll<HTMLElement>("[tabindex]")]
  scans.mockClear()
  for (let index = 1; index < items.length; index++) {
    items[index - 1]!.tabIndex = -1
    items[index]!.tabIndex = 0
    await tick()
  }
  items.at(-1)!.tabIndex = -1
  items[0]!.tabIndex = 0
  await tick()
  expect(scans).not.toHaveBeenCalled()
  expect(viewport.hasAttribute("tabindex")).toBe(false)
  items[0]!.tabIndex = -1
  await tick()
  expect(scans).toHaveBeenCalledTimes(1)
  expect(viewport.getAttribute("tabindex")).toBe("0")
})

test("primitive: inert content holds no focus, and an authored tabindex is left alone", async () => {
  const { viewport } = mountArea(`<div><a href="#/a">A</a></div>`)
  layOut(viewport, { client: 100, scroll: 400 }).scrollTo(0)
  expect(viewport.hasAttribute("tabindex")).toBe(false)
  viewport.querySelector("div")!.setAttribute("inert", "")
  await tick()
  expect(viewport.getAttribute("tabindex")).toBe("0")
  viewport.querySelector("div")!.removeAttribute("inert")
  await tick()
  expect(viewport.hasAttribute("tabindex")).toBe(false)

  const authored = mount(scrollArea, {}, markup.replace("<viewport ", `<viewport tabindex="-1" `))
  views.push(authored)
  const own = authored.part("viewport")!
  layOut(own, { client: 100, scroll: 400 }).scrollTo(0)
  expect(own.getAttribute("tabindex")).toBe("-1")
})

test("primitive: content a modal made inert still holds focus, and keeps the viewport out of the tab order", async () => {
  // Spec: UI SDK records what its modals make inert in this registry, shared by every copy of core on a page.
  const registry: { inert?: WeakMap<Element, number> } = Reflect.get(globalThis, Symbol.for("ui-sdk.modal@2")) ?? {}
  Reflect.set(globalThis, Symbol.for("ui-sdk.modal@2"), registry)
  registry.inert ??= new WeakMap()
  const { viewport } = mountArea(`<div role="log">Deployed</div><div><button type="button">Retry</button></div>`)
  layOut(viewport, { client: 100, scroll: 400 }).scrollTo(0)
  expect(viewport.hasAttribute("tabindex")).toBe(false)
  const behind = viewport.querySelector("div:not([role])")!
  registry.inert.set(behind, 1)
  behind.setAttribute("inert", "")
  await tick()
  expect(viewport.getAttribute("tabindex")).toBe("-1")
  registry.inert.delete(behind)
  behind.removeAttribute("inert")
  await tick()
  expect(viewport.hasAttribute("tabindex")).toBe(false)
})

test("primitive: a tabindex another behaviour writes after binding wins, so the two never take turns", async () => {
  const { viewport } = mountArea(`<div><a href="#/a">A</a></div>`)
  viewport.setAttribute("tabindex", "-1")
  await tick()
  layOut(viewport, { client: 100, scroll: 400 }).scrollTo(0)
  viewport.querySelector("a")!.remove()
  await tick()
  expect(viewport.getAttribute("tabindex")).toBe("-1")
})

test("primitive: a hidden scrollbar lets presses through, and type always keeps it shown", async () => {
  const { view, viewport } = mountArea()
  layOut(viewport, { client: 100, scroll: 400 }).scrollTo(0)
  const scrollbar = view.part("scrollbar")!
  expect(scrollbar.style.pointerEvents).toBe("none")
  expect(scrollbar.getAttribute("aria-hidden")).toBe("true")
  view.root.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }))
  expect(scrollbar.hasAttribute("data-visible")).toBe(true)
  expect(scrollbar.style.pointerEvents).toBe("")

  const always = mount(scrollArea, { type: "always" }, markup)
  views.push(always)
  const fits = always.part("viewport")!
  layOut(fits, { client: 100, scroll: 100 })
  fits.append(document.createElement("p"))
  await tick()
  expect(always.part("scrollbar")!.hasAttribute("data-visible")).toBe(true)
})

const sized = (target: Element, width: number, height: number) =>
  ({
    target,
    contentRect: new DOMRect(0, 0, width, height),
    borderBoxSize: [{ inlineSize: width + 4, blockSize: height + 4 }],
  }) as unknown as ResizeObserverEntry

test("primitive: every scroll area shares one ResizeObserver, which watches a scrollbar only while its axis overflows", async () => {
  const observers: { notify: ResizeObserverCallback; targets: Set<Element> }[] = []
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly targets = new Set<Element>()
      constructor(notify: ResizeObserverCallback) {
        observers.push({ notify, targets: this.targets })
      }
      observe(target: Element) {
        this.targets.add(target)
      }
      unobserve(target: Element) {
        this.targets.delete(target)
      }
      disconnect() {
        this.targets.clear()
      }
    },
  )
  try {
    const first = mountArea()
    const second = mountArea()
    expect(observers).toHaveLength(1)
    const [{ notify, targets }] = observers as [(typeof observers)[number]]
    const scrollbar = first.view.part("scrollbar")!
    expect(targets.has(first.viewport)).toBe(true)
    expect(targets.has(first.viewport.firstElementChild!)).toBe(true)
    expect(targets.has(second.viewport)).toBe(true)
    expect(targets.has(scrollbar)).toBe(false)

    const sizes = layOut(first.viewport, { client: 100, scroll: 400 })
    act(() => notify([sized(first.viewport, 100, 100)], {} as ResizeObserver))
    await tick()
    expect(targets.has(scrollbar)).toBe(true)
    expect(targets.has(second.view.part("scrollbar")!)).toBe(false)
    act(() => notify([sized(scrollbar, 4, 96)], {} as ResizeObserver))
    expect(scrollbar.style.getPropertyValue("--scroll-area-thumb-height")).toBe("24px")

    layOut(first.viewport, { client: 100, scroll: 100 })
    sizes.scrollTo(0)
    await tick()
    expect(first.view.state.overflowY).toBe(false)
    expect(targets.has(scrollbar)).toBe(false)
    views = views.filter((view) => view !== first.view)
    first.view.unmount()
    expect(targets.has(first.viewport)).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})

test("primitive: in one resize frame, every scroll area reads its sizes before any of them writes", () => {
  const observers: ResizeObserverCallback[] = []
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(notify: ResizeObserverCallback) {
        observers.push(notify)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  try {
    const areas = [mountArea(), mountArea()]
    const log: string[] = []
    areas.forEach(({ view, viewport }, index) => {
      const sizes = { client: 100, scroll: 400 + index }
      layOut(viewport, sizes)
      Object.defineProperty(viewport, "scrollHeight", {
        configurable: true,
        get: () => {
          log.push(`read ${String(index)}`)
          return sizes.scroll
        },
      })
      const setProperty = view.root.style.setProperty.bind(view.root.style)
      view.root.style.setProperty = (...args: Parameters<CSSStyleDeclaration["setProperty"]>) => {
        log.push(`write ${String(index)}`)
        setProperty(...args)
      }
    })
    const [notify] = observers as [ResizeObserverCallback]
    act(() =>
      notify(
        areas.map(({ viewport }) => sized(viewport, 100, 100)),
        {} as ResizeObserver,
      ),
    )
    const firstWrite = log.findIndex((entry) => entry.startsWith("write"))
    expect(firstWrite).toBeGreaterThan(0)
    expect(log.slice(0, firstWrite)).toEqual(["read 0", "read 1"])
    expect(log.slice(firstWrite).some((entry) => entry.startsWith("read"))).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})

test("controller and agents scroll to either end", async () => {
  const controller = createScrollAreaController()
  render(
    <ScrollArea className="h-40" controller={controller}>
      <ScrollAreaViewport aria-label="Release notes">
        <ScrollAreaContent>
          <p>Notes</p>
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar />
      <ScrollAreaScrollbar orientation="horizontal" />
      <ScrollAreaCorner />
    </ScrollArea>,
  )
  await tick()
  const viewport = screen.getByLabelText("Release notes")
  layOut(viewport, { client: 100, scroll: 400 }).scrollTo(0)
  expect(controller.isAtStart()).toBe(true)
  act(() => controller.scrollToEnd({ behavior: "instant" }))
  expect(viewport.scrollTop).toBe(300)
  expect(controller.isAtEnd()).toBe(true)

  const agent = createAgent()
  const entry = agent.snapshot().find((item) => item.component === "scroll-area")
  expect(entry).toMatchObject({ label: "Release notes", actions: ["scrollToEnd", "scrollToStart"] })
  const result = await act(() =>
    agent.act({ steps: [{ ref: "Release notes", action: "scrollToStart", args: [{ behavior: "instant" }] }] }),
  )
  expect(result.ok).toBe(true)
  expect(viewport.scrollTop).toBe(0)
})

test("a scrollbar marked data-agent-hidden leaves its scroll area out of the snapshot", async () => {
  render(
    <ScrollArea className="h-40">
      <ScrollAreaViewport aria-label="Hidden notes">
        <p>Notes</p>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
    </ScrollArea>,
  )
  await tick()
  expect(
    createAgent()
      .snapshot()
      .some((item) => item.component === "scroll-area"),
  ).toBe(false)
})

test("a scroll area with scrollbars, the corner and a labelled viewport has no axe violations", async () => {
  const { container } = render(
    <ScrollArea className="h-40">
      <ScrollAreaViewport render={<section />} aria-label="Changelog">
        <ScrollAreaContent>
          <p>Notes</p>
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar />
      <ScrollAreaScrollbar orientation="horizontal" />
      <ScrollAreaCorner />
    </ScrollArea>,
  )
  await tick()
  expect(await axeViolations(container)).toEqual([])
})

test("a scroll area without a corner leaves its inherited size unwritten, so its content isn't restyled", () => {
  const { container } = render(
    <ScrollArea>
      <ScrollAreaViewport aria-label="Notes">
        <ScrollAreaContent>Text</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical" />
    </ScrollArea>,
  )
  const root = container.querySelector<HTMLElement>("[data-slot=scroll-area]")!
  const viewport = container.querySelector<HTMLElement>("[data-slot=scroll-area-viewport]")!
  act(() => {
    layOut(viewport, { client: 100, scroll: 400 }).scrollTo(50)
  })
  expect(root.style.getPropertyValue("--scroll-area-overflow-y-start")).toBe("50px")
  expect(root.style.getPropertyValue("--scroll-area-corner-width")).toBe("")
  expect(root.style.getPropertyValue("--scroll-area-corner-height")).toBe("")
})
