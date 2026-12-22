import { act, render, screen } from "@testing-library/react"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { StrictMode, useState } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { TimerBar, type TimerBarProps, type TimerBarText } from "@/components/ui/timer-bar"
import { TimerChangeReason, timerBar } from "@/components/ui/timer-bar-primitive"
import {
  adjustTimer,
  pauseTimer,
  resumeTimer,
  startTimer,
  timerRemaining,
  type CountdownTimer,
} from "@/lib/countdown-timer"

import { axeViolations } from "./axe"

const agent = createAgent()

const text: TimerBarText = {
  timer: "Rest timer",
  pause: "Pause",
  resume: "Resume",
  skip: "Skip rest",
  increase: (seconds) => `Add ${String(seconds)} seconds`,
  decrease: (seconds) => `Remove ${String(seconds)} seconds`,
  remaining: (seconds) => `${String(seconds)} seconds left`,
  finished: "Rest is over",
}

let clock = 1_900_000_000_000
const onTimerChange = vi.fn()

function Bar({
  start,
  keep = false,
  ...props
}: { start: CountdownTimer | null; keep?: boolean } & Partial<Omit<TimerBarProps, "timer">>) {
  const [timer, setTimer] = useState(start)
  return (
    <TimerBar
      timer={timer}
      durationMs={90_000}
      text={text}
      {...props}
      onTimerChange={(next, details) => {
        onTimerChange(next, { reason: details.reason, late: details.late })
        if (!keep) setTimer(next)
      }}
    />
  )
}

const time = () => screen.getByRole("timer").textContent
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const finishes = () => onTimerChange.mock.calls.filter(([, details]) => details.reason === TimerChangeReason.finish)

const heard = () => document.body.textContent

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
  act(() => void document.dispatchEvent(new Event("visibilitychange", { bubbles: true })))
}

beforeEach(() => {
  vi.useFakeTimers()
  // Each test starts a day later, so no deadline repeats one already finished.
  clock += 86_400_000
  vi.setSystemTime(clock)
  onTimerChange.mockReset()
})

afterEach(() => {
  setHidden(false)
  vi.useRealTimers()
})

test("the helpers are pure and work from an absolute deadline", () => {
  const timer = startTimer(90_000, 1000)
  expect(timer).toEqual({ status: "running", endsAt: 91_000 })
  expect(timerRemaining(timer, 31_000)).toBe(60_000)
  expect(timerRemaining(timer, 200_000)).toBe(0)
  expect(timerRemaining(null)).toBe(0)
  expect(adjustTimer(timer, 15_000, 31_000)).toEqual({ status: "running", endsAt: 106_000 })
  expect(adjustTimer(timer, 15_000, 200_000)).toEqual({ status: "running", endsAt: 215_000 })
  expect(adjustTimer(timer, -60_000, 31_000)).toBeNull()
  const paused = pauseTimer(timer, 31_000)
  expect(paused).toEqual({ status: "paused", remainingMs: 60_000 })
  expect(pauseTimer(timer, 91_000)).toBeNull()
  expect(adjustTimer({ status: "paused", remainingMs: 5000 }, -5000)).toBeNull()
  expect(resumeTimer({ status: "paused", remainingMs: 60_000 }, 500_000)).toEqual({
    status: "running",
    endsAt: 560_000,
  })
  expect(resumeTimer(timer, 31_000)).toBe(timer)
})

test("counts down each second, rounding up, and shows nothing without a timer", () => {
  const { rerender, container } = render(<Bar start={startTimer(90_000)} label="Rest" />)
  expect(time()).toBe("Rest1:30")
  advance(1000)
  expect(time()).toBe("Rest1:29")
  expect(screen.getByRole("group", { name: "Rest timer" })).toBeTruthy()
  rerender(<Bar key="none" start={null} />)
  expect(container.innerHTML).toBe("")
})

test("adjust, pause, resume and skip report the next timer and why", () => {
  render(<Bar start={startTimer(90_000)} />)
  act(() => screen.getByRole("button", { name: "Add 15 seconds" }).click())
  expect(onTimerChange).toHaveBeenLastCalledWith({ status: "running", endsAt: clock + 105_000 }, { reason: "adjust" })
  act(() => screen.getByRole("button", { name: "Pause" }).click())
  expect(onTimerChange).toHaveBeenLastCalledWith({ status: "paused", remainingMs: 105_000 }, { reason: "pause" })
  advance(30_000)
  expect(time()).toBe("1:45")
  act(() => screen.getByRole("button", { name: "Remove 15 seconds" }).click())
  act(() => screen.getByRole("button", { name: "Resume" }).click())
  expect(onTimerChange).toHaveBeenLastCalledWith(
    { status: "running", endsAt: clock + 30_000 + 90_000 },
    { reason: "resume" },
  )
  act(() => screen.getByRole("button", { name: "Skip rest" }).click())
  expect(onTimerChange).toHaveBeenLastCalledWith(null, { reason: "skip" })
  expect(screen.queryByRole("timer")).toBeNull()
})

test("taking more than is left skips, and the old deadline never finishes", () => {
  render(<Bar start={startTimer(10_000)} />)
  act(() => screen.getByRole("button", { name: "Remove 15 seconds" }).click())
  expect(onTimerChange).toHaveBeenCalledExactlyOnceWith(null, { reason: "skip" })
  advance(30_000)
  expect(finishes()).toHaveLength(0)
})

test.each([false, true])("finish fires once, with null and not late (StrictMode %s)", (strict) => {
  render(<Bar start={startTimer(3000)} keep />, { wrapper: strict ? StrictMode : undefined })
  advance(2999)
  expect(onTimerChange).not.toHaveBeenCalled()
  advance(1)
  expect(finishes()).toEqual([[null, { reason: "finish", late: undefined }]])
  expect(time()).toBe("0:00")
  advance(60_000)
  expect(finishes()).toHaveLength(1)
})

test("once per deadline across a remount and in another bar, but again for another deadline or id", () => {
  const timer = startTimer(3000)
  const first = render(<Bar start={timer} keep />)
  advance(3000)
  first.unmount()
  render(<Bar start={timer} keep />)
  render(<Bar start={timer} keep />)
  expect(finishes()).toHaveLength(1)
  render(<Bar start={timer} id="other" keep />)
  expect(finishes()).toHaveLength(2)
  render(<Bar start={startTimer(2000)} keep />)
  advance(2000)
  expect(finishes()).toHaveLength(3)
})

test("remounted while it runs, it finishes once, at its deadline", () => {
  const timer = startTimer(3000)
  const first = render(<Bar start={timer} />)
  advance(1000)
  first.unmount()
  render(<Bar start={timer} />)
  advance(2000)
  expect(finishes()).toEqual([[null, { reason: "finish", late: undefined }]])
})

test("late: expired before it mounted, as a timer kept across a reload is", () => {
  render(<Bar start={{ status: "running", endsAt: clock - 5000 }} />)
  expect(finishes()).toEqual([[null, { reason: "finish", late: true }]])
})

test("late: the deadline passed while the page was hidden, and it waits for the page to show", () => {
  render(<Bar start={startTimer(3000)} />)
  setHidden(true)
  advance(10_000)
  expect(finishes()).toHaveLength(0)
  setHidden(false)
  expect(finishes()).toEqual([[null, { reason: "finish", late: true }]])
})

test("late: a suspended tab whose timeout runs long after the deadline", () => {
  render(<Bar start={startTimer(3000)} />)
  vi.setSystemTime(clock + 60_000)
  advance(1000)
  expect(finishes()).toEqual([[null, { reason: "finish", late: true }]])
})

test("a page hidden and shown before the deadline isn't late, and the time catches up", () => {
  render(<Bar start={startTimer(60_000)} />)
  setHidden(true)
  advance(20_000)
  setHidden(false)
  expect(time()).toBe("0:40")
  advance(40_000)
  expect(finishes()).toEqual([[null, { reason: "finish", late: undefined }]])
})

test("pageshow after the back/forward cache reads the clock again", () => {
  render(<Bar start={startTimer(60_000)} />)
  vi.setSystemTime(clock + 30_000)
  act(() => void window.dispatchEvent(new Event("pageshow")))
  expect(time()).toBe("0:30")
})

test("a clock set forward is noticed on the next tick", () => {
  render(<Bar start={startTimer(60_000)} />)
  vi.setSystemTime(clock + 20_000)
  advance(1000)
  expect(time()).toBe("0:39")
})

test("announces the last ten seconds and the end, once each, never on the first render", async () => {
  const { unmount } = render(<Bar start={startTimer(12_000)} keep />)
  const said: string[] = []
  const observer = new MutationObserver(() => said.push(heard()))
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  for (let second = 0; second < 14; second += 1) await act(() => vi.advanceTimersByTimeAsync(1000))
  observer.disconnect()
  const joined = said.join("\n")
  expect(joined).toContain("10 seconds left")
  expect(joined).toContain("Rest is over")
  expect(joined).not.toMatch(/\b[1-9] seconds left/)
  unmount()
})

test("a timer that mounts in its last seconds says nothing until it ends", async () => {
  render(<Bar start={startTimer(5000)} keep />)
  await act(() => vi.advanceTimersByTimeAsync(2000))
  expect(document.body.textContent).not.toContain("seconds left")
})

test("the server and the first client render agree, whatever the time", async () => {
  const timer = startTimer(60_000)
  const element = <Bar start={timer} durationMs={60_000} />
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(element)
  vi.setSystemTime(clock + 25_000)
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  let root: ReturnType<typeof hydrateRoot> | undefined
  act(() => {
    root = hydrateRoot(container, element)
  })
  expect(error).not.toHaveBeenCalled()
  expect(time()).toBe("0:35")
  act(() => root?.unmount())
  container.remove()
  error.mockRestore()
})

test("primitive: renders on the server", () => {
  checkServer(timerBar, { timer: { status: "paused", remainingMs: 1000 } }, `<root>Rest</root>`)
})

test("no axe violations", async () => {
  vi.useRealTimers()
  const { container } = render(
    <main>
      <Bar start={startTimer(90_000)} label="Rest" />
    </main>,
  )
  expect(await axeViolations(container)).toEqual([])
})

test("an agent adjusts, pauses, resumes and skips", async () => {
  vi.useRealTimers()
  render(<Bar start={startTimer(90_000)} />)
  const run = (action: string, ...args: unknown[]) =>
    act(() => agent.act({ steps: [{ ref: "Rest timer", action, args }] }))
  const entry = agent.snapshot().find((component) => component.label === "Rest timer")
  expect(entry?.actions).toEqual(["adjust", "pause", "resume", "skip"])
  expect((await run("pause")).ok).toBe(true)
  expect((await run("pause")).ok).toBe(true)
  expect((await run("adjust", 30_000)).ok).toBe(true)
  expect((await run("resume")).ok).toBe(true)
  expect((await run("skip")).ok).toBe(true)
  expect(onTimerChange.mock.calls.map(([, details]) => details.reason)).toEqual(["pause", "adjust", "resume", "skip"])
})

test("an agent's refused or unavailable action fails with why, and the timer stays", async () => {
  vi.useRealTimers()
  const view = mount(
    timerBar,
    {
      timer: { status: "running", endsAt: Date.now() + 60_000 },
      onTimerChange: (_next, details) => details.cancel(),
    },
    `<root aria-label="Refusing timer">Rest</root>`,
  )
  try {
    const fails = async (action: string, message: string, args: unknown[] = []) => {
      const result = await agent.act({ steps: [{ ref: "Refusing timer", action, args }] })
      expect(result.ok, action).toBe(false)
      expect(result.error?.message).toContain(message)
    }
    await fails("adjust", "adjust was refused by the app.", [15_000])
    await fails("pause", "pause was refused by the app.")
    await fails("skip", "skip was refused by the app.")
    await fails("adjust", "adjust takes the milliseconds to add", ["soon"])
    expect(view.state.timer?.status).toBe("running")
  } finally {
    view.unmount()
  }
})
