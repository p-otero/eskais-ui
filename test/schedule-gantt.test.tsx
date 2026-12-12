import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { beforeEach, expect, test, vi } from "vitest"

import { ScheduleGantt, type GanttResource, type GanttTask } from "@/components/ui/schedule-gantt"
import { layoutGantt } from "@/components/ui/schedule-gantt-model"
import { scheduleGantt, type GanttTaskChange } from "@/components/ui/schedule-gantt-primitive"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const resources: GanttResource[] = [
  { id: "ana", label: "Ana Ruiz", description: "Design" },
  { id: "ben", label: "Ben Okafor" },
  { id: "cy", label: "Cy Lam" },
]
const initial: GanttTask[] = [
  { id: "t1", title: "Wireframes", resource: "ana", start: "2026-12-07", end: "2026-12-09" },
  { id: "t2", title: "Copy review", resource: "ana", start: "2026-12-08", end: "2026-12-08", tone: "violet" },
  { id: "t3", title: "API draft", resource: "ben", start: "2026-12-10", end: "2026-12-14" },
  { id: "t4", title: "Freeze", resource: "cy", start: "2026-12-15", end: "2026-12-15", locked: true },
]

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = () => {}
})

function Planner({ onChange }: { onChange?: (change: GanttTaskChange) => boolean | void }) {
  const [tasks, setTasks] = useState(initial)
  return (
    <ScheduleGantt
      label="Release plan"
      resources={resources}
      tasks={tasks}
      start="2026-12-07"
      days={14}
      today="2026-12-09"
      locale="en-US"
      onTaskChange={(change, details) => {
        if (onChange?.(change) === false) {
          details.cancel()
          return
        }
        setTasks((list) => list.map((task) => (task.id === change.task.id ? { ...task, ...change } : task)))
      }}
    />
  )
}

const bar = (name: RegExp) => screen.getByRole("gridcell", { name })

test("the layout stacks overlapping tasks in lanes and cuts bars at the range", () => {
  const layout = layoutGantt({ resources, tasks: initial, first: "2026-12-08", days: 6, zoom: "day" })
  const [ana, ben] = layout.rows
  expect(ana?.lanes).toBe(2)
  expect(ana?.bars.map((entry) => [entry.task.id, entry.from, entry.to, entry.lane, entry.clippedStart])).toEqual([
    ["t1", 0, 2, 0, true],
    ["t2", 0, 1, 1, false],
  ])
  expect(ben?.bars[0]).toMatchObject({ from: 2, to: 6, clippedEnd: true })
  const weeks = layoutGantt({ resources, tasks: [], first: "2026-12-09", days: 14, zoom: "week" })
  expect(weeks.columns.map((column) => [column.day, column.days])).toEqual([
    ["2026-12-09", 5],
    ["2026-12-14", 7],
    ["2026-12-21", 2],
  ])
})

test("the primitive renders on the server and refuses moves it can't make", () => {
  checkServer(scheduleGantt, {}, `<root aria-label="Plan"></root>`)
  const view = mount(
    scheduleGantt,
    { resources, tasks: initial, first: "2026-12-07", days: 14 },
    `<root aria-label="Plan"></root>`,
  )
  try {
    expect(() => view.api.move("Wireframes", "2026-12-10")).toThrow("move isn't available: this schedule is read-only.")
    expect(() => view.api.move("Nope", "2026-12-10")).toThrow('`move` found no task "Nope"')
    expect(() => view.api.move("t1", "next week")).toThrow("`move` takes a day like 2026-12-10")
    expect(view.api.select("API draft")).toBe(true)
    expect(() => view.api.setZoom("month")).toThrow('`setZoom` takes "day" or "week"')
  } finally {
    view.unmount()
  }
})

test("bars read their task, resource and days, and arrows move between them", async () => {
  render(<Planner />)
  const wireframes = bar(/^Wireframes, Ana Ruiz, Dec 7 to Dec 9$/)
  expect(bar(/^Freeze, Cy Lam, Dec 15, Locked$/).getAttribute("aria-readonly")).toBe("true")
  expect(screen.getByRole("rowheader", { name: /Ben Okafor/ })).toBeTruthy()
  const user = userEvent.setup({ delay: null })
  await user.click(wireframes)
  expect(wireframes.getAttribute("aria-selected")).toBe("true")
  await user.keyboard("{ArrowRight}")
  expect(document.activeElement).toBe(bar(/^Copy review/))
  await user.keyboard("{ArrowDown}")
  expect(document.activeElement).toBe(bar(/^API draft/))
})

test("Alt and Shift with arrows move and resize a bar; a refused change stays put", async () => {
  const onChange = vi.fn((_change: GanttTaskChange): boolean | void => undefined)
  render(<Planner onChange={onChange} />)
  const user = userEvent.setup({ delay: null })
  await user.click(bar(/^API draft/))
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}")
  expect(bar(/^API draft, Ben Okafor, Dec 11 to Dec 15$/)).toBeTruthy()
  await user.keyboard("{Shift>}{ArrowLeft}{ArrowLeft}{/Shift}")
  expect(bar(/^API draft, Ben Okafor, Dec 11 to Dec 13$/)).toBeTruthy()
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}")
  expect(bar(/^API draft, Cy Lam/)).toBeTruthy()
  onChange.mockReturnValue(false)
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}")
  expect(bar(/^API draft, Cy Lam, Dec 11 to Dec 13$/)).toBeTruthy()
})

test("a drag moves a bar by whole days", () => {
  render(<Planner />)
  const target = bar(/^Wireframes/)
  const track = target.closest<HTMLElement>("[data-slot=schedule-gantt-track]")
  if (!track) throw new Error("no track")
  track.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 14 * 40, height: 40 })
  document.elementFromPoint = () => target
  fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: 10, clientY: 5 })
  fireEvent.pointerMove(target, { pointerId: 1, clientX: 90, clientY: 5 })
  expect(target.hasAttribute("data-dragging")).toBe(true)
  fireEvent.pointerUp(target, { pointerId: 1, clientX: 90, clientY: 5 })
  expect(bar(/^Wireframes, Ana Ruiz, Dec 9 to Dec 11$/)).toBeTruthy()
})

test("an agent moves, resizes and selects tasks, and hears why when it can't", async () => {
  render(<Planner />)
  await settle()
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const gantt = entries.find((entry) => entry.component === "schedule-gantt")
  expect(gantt?.actions).toEqual(expect.arrayContaining(["move", "resize", "select", "setZoom"]))

  const step = (action: string, ...args: unknown[]) =>
    act(() => agent.act({ steps: [{ ref: "Release plan", action, args }] }))
  const moved = await step("move", "Wireframes", "2026-12-14", "Ben Okafor")
  expect(moved.ok, moved.error?.message).toBe(true)
  expect(bar(/^Wireframes, Ben Okafor, Dec 14 to Dec 16$/)).toBeTruthy()
  expect((await step("resize", "t2", "2026-12-11")).ok).toBe(true)
  expect(bar(/^Copy review, Ana Ruiz, Dec 8 to Dec 11$/)).toBeTruthy()
  expect((await step("resize", "t2", "2026-12-01")).error?.message).toContain("needs 2026-12-01 on or after 2026-12-08")
  expect((await step("move", "Freeze", "2026-12-16")).error?.message).toContain('"Freeze" is locked')
  expect((await step("select", "API draft")).ok).toBe(true)
  expect(bar(/^API draft/).getAttribute("aria-selected")).toBe("true")
  expect((await step("setZoom", "week")).ok).toBe(true)
  expect(screen.getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe("true")
})
