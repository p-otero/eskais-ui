import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { afterEach, expect, test } from "vitest"

import { RecurrenceRuleField } from "@/components/ui/recurrence-field"

const values: (readonly string[])[] = []
let cancels = false

afterEach(() => {
  values.length = 0
  cancels = false
})

const once: readonly string[] = []

function Meeting({ seed = once, allDay = false, controlled = true }) {
  const [value, setValue] = useState(seed)
  return (
    <RecurrenceRuleField
      aria-label="Planning"
      start={allDay ? "2026-12-15" : "2026-12-15T09:00"}
      timeZone="Europe/Madrid"
      locale="en-GB"
      weekStart={1}
      {...(controlled ? { value } : { defaultValue: seed })}
      onValueChange={(next, details) => {
        if (cancels) return details.cancel()
        values.push(next)
        setValue(next)
      }}
    />
  )
}

const agent = createAgent()
const step = (action: string, ...args: unknown[]) =>
  act(() => agent.act({ steps: [{ ref: "Planning", action, args }] }))

test("a preset writes its rule and the field says it and lists the next dates", async () => {
  const user = userEvent.setup()
  render(<Meeting />)
  await user.click(screen.getByRole("combobox", { name: "Repeats" }))
  await user.click(await screen.findByRole("option", { name: "Weekly on Tuesday" }))
  expect(values.at(-1)).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU"])
  expect(screen.getByText("Weekly on Tuesday, at 9:00")).toBeTruthy()
  const dates = within(screen.getByRole("list", { name: "Next dates" })).getAllByRole("listitem")
  expect(dates.map((date) => date.textContent?.replace("Skip", ""))).toEqual([
    "Tue 15 December 2026, 9:00",
    "Tue 22 December 2026, 9:00",
    "Tue 29 December 2026, 9:00",
    "Tue 5 January 2027, 9:00",
    "Tue 12 January 2027, 9:00",
  ])
})

test("the presets name the start's weekday, its place in the month and its date", async () => {
  const user = userEvent.setup()
  render(<Meeting />)
  await user.click(screen.getByRole("combobox", { name: "Repeats" }))
  const options = (await screen.findAllByRole("option")).map((option) => option.textContent)
  expect(options).toEqual([
    "Doesn't repeat",
    "Daily",
    "Every weekday",
    "Weekly on Tuesday",
    "Monthly on day 15",
    "Monthly on the third Tuesday",
    "Annually on 15 December",
    "Custom…",
  ])
})

test("a custom rule: every 2 weeks on Monday and Thursday, until a date", async () => {
  const user = userEvent.setup()
  render(<Meeting seed={["RRULE:FREQ=WEEKLY;BYDAY=TU"]} />)
  await user.click(screen.getByRole("combobox", { name: "Repeats" }))
  await user.click(await screen.findByRole("option", { name: "Custom…" }))
  const interval = screen.getByRole("textbox", { name: "Every" })
  await user.clear(interval)
  await user.type(interval, "2{Enter}")
  await user.click(screen.getByRole("button", { name: "Monday" }))
  await user.click(screen.getByRole("button", { name: "Thursday" }))
  await user.click(screen.getByRole("button", { name: "Tuesday" }))
  expect(values.at(-1)).toEqual(["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH"])
  await user.click(screen.getByRole("radio", { name: "After" }))
  expect(values.at(-1)).toEqual(["RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=10;BYDAY=MO,TH"])
  await user.click(screen.getByRole("radio", { name: "On a date" }))
  expect(values.at(-1)?.[0]).toMatch(/^RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270315T225959Z;BYDAY=MO,TH$/u)
  expect(screen.getByText(/^Every 2 weeks on Monday and Thursday, at 9:00, until 15 March 2027$/u)).toBeTruthy()
})

test("skipping a date writes an EXDATE on the zone, and keeping it takes it out", async () => {
  const user = userEvent.setup()
  render(<Meeting seed={["RRULE:FREQ=WEEKLY;BYDAY=TU"]} />)
  await user.click(screen.getByRole("button", { name: "Skip 22 December 2026, 9:00" }))
  expect(values.at(-1)).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU", "EXDATE;TZID=Europe/Madrid:20261222T090000"])
  const skipped = screen.getByRole("button", { name: "Skip 22 December 2026, 9:00" })
  expect(skipped.getAttribute("aria-pressed")).toBe("true")
  expect(screen.getAllByRole("listitem")).toHaveLength(6)
  await user.click(skipped)
  expect(values.at(-1)).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU"])
})

test("skipping months in the builder writes the months it keeps", async () => {
  const user = userEvent.setup()
  render(<Meeting seed={["RRULE:FREQ=WEEKLY;BYDAY=TU"]} />)
  await user.click(screen.getByRole("combobox", { name: "Repeats" }))
  await user.click(await screen.findByRole("option", { name: "Custom…" }))
  await user.click(screen.getByRole("button", { name: "August" }))
  expect(values.at(-1)).toEqual(["RRULE:FREQ=WEEKLY;BYMONTH=1,2,3,4,5,6,7,9,10,11,12;BYDAY=TU"])
  expect(screen.getByText("Weekly on Tuesday, except in August, at 9:00")).toBeTruthy()
})

test("lines it can't read say why, and stay until replaced", () => {
  render(<Meeting seed={["RRULE:FREQ=HOURLY"]} />)
  expect(screen.getByRole("alert").textContent).toMatch(/can't be read/u)
})

test("an all-day series skips whole days", async () => {
  const user = userEvent.setup()
  render(<Meeting allDay seed={["RRULE:FREQ=MONTHLY;BYDAY=-1FR"]} />)
  expect(screen.getByText("Monthly on the last Friday")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Skip 29 January 2027" }))
  expect(values.at(-1)).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1FR", "EXDATE;VALUE=DATE:20270129"])
})

test("agents set the lines, skip and keep a date, and clear", async () => {
  render(<Meeting controlled={false} />)
  await step("setValue", "RRULE:FREQ=MONTHLY;BYDAY=-1FR\nEXDATE;TZID=Europe/Madrid:20261225T090000")
  expect(values.at(-1)).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1FR", "EXDATE;TZID=Europe/Madrid:20261225T090000"])
  await step("keep", "2026-12-25")
  expect(values.at(-1)).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1FR"])
  await step("skip", "2027-01-29")
  expect(values.at(-1)).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1FR", "EXDATE;TZID=Europe/Madrid:20270129T090000"])
  await step("clear")
  expect(values.at(-1)).toEqual([])
  expect(screen.queryByRole("list")).toBeNull()
})

async function failure(action: string, ...args: unknown[]) {
  const result = await step(action, ...args)
  expect(result.ok).toBe(false)
  return result.error?.message
}

test("agents' steps that can't run fail with why", async () => {
  render(<Meeting controlled={false} seed={["RRULE:FREQ=WEEKLY;BYDAY=TU"]} />)
  expect(await failure("setValue", "RRULE:FREQ=MINUTELY")).toMatch(/MINUTELY/u)
  expect(await failure("skip", "2026-12-23")).toMatch("`skip`: the repeat has no date on 2026-12-23.")
  expect(await failure("skip", "next week")).toMatch(/takes a day like/u)
  cancels = true
  expect(await failure("skip", "2026-12-22")).toMatch("skip was refused by the app.")
  expect(values).toEqual([])
})
