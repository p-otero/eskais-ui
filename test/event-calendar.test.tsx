import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test } from "vitest"

import { clockOf } from "@/components/ui/event-calendar-clock"
import { createEventIndexer } from "@/components/ui/event-calendar-index"
import { eventCalendar } from "@/components/ui/event-calendar-primitive"
import { calendarText, english } from "@/components/ui/event-calendar-text"
import {
  EventCalendar,
  type CalendarChangeDetails,
  type CalendarEvent,
  type CalendarEventChange,
  type EventCalendarProps,
} from "@/components/ui/event-calendar"

const DESIGN_EVENT = "design"

const timeZone = "Europe/Madrid"

const seed: CalendarEvent[] = [
  { id: "fair", title: "Trade fair", start: "2026-12-08", end: "2026-12-10", tone: "warning" },
  { id: "design", title: "Design review", start: "2026-12-16T10:00", end: "2026-12-16T11:30", tone: "violet" },
  { id: "deliveries", title: "Deliveries", start: "2026-12-16T13:00", end: "2026-12-16T14:00" },
  { id: "payroll", title: "Payroll", start: "2026-12-16T15:30", end: "2026-12-16T16:30", locked: true },
  { id: "retro", title: "Retro", start: "2026-12-16T17:00", end: "2026-12-16T18:00" },
]

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

afterEach(() => {
  approve = false
})

type BakeryProps = Partial<EventCalendarProps> & {
  cancels?: (change: CalendarEventChange) => boolean
}

function Bakery({ cancels, ...props }: BakeryProps) {
  const [events, setEvents] = useState<readonly CalendarEvent[]>(seed)
  return (
    <>
      <EventCalendar
        label="Bakery"
        events={events}
        timeZone={timeZone}
        locale="en-GB"
        defaultDate="2026-12-16"
        defaultView="week"
        now="2026-12-16T10:42:00Z"
        allow={({ event, start }) =>
          event?.id === "deliveries" && start >= "2026-12-18" ? "the van is booked until Thursday" : true
        }
        onEventChange={(change, details: CalendarChangeDetails) => {
          if (cancels?.(change)) {
            details.cancel()
            return
          }
          setEvents((list) =>
            list.map((item) =>
              item.id === change.event.id ? { ...item, start: change.start, end: change.end } : item,
            ),
          )
        }}
        onCreate={(draft) => {
          setEvents((list) => [...list, { ...draft, id: `added-${String(list.length)}` }])
        }}
        onRemove={(event) => {
          setEvents((list) => list.filter(({ id }) => id !== event.id))
        }}
        onRestore={(event) => {
          setEvents((list) => [...list, event])
        }}
        {...props}
      />
      <output data-testid="events">{JSON.stringify(events)}</output>
    </>
  )
}

const stored = (): CalendarEvent[] => {
  const parsed: unknown = JSON.parse(screen.getByTestId("events").textContent || "[]")
  return Array.isArray(parsed) ? parsed.filter((item): item is CalendarEvent => typeof item === "object") : []
}
const storedEvent = (id: string) => stored().find((event) => event.id === id)

const step = (action: string, ...args: unknown[]) => act(() => agent.act({ steps: [{ ref: "Bakery", action, args }] }))

const message = async (action: string, ...args: unknown[]) => (await step(action, ...args)).error?.message ?? ""
const remove = () => act(() => agent.act({ steps: [{ ref: "Bakery", action: "remove", args: ["Retro"] }] }))

const heading = () => document.querySelector("[data-slot=event-calendar] h2")?.textContent

test("the week names its days, and each event its title and time on the calendar's clock", () => {
  render(<Bakery />)
  expect(heading()).toBe("14 – 20 Dec 2026")
  expect(screen.getByRole("button", { name: "Retro, 17:00 to 18:00, Wednesday 16 December" })).toBeTruthy()
  expect(screen.getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe("true")
})

const wordsOf = (text: string | null | undefined) =>
  (text ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase()

test.each(
  ["en-GB", "en-US"].flatMap((locale) =>
    (["month", "week", "day", "list"] as const).map((defaultView) => ({ locale, defaultView })),
  ),
)("each event's name holds the words it shows together: $locale, $defaultView", ({ locale, defaultView }) => {
  render(<Bakery locale={locale} defaultView={defaultView} />)
  const events = document.querySelectorAll("[data-calendar-event]")
  expect(events.length).toBeGreaterThan(0)
  for (const event of events) {
    expect(` ${wordsOf(event.getAttribute("aria-label"))} `).toContain(` ${wordsOf(event.textContent)} `)
  }
})

test("a block of one line shows its title and when it starts, and its name still says the whole time", () => {
  const short: CalendarEvent = { id: "call", title: "Call", start: "2026-12-16T09:00", end: "2026-12-16T09:30" }
  render(<EventCalendar label="Bakery" events={[short]} timeZone={timeZone} locale="en-GB" defaultDate="2026-12-16" />)
  const call = screen.getByRole("button", { name: "Call, 9:00 to 9:30, Wednesday 16 December" })
  expect(call.textContent).toBe("Call 9:00")
})

test("the month is a grid whose days say how many events they have", async () => {
  render(<Bakery defaultView="month" />)
  const grid = screen.getByRole("grid")
  const busy = within(grid).getByRole("gridcell", { name: /^Wednesday 16 December/ })
  expect(busy.getAttribute("aria-label")).toMatch(/4 events/)
  await userEvent.click(screen.getByRole("radio", { name: "List" }))
  expect(screen.getByRole("radio", { name: "List" }).getAttribute("aria-checked")).toBe("true")
})

test("an agent goes to a date, changes the view and opens an event", async () => {
  render(<Bakery />)
  const calendar = agent.snapshot().find((entry) => entry.component === "event-calendar")
  expect(calendar?.label).toBe("Bakery")
  expect(calendar?.actions).toEqual(
    expect.arrayContaining(["goTo", "previous", "next", "setView", "open", "create", "move", "resize", "undo"]),
  )
  for (const entry of agent.snapshot()) expect(entry.label, `${entry.component} has no name`).toBeTruthy()

  expect((await step("setView", "month")).ok).toBe(true)
  expect(screen.getByRole("radio", { name: "Month" }).getAttribute("aria-checked")).toBe("true")
  expect((await step("goTo", "2027-02-03")).ok).toBe(true)
  expect(heading()).toContain("February 2027")
  expect((await step("previous")).ok).toBe(true)
  expect(heading()).toContain("January 2027")
  expect((await step("open", "Retro")).ok).toBe(true)
  expect(heading()).toContain("December 2026")
  expect(await screen.findByText("Retro", { selector: "[data-slot=popover-title]" })).toBeTruthy()
})

test("an agent moves, resizes, creates and undoes", async () => {
  render(<Bakery />)
  const moved = await step("move", "Retro", "2026-12-15T18:00")
  expect(moved.ok, moved.error?.message).toBe(true)
  expect(storedEvent("retro")).toMatchObject({ start: "2026-12-15T17:00:00.000Z", end: "2026-12-15T18:00:00.000Z" })
  expect((await step("resize", "retro", "2026-12-15T19:30")).ok).toBe(true)
  expect(storedEvent("retro")?.end).toBe("2026-12-15T18:30:00.000Z")
  expect((await step("move", "Trade fair", "2026-12-14")).ok).toBe(true)
  expect(storedEvent("fair")).toMatchObject({ start: "2026-12-14", end: "2026-12-16" })
  expect((await step("undo")).ok).toBe(true)
  expect(storedEvent("fair")).toMatchObject({ start: "2026-12-08", end: "2026-12-10" })
  expect((await step("create", "Tasting", "2026-12-17T14:00", "2026-12-17T15:30")).ok).toBe(true)
  expect(stored().find((event) => event.title === "Tasting")).toMatchObject({
    start: "2026-12-17T13:00:00.000Z",
    end: "2026-12-17T14:30:00.000Z",
  })
  expect((await step("undo")).error?.message).toContain("nothing to undo")
})

test("an agent hears why a step can't run, and nothing changes", async () => {
  render(<Bakery cancels={({ event }) => event.id === DESIGN_EVENT} />)

  expect(await message("move", "Deliveries", "2026-12-18T13:00")).toContain("the van is booked until Thursday")
  expect(storedEvent("deliveries")?.start).toBe("2026-12-16T13:00")
  expect(await message("move", "Design review", "2026-12-17T10:00")).toContain("refused by the app")
  expect(storedEvent("design")?.start).toBe("2026-12-16T10:00")
  expect(await message("move", "Payroll", "2026-12-17T10:00")).toMatch(/Payroll/)
  expect(storedEvent("payroll")?.start).toBe("2026-12-16T15:30")
  expect(await message("resize", "Retro", "2026-12-16T16:00")).not.toBe("")
  expect(await message("move", "Brunch", "2026-12-17T10:00")).toMatch(/Brunch/)
  expect(await message("setView", "year")).toContain("month, week, day, list")
  expect(await message("goTo", "someday")).not.toBe("")
  expect(await message("undo")).not.toBe("")
  expect(await message("move", "Trade fair", "2026-12-14T10:00")).toContain("lasts all day")
})

test("removing an event waits for the person's say-so, and undo brings it back", async () => {
  render(<Bakery />)
  const refused = await remove()
  expect(refused.ok).toBe(false)
  expect(storedEvent("retro")).toBeTruthy()
  approve = true
  const removed = await remove()
  expect(removed.ok, removed.error?.message).toBe(true)
  expect(storedEvent("retro")).toBeUndefined()
  expect((await step("undo")).ok).toBe(true)
  expect(storedEvent("retro")).toBeTruthy()
})

test("a calendar with no way to change events refuses changes and offers no undo", async () => {
  render(
    <EventCalendar
      label="Bakery"
      events={seed}
      timeZone={timeZone}
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView="week"
    />,
  )
  expect((await step("move", "Retro", "2026-12-15T18:00")).ok).toBe(false)
  expect(agent.snapshot().some((entry) => entry.actions.includes("remove"))).toBe(false)
})

test("Alt and an arrow move the focused event a slot, and Escape puts it back", async () => {
  const user = userEvent.setup()
  render(<Bakery />)
  const retro = screen.getByRole("button", { name: /^Retro,/ })
  act(() => {
    retro.focus()
  })
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}")
  expect(storedEvent("retro")?.start).toBe("2026-12-16T16:15:00.000Z")
  await user.keyboard("{Escape}")
  expect(storedEvent("retro")?.start).toBe("2026-12-16T16:00:00.000Z")
})

test("an app's promise keeps a move in place while it saves, and a rejection puts it back with the reason", async () => {
  const saves: ((reason: Error) => void)[] = []
  render(
    <EventCalendar
      label="Bakery"
      events={seed}
      timeZone={timeZone}
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView="week"
      onEventChange={() =>
        new Promise((_resolve, fail) => {
          saves.push(fail)
        })
      }
    />,
  )
  expect((await step("move", "Retro", "2026-12-15T18:00")).ok).toBe(true)
  expect(screen.getByRole("button", { name: /^Retro, 18:00 to 19:00, Tuesday 15 December/ })).toBeTruthy()
  act(() => {
    saves[0]?.(new Error("the server didn't answer"))
  })
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /^Retro, 17:00 to 18:00, Wednesday 16 December/ })).toBeTruthy()
  })
  expect(screen.getByText(/the server didn't answer/)).toBeTruthy()
})

test("the server renders the same week without the browser, the clock or randomness", () => {
  const clock = clockOf(timeZone)
  const index = createEventIndexer()(seed, clock)
  const model = {
    index,
    clock,
    text: calendarText("en-GB", clock, english),
    weekStart: 1,
    startMinutes: 480,
    slotMinutes: 15,
    views: ["month", "week", "day", "list"] as const,
    today: "2026-12-16",
  }
  checkServer(eventCalendar, { model, defaultDate: "2026-12-16" }, `<root aria-label="Bakery"></root>`)
  const html = renderToString(
    <EventCalendar
      label="Bakery"
      events={seed}
      timeZone={timeZone}
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView="week"
      now="2026-12-16T10:42:00Z"
    />,
  )
  expect(html).toContain("Retro, 17:00 to 18:00, Wednesday 16 December")
})

test("an event planned in another zone shows at the viewer's time, and its details give the time there", async () => {
  const user = userEvent.setup()
  const call: CalendarEvent = {
    id: "call",
    title: "Call with Brooklyn",
    start: "2026-12-16T09:00",
    end: "2026-12-16T10:00",
    timeZone: "America/New_York",
  }
  render(
    <EventCalendar
      label="Bakery"
      events={[call]}
      timeZone={timeZone}
      locale="en-GB"
      defaultDate="2026-12-16"
      defaultView="week"
    />,
  )
  const event = screen.getByRole("button", { name: /^Call with Brooklyn, 15:00 to 16:00, Wednesday 16 December/ })
  await user.click(event)
  expect(await screen.findByText(/^America\/New York: 9:00/)).toBeTruthy()
})
