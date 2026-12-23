import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { expect, test, vi } from "vitest"

import { DaySchedule, type DayScheduleBooking, type DayScheduleProps } from "@/components/ui/day-schedule"
import { layoutDay, stepCell, Step, CellKind } from "@/components/ui/day-schedule-layout"
import { daySchedule } from "@/components/ui/day-schedule-primitive"
import {
  addDays,
  formatDateRange,
  formatTime,
  instantOf,
  isInside,
  minutesOfDay,
  overlaps,
  parseTime,
  slotTimes,
  spanOnDay,
  timeText,
} from "@/components/ui/day-schedule-time"

import { axeViolations } from "./axe"
import { isOnPage } from "./agent-snapshot"

const agent = createAgent()

const columns = [
  { id: "a", label: "Room A" },
  { id: "b", label: "Room B" },
]

const bookings: DayScheduleBooking[] = [
  { id: "sync", title: "Team sync", start: "09:00", end: "10:00", column: "a" },
  { id: "review", title: "Design review", start: "2026-12-10T09:30:00Z", end: "2026-12-10T10:30:00Z", column: "b" },
  { id: "late", title: "Late call", start: "09:30", end: "09:45", column: "a", tone: "warning" },
]

function Schedule(props: Partial<DayScheduleProps>) {
  const [day, setDay] = useState("2026-12-10")
  return (
    <DaySchedule
      label="Bookings"
      day={day}
      onDayChange={(next) => setDay(next)}
      startHour={9}
      endHour={12}
      columns={columns}
      bookings={day === "2026-12-10" ? bookings : []}
      timeZone="UTC"
      locale="en-GB"
      {...props}
    />
  )
}

const cell = (name: string | RegExp) => screen.getByRole("gridcell", { name })

test("a range of days reads the same whatever spaces this runtime's ICU writes in it", () => {
  const format = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
  const [from, to] = [Date.UTC(2026, 11, 14), Date.UTC(2026, 11, 20)]
  expect(formatDateRange(format, from, to)).toBe("14 – 20 Dec 2026")
  for (const written of ["14–20 Dec 2026", "14\u2009–\u200920 Dec 2026", "14 – 20\u202fDec 2026"]) {
    vi.spyOn(format, "formatRange").mockReturnValue(written)
    expect(formatDateRange(format, from, to)).toBe("14 – 20 Dec 2026")
  }
})

test("time helpers read times of day, instants in a zone, slots and overlaps", () => {
  expect(parseTime("9:30")).toBe(570)
  expect(parseTime("24:00")).toBe(1440)
  expect(parseTime("24:01")).toBeUndefined()
  expect(parseTime("2026-12-10")).toBeUndefined()
  expect(timeText(570)).toBe("09:30")
  expect(minutesOfDay("2026-12-10T09:30:00Z", "Europe/Madrid")).toBe(630)
  expect(minutesOfDay(75)).toBe(75)
  expect(slotTimes(540, 660, 30)).toEqual([540, 570, 600, 630])
  expect(overlaps({ start: 0, end: 30 }, { start: 30, end: 60 })).toBe(false)
  expect(overlaps({ start: 0, end: 31 }, { start: 30, end: 60 })).toBe(true)
  expect(isInside({ start: 10, end: 20 }, { start: 0, end: 20 })).toBe(true)
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
  expect(spanOnDay("2026-12-10", "2026-12-09T22:00:00Z", "2026-12-10T02:00:00Z", "UTC")).toEqual({
    start: 0,
    end: 120,
  })
  expect(spanOnDay("2026-12-10", "2026-12-11T01:00:00Z", "2026-12-11T02:00:00Z", "UTC")).toBeNull()
  expect(instantOf("2026-07-01", 9 * 60, "Europe/Madrid")).toBe("2026-07-01T07:00:00.000Z")
  expect(instantOf("2026-12-10", 9 * 60, "America/New_York")).toBe("2026-12-10T14:00:00.000Z")
  expect(formatTime(570, "en-US")).toMatch(/9:30\sAM/)
})

test("the layout puts overlapping bookings side by side and leaves free slots around them", () => {
  const layout = layoutDay({
    day: "2026-12-10",
    startHour: 9,
    endHour: 11,
    slotMinutes: 30,
    columns,
    bookings,
    timeZone: "UTC",
  })
  expect(layout.lanes).toBe(2)
  const sync = layout.cells.find((entry) => entry.key === "booking:sync")
  const late = layout.cells.find((entry) => entry.key === "booking:late")
  const review = layout.cells.find((entry) => entry.key === "booking:review")
  expect(sync).toMatchObject({ column: 0, row: 0, rows: 2, lane: 0, lanes: 1 })
  expect(late).toMatchObject({ column: 0, row: 1, rows: 1, lane: 1, lanes: 1 })
  expect(review).toMatchObject({ column: 1, row: 1, rows: 2, lane: 0, lanes: 2 })
  expect(layout.cells.filter((entry) => entry.kind === CellKind.free).map((entry) => entry.key)).toEqual([
    "free:09:00 b",
    "free:10:00 a",
    "free:10:30 a",
    "free:10:30 b",
  ])
  if (!sync || !review) throw new Error("missing")
  expect(stepCell(layout, sync, Step.right).key).toBe("free:09:00 b")
  expect(stepCell(layout, sync, Step.down).key).toBe("free:10:00 a")
  expect(stepCell(layout, review, Step.up).key).toBe("free:09:00 b")
})

test("bookings outside the hours, the day or the columns are left out", () => {
  const layout = layoutDay({
    day: "2026-12-10",
    startHour: 9,
    endHour: 11,
    slotMinutes: 30,
    columns,
    bookings: [
      { id: "early", title: "Early", start: "07:00", end: "08:00", column: "a" },
      { id: "other", title: "Other", start: "09:00", end: "10:00", column: "z" },
      { id: "tomorrow", title: "Tomorrow", start: "2026-12-11T09:00:00Z", end: "2026-12-11T10:00:00Z" },
    ],
    timeZone: "UTC",
  })
  expect(layout.hidden.map((entry) => entry.id)).toEqual(["early", "other", "tomorrow"])
})

test("arrows move by slot and column, Enter creates on a free slot and opens a booking", async () => {
  const user = userEvent.setup({ delay: null })
  const onCreate = vi.fn()
  const onOpen = vi.fn()
  render(<Schedule onCreate={onCreate} onOpen={onOpen} />)
  const grid = screen.getByRole("grid", { name: /10 December 2026/ })
  expect(grid).toBeTruthy()
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Time", "Room A", "Room B"])
  const sync = cell("Team sync, Room A, 9:00 to 10:00")
  expect(sync.getAttribute("aria-rowspan")).toBe("2")
  await user.tab()
  await user.tab()
  await user.tab()
  expect(document.activeElement).toBe(sync)
  await user.keyboard("{ArrowRight}")
  expect(document.activeElement).toBe(cell("Room B, 9:00 to 9:30, free"))
  await user.keyboard("{ArrowDown}")
  expect(document.activeElement).toBe(cell("Design review, Room B, 9:30 to 10:30"))
  await user.keyboard("{Enter}")
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "review" }), expect.anything())
  await user.keyboard("{ArrowDown}")
  const free = cell("Room B, 10:30 to 11:00, free")
  expect(document.activeElement).toBe(free)
  await user.keyboard("{Enter}")
  expect(free.getAttribute("aria-selected")).toBe("true")
  expect(onCreate).toHaveBeenCalledWith(
    { key: "10:30 b", day: "2026-12-10", start: 630, end: 660, column: "b" },
    expect.anything(),
  )
  await user.keyboard("{Home}")
  expect(document.activeElement).toBe(cell("Room A, 10:30 to 11:00, free"))
  await user.keyboard("{Control>}{End}{/Control}")
  expect(document.activeElement).toBe(cell("Room B, 11:30 to 12:00, free"))
})

test("Left and Right follow the text direction", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <div dir="rtl">
      <Schedule />
    </div>,
  )
  act(() => cell("Room A, 10:00 to 10:30, free").focus())
  await user.keyboard("{ArrowLeft}")
  expect(document.activeElement).toBe(cell("Design review, Room B, 9:30 to 10:30"))
})

test("a press on a free slot selects it; the day buttons move a day", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<Schedule onValueChange={onValueChange} />)
  await user.click(cell("Room A, 10:00 to 10:30, free"))
  expect(onValueChange).toHaveBeenCalledWith("10:00 a", expect.objectContaining({ reason: "item-press" }))
  await user.click(screen.getByRole("button", { name: "Next day" }))
  expect(screen.getByRole("grid", { name: /11 December 2026/ })).toBeTruthy()
  expect(screen.queryByRole("gridcell", { name: /Team sync/ })).toBeNull()
  await user.click(screen.getByRole("button", { name: "Previous day" }))
  expect(cell(/Team sync/)).toBeTruthy()
})

test("a disabled slot can't be selected or created", async () => {
  const user = userEvent.setup({ delay: null })
  const onCreate = vi.fn()
  render(<Schedule onCreate={onCreate} isSlotDisabled={(slot) => slot.start < 600} />)
  const past = cell("Room B, 9:00 to 9:30, unavailable")
  expect(past.getAttribute("aria-disabled")).toBe("true")
  await user.click(past)
  expect(onCreate).not.toHaveBeenCalled()
  expect(past.getAttribute("aria-selected")).toBe("false")
})

test("an agent selects a slot, creates and opens bookings and moves between days", async () => {
  const onCreate = vi.fn()
  const onOpen = vi.fn()
  render(<Schedule label="Room bookings" onCreate={onCreate} onOpen={onOpen} />)
  const entry = agent.snapshot().find((component) => component.label === "Room bookings")
  expect(entry?.actions).toEqual(["selectSlot", "book", "openBooking", "previousDay", "nextDay", "goToDay"])
  for (const component of agent.snapshot().filter(isOnPage)) {
    expect(component.label, `${component.component} ${component.ref} has no name`).toBeTruthy()
  }
  const run = (action: string, ...args: unknown[]) =>
    act(() => agent.act({ steps: [{ ref: "Room bookings", action, args }] }))
  expect((await run("selectSlot", "10:30", "Room B")).ok).toBe(true)
  expect(cell("Room B, 10:30 to 11:00, free").getAttribute("aria-selected")).toBe("true")
  expect((await run("book")).ok).toBe(true)
  expect(onCreate).toHaveBeenLastCalledWith(expect.objectContaining({ key: "10:30 b" }), expect.anything())
  expect((await run("book", "11:00 a")).ok).toBe(true)
  expect(onCreate).toHaveBeenLastCalledWith(expect.objectContaining({ key: "11:00 a", start: 660 }), expect.anything())
  expect((await run("openBooking", "Team sync")).ok).toBe(true)
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sync" }), expect.anything())
  expect((await run("nextDay")).ok).toBe(true)
  expect(screen.getByRole("grid", { name: /11 December 2026/ })).toBeTruthy()
  expect((await run("goToDay", "2026-12-10")).ok).toBe(true)
  expect(cell(/Team sync/)).toBeTruthy()
})

async function failsOn(ref: string, action: string, message: string, args: unknown[] = []) {
  const result = await act(() => agent.act({ steps: [{ ref, action, args }] }))
  expect(result.ok, action).toBe(false)
  expect(result.error?.message).toContain(message)
}

test("an agent's step that can't run fails with why, and the selection stays", async () => {
  render(
    <DaySchedule
      label="Fixed bookings"
      day="2026-12-10"
      startHour={9}
      endHour={11}
      columns={columns}
      bookings={bookings}
      timeZone="UTC"
      locale="en-GB"
      defaultValue="10:00 a"
      onValueChange={(_key, details) => details.cancel()}
    />,
  )
  await failsOn("Fixed bookings", "selectSlot", "selectSlot was refused by the app.", ["10:30", "a"])
  await failsOn(
    "Fixed bookings",
    "selectSlot",
    `selectSlot isn't available at 09:00 in Room A: "Team sync" is there.`,
    ["09:00", "a"],
  )
  await failsOn("Fixed bookings", "selectSlot", "Name a column for 10:30: Room A, Room B.", ["10:30"])
  await failsOn("Fixed bookings", "selectSlot", "No slot at 13:00", ["13:00", "a"])
  await failsOn("Fixed bookings", "book", "book isn't available: this schedule doesn't create bookings.")
  await failsOn("Fixed bookings", "openBooking", "openBooking isn't available here.", ["sync"])
  await failsOn("Fixed bookings", "nextDay", "nextDay isn't available: this schedule shows one day.")
  expect(cell("Room A, 10:00 to 10:30, free").getAttribute("aria-selected")).toBe("true")
})

test("an app that cancels the day change refuses an agent's next day", async () => {
  render(
    <DaySchedule
      label="Locked bookings"
      day="2026-12-10"
      onDayChange={(_day, details) => details.cancel()}
      locale="en-GB"
    />,
  )
  const result = await act(() => agent.act({ steps: [{ ref: "Locked bookings", action: "nextDay", args: [] }] }))
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain("nextDay was refused by the app.")
  expect(screen.getByRole("grid", { name: /10 December 2026/ })).toBeTruthy()
})

test("primitive: renders on the server", () => {
  checkServer(
    daySchedule,
    {
      day: "2026-12-10",
      layout: layoutDay({ day: "2026-12-10", startHour: 9, endHour: 10, slotMinutes: 30 }),
      cellLabel: () => "slot",
    },
    `<root aria-label="Bookings"></root>`,
  )
})

test("the server and the first client render agree", () => {
  const element = <Schedule />
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(element)
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  let root: ReturnType<typeof hydrateRoot> | undefined
  act(() => {
    root = hydrateRoot(container, element)
  })
  expect(error).not.toHaveBeenCalled()
  act(() => root?.unmount())
  container.remove()
  error.mockRestore()
})

test("no axe violations", async () => {
  const { container } = render(
    <main>
      <Schedule onCreate={() => {}} onOpen={() => {}} />
    </main>,
  )
  expect(await axeViolations(container)).toEqual([])
})
