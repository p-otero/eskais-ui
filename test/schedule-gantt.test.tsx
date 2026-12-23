import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { beforeEach, expect, test, vi } from "vitest"

import { ScheduleGantt, type GanttResource, type GanttTask } from "@/components/ui/schedule-gantt"
import { formatDays, layoutGantt, monthColumns, weekendDays } from "@/components/ui/schedule-gantt-model"
import { barAfterKey } from "@/components/ui/schedule-gantt-navigation"
import { scheduleGantt, type GanttTaskChange } from "@/components/ui/schedule-gantt-primitive"
import { SnapshotTail } from "@/lib/page-step-agent"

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
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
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

const titled = (tasks: [title: string, start: number, end: number][], days = 14) =>
  layoutGantt({
    resources: resources.slice(0, 1),
    tasks: tasks.map(([title, start, end], at) => ({
      id: String(at),
      title,
      resource: "ana",
      start: `2026-12-${String(6 + start).padStart(2, "0")}`,
      end: `2026-12-${String(6 + end).padStart(2, "0")}`,
    })),
    first: "2026-12-07",
    days,
    zoom: "day",
  }).rows[0]?.bars.map((entry) => [entry.title, entry.cut])

test("a title too long for its bar goes to the free days beside it, and is marked cut when they're too few", () => {
  expect(titled([["Copy", 1, 3]])).toEqual([["inside", false]])
  expect(titled([["Code freeze", 5, 5]])).toEqual([["after", false]])
  expect(titled([["Code freeze", 14, 14]])).toEqual([["before", false]])
  expect(
    titled(
      [
        ["Regression pass", 1, 1],
        ["Copy", 2, 4],
      ],
      4,
    ),
  ).toEqual([
    ["inside", true],
    ["inside", false],
  ])
  expect(titled([["A title longer than the four days its bar takes", 1, 4]])).toEqual([["inside", true]])
})

test("months, weekends and the range cross a year's end", () => {
  expect(monthColumns("2026-12-28", 40).map((month) => [month.day, month.from, month.days])).toEqual([
    ["2026-12-28", 0, 4],
    ["2027-01-01", 4, 31],
    ["2027-02-01", 35, 5],
  ])
  expect(weekendDays("2026-12-11", 4, [0, 6])).toEqual([false, true, true, false])
  expect(weekendDays("2026-12-11", 2, [])).toEqual([false, false])
  const dated = { month: "short", day: "numeric", year: "numeric" } as const
  expect(formatDays("2026-12-28", "2027-01-03", "en-US", dated)).toBe("Dec 28, 2026 – Jan 3, 2027")
})

test("keys move by rows and pages, past rows with no bar, and stop at the chart's ends", () => {
  const many = Array.from({ length: 40 }, (_, at) => ({ id: `r${String(at)}`, label: `Row ${String(at)}` }))
  const layout = layoutGantt({
    resources: many,
    tasks: many
      .filter((_, at) => at !== 10 && at !== 39)
      .map(({ id }) => ({ id: `task-${id}`, title: id, resource: id, start: "2026-12-07", end: "2026-12-08" })),
    first: "2026-12-07",
    days: 14,
    zoom: "day",
  })
  const after = (key: string, from: string, init: Partial<KeyboardEvent> = {}) =>
    barAfterKey(
      { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init },
      { rows: layout.rows, id: `task-${from}`, rtl: false },
    )
  expect(after("PageDown", "r0")).toBe("task-r11")
  expect(after("PageUp", "r25")).toBe("task-r15")
  expect(after("PageDown", "r35")).toBe("task-r38")
  expect(after("PageUp", "r3")).toBe("task-r0")
  expect(after("ArrowDown", "r9")).toBe("task-r11")
  expect(after("ArrowDown", "r38")).toBeUndefined()
  expect(after("End", "r5", { ctrlKey: true })).toBe("task-r38")
  expect(after("Home", "r20", { metaKey: true })).toBe("task-r0")
  expect(after("ArrowDown", "r5", { altKey: true })).toBeUndefined()
})

test("in a virtualized chart, Ctrl+End and Page Down focus bars that weren't rendered", async () => {
  const many = Array.from({ length: 300 }, (_, at) => ({ id: `r${String(at)}`, label: `Crew ${String(at)}` }))
  render(
    <ScheduleGantt
      label="Crews"
      resources={many}
      tasks={many.map(({ id, label }) => ({
        id,
        title: `Job ${label}`,
        resource: id,
        start: "2026-12-07",
        end: "2026-12-09",
      }))}
      start="2026-12-07"
      days={14}
      locale="en-US"
    />,
  )
  const user = userEvent.setup({ delay: null })
  expect(screen.queryByRole("gridcell", { name: /^Job Crew 299,/ })).toBeNull()
  await user.click(bar(/^Job Crew 0,/))
  await user.keyboard("{Control>}{End}{/Control}")
  expect(document.activeElement).toBe(bar(/^Job Crew 299,/))
  await user.keyboard("{PageUp}")
  expect(document.activeElement).toBe(bar(/^Job Crew 289,/))
  await user.keyboard("{Control>}{Home}{/Control}")
  expect(document.activeElement).toBe(bar(/^Job Crew 0,/))
})

test("the range reads above the chart, and a chart with no resources says so", () => {
  render(<ScheduleGantt label="Plan" resources={[]} tasks={[]} start="2026-12-07" days={14} locale="en-US" />)
  expect(screen.getByText(/Dec 7.+20, 2026/)).toBeTruthy()
  expect(screen.getByText("Nothing to schedule yet")).toBeTruthy()
})

test("Escape puts a dragged bar back", () => {
  const onChange = vi.fn((_change: GanttTaskChange): boolean | void => undefined)
  render(<Planner onChange={onChange} />)
  const target = bar(/^Wireframes/)
  const track = target.closest<HTMLElement>("[data-slot=schedule-gantt-track]")
  if (!track) throw new Error("no track")
  track.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 14 * 40, height: 40 })
  document.elementFromPoint = () => target
  fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: 10, clientY: 5 })
  fireEvent.pointerMove(target, { pointerId: 1, clientX: 90, clientY: 5 })
  fireEvent.keyDown(target, { key: "Escape" })
  fireEvent.pointerUp(target, { pointerId: 1, clientX: 90, clientY: 5 })
  expect(onChange).not.toHaveBeenCalled()
  expect(bar(/^Wireframes, Ana Ruiz, Dec 7 to Dec 9$/)).toBeTruthy()
})
