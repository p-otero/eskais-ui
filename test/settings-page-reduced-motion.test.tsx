import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { SettingsPage, SettingsRow, SettingsSection } from "@/components/ui/settings-page"
import { Switch } from "@/components/ui/switch"

const LOCATION = "location"

type Observed = { callback: IntersectionObserverCallback; elements: Element[] }
let observers: Observed[] = []
const tops = new Map<string, number>()

beforeEach(() => {
  observers = []
  tops.clear()
  vi.useFakeTimers()
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      entry: Observed
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback, elements: [] }
        observers.push(this.entry)
      }
      observe(element: Element) {
        this.entry.elements.push(element)
      }
      disconnect() {}
    },
  )
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return { top: tops.get(this.id) ?? 0 } as DOMRect
  })
  // An instant jump, as with reduced motion: it has ended before the observer reports anything.
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {
    dispatchEvent(new Event("scrollend"))
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function intersect(ids: readonly string[]) {
  const observer = observers.at(-1)!
  const entries = observer.elements.map((target) => ({ target, isIntersecting: ids.includes(target.id) }))
  act(() => observer.callback(entries as unknown as IntersectionObserverEntry[], {} as IntersectionObserver))
}

function Settings() {
  return (
    <SettingsPage>
      {["account", "security", "posture"].map((id) => (
        <SettingsSection key={id} id={id} title={id[0]!.toUpperCase() + id.slice(1)}>
          <SettingsRow label={`${id} alerts`}>
            <Switch />
          </SettingsRow>
        </SettingsSection>
      ))}
    </SettingsPage>
  )
}

const current = () =>
  within(screen.getByRole("navigation", { name: "Settings sections" }))
    .getAllByRole("link")
    .find((link) => link.getAttribute("aria-current") === LOCATION)?.textContent

test("with reduced motion, a late report from the bottom of the page doesn't take the current section from the one pressed", () => {
  render(<Settings />)
  fireEvent.click(screen.getByRole("link", { name: "Security" }))
  expect(current()).toBe("Security")

  intersect(["posture"])
  expect(current()).toBe("Security")

  tops.set("security", -240)
  intersect(["posture"])
  expect(current()).toBe("Posture")
})

test("a second jump isn't released early by the first jump's timer", () => {
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {})
  render(<Settings />)
  fireEvent.click(screen.getByRole("link", { name: "Security" }))
  act(() => vi.advanceTimersByTime(600))
  fireEvent.click(screen.getByRole("link", { name: "Account" }))
  act(() => vi.advanceTimersByTime(500))

  intersect(["posture"])
  expect(current()).toBe("Account")
})

test("a jump still scrolling after a second keeps its section marked until the page stops", () => {
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {})
  tops.set("posture", 2000)
  render(<Settings />)
  fireEvent.click(screen.getByRole("link", { name: "Posture" }))

  tops.set("posture", 900)
  act(() => vi.advanceTimersByTime(1000))
  intersect(["security"])
  expect(current()).toBe("Posture")

  tops.set("posture", 600)
  act(() => vi.advanceTimersByTime(2000))
  intersect(["security"])
  expect(current()).toBe("Posture")

  tops.set("posture", 900)
  intersect(["security"])
  expect(current()).toBe("Security")
})
