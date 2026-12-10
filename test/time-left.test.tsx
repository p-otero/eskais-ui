import { act, render, screen } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { TimeLeft } from "@/components/ui/time-left"
import { formatTimeSpan } from "@/lib/time"

import { axeViolations } from "./axe"

const now = Date.parse("2026-11-15T12:00:00Z")
const minutes = (count: number) => now + count * 60_000

afterEach(() => {
  vi.useRealTimers()
})

test("formatTimeSpan shows the largest units, the same with or without Intl.DurationFormat", () => {
  const left = 89 * 60_000 + 59_000
  expect(formatTimeSpan(left, { locale: "en-US", smallestUnit: "minute" })).toBe("1h 29m")
  expect(formatTimeSpan(-left, { locale: "en-US", smallestUnit: "minute" })).toBe("1h 29m")
  expect(formatTimeSpan(45_000, { locale: "en-US" })).toBe("45s")
  expect(formatTimeSpan(20_000, { locale: "en-US", smallestUnit: "minute" })).toBe("0m")
  expect(formatTimeSpan(left, { locale: "es-ES", style: "long", smallestUnit: "minute" })).toBe("1 hora y 29 minutos")
  const native: unknown = Reflect.get(Intl, "DurationFormat")
  Reflect.deleteProperty(Intl, "DurationFormat")
  try {
    expect(formatTimeSpan(left, { locale: "en-US", smallestUnit: "minute" })).toBe("1h 29m")
    expect(formatTimeSpan(left, { locale: "es-ES", style: "long", smallestUnit: "minute" })).toBe("1 hora y 29 minutos")
  } finally {
    Reflect.defineProperty(Intl, "DurationFormat", { value: native, configurable: true, writable: true })
  }
})

test("largestUnit keeps a long span in hours, as an SLA counts it", () => {
  const twoDays = 49 * 3_600_000 + 30 * 60_000
  expect(formatTimeSpan(twoDays, { locale: "en-US", smallestUnit: "minute" })).toBe("2d 1h")
  expect(formatTimeSpan(twoDays, { locale: "en-US", smallestUnit: "minute", largestUnit: "hour" })).toBe("49h 30m")
  expect(formatTimeSpan(twoDays, { locale: "en-US", largestUnit: "minute", maxUnits: 1 })).toBe("2,970m")
  render(
    <TimeLeft deadline={now + twoDays} now={now} locale="en-US" largestUnit="hour" labels={{ left: (text) => text }} />,
  )
  expect(screen.getByText("49h 30m")).toBeTruthy()
})

test("counts down in words, then says overdue in the destructive tone", async () => {
  render(
    <main>
      <TimeLeft deadline={minutes(89.5)} now={now} locale="en-US" timeZone="Asia/Tokyo" />
      <TimeLeft deadline={minutes(-12)} now={now} locale="en-US" timeZone="UTC" />
      <TimeLeft deadline={minutes(-3)} now={now} locale="es-ES" labels={{ overdue: () => "Incumplido" }} />
    </main>,
  )
  const left = screen.getByText("1h 29m left")
  expect(left.tagName).toBe("TIME")
  expect(left.getAttribute("datetime")).toBe("2026-11-15T13:29:30.000Z")
  // Spec: the zone is named only when it differs from the machine's; Tokyo is neither the CI's UTC nor a desk in Europe.
  expect(left.title).toBe("Nov 15, 2026, 10:29 PM GMT+9")
  expect(left.hasAttribute("data-overdue")).toBe(false)
  const overdue = screen.getByText("Overdue by 12m")
  expect(overdue.hasAttribute("data-overdue")).toBe(true)
  expect(overdue.className).toContain("text-destructive")
  expect(screen.getByText("Incumplido").dataset.overdue).toBe("")
  expect(await axeViolations(document.body)).toEqual([])
})

test("counts down on the clock without a reload, each second in the last minutes", () => {
  vi.useFakeTimers({ now })
  render(<TimeLeft deadline={minutes(89)} locale="en-US" labels={{ overdue: () => "Breached" }} />)
  const time = screen.getByText("1h 29m left")
  act(() => vi.advanceTimersByTime(61 * 60_000))
  expect(time.textContent).toBe("28m left")
  act(() => vi.advanceTimersByTime(27 * 60_000 + 15_000))
  expect(time.textContent).toBe("45s left")
  act(() => vi.advanceTimersByTime(5_000))
  expect(time.textContent).toBe("40s left")
  act(() => vi.advanceTimersByTime(41_000))
  expect(time.textContent).toBe("Breached")
  expect(time.hasAttribute("data-overdue")).toBe(true)
})

test("the server renders the deadline itself, and the browser hydrates it without a warning", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const deadline = new Date(Date.now() + 90 * 60_000).toISOString()
  const element = <TimeLeft deadline={deadline} locale="en-US" timeZone="UTC" />
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(element)
  const served = container.querySelector("time")!
  expect(served.textContent).not.toContain("left")
  expect(served.hasAttribute("data-overdue")).toBe(false)
  const root = await act(async () => hydrateRoot(container, element))
  expect(container.querySelector("time")?.textContent).toMatch(/^1h (29|30)m left$/u)
  expect(error).not.toHaveBeenCalled()
  act(() => root.unmount())
  container.remove()
  error.mockRestore()
})

test("smallestUnit minute keeps whole minutes to the end, rounded down, as an SLA wants", () => {
  vi.useFakeTimers({ now })
  render(
    <TimeLeft deadline={minutes(89.9)} locale="en-US" smallestUnit="minute" labels={{ overdue: () => "Breached" }} />,
  )
  const time = screen.getByText("1h 29m left")
  act(() => vi.advanceTimersByTime(81 * 60_000))
  expect(time.textContent).toBe("8m left")
  act(() => vi.advanceTimersByTime(8 * 60_000 + 30_000))
  expect(time.textContent).toBe("0m left")
  act(() => vi.advanceTimersByTime(30_000))
  expect(time.textContent).toBe("Breached")
})
