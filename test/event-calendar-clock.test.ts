import { expect, test } from "vitest"

import { clockOf, dayNumber, instantOn, plainDay, wallMinutes, weekdayOf } from "@/components/ui/event-calendar-clock"

const at = (iso: string) => Date.parse(iso)
const dayIn = (timeZone: string, day: string) => clockOf(timeZone).days(dayNumber(day), 1)[0]!
const hours = (from: number, to: number) => (to - from) / 3_600_000
const wall = (hour: number, minute = 0) => hour * 60 + minute

const changes = [
  { zone: "Europe/Madrid", day: "2026-03-29", length: 23, at: "2026-03-29T01:00:00Z", minutes: 60 },
  { zone: "Europe/Madrid", day: "2026-10-25", length: 25, at: "2026-10-25T01:00:00Z", minutes: -60 },
  { zone: "America/New_York", day: "2026-03-08", length: 23, at: "2026-03-08T07:00:00Z", minutes: 60 },
  { zone: "America/New_York", day: "2026-11-01", length: 25, at: "2026-11-01T06:00:00Z", minutes: -60 },
  { zone: "Australia/Lord_Howe", day: "2026-10-04", length: 23.5, at: "2026-10-03T15:30:00Z", minutes: 30 },
  { zone: "Australia/Lord_Howe", day: "2026-04-05", length: 24.5, at: "2026-04-04T15:00:00Z", minutes: -30 },
]

test.each(changes)("$day in $zone lasts $length hours", ({ zone, day, length, at: instant, minutes }) => {
  const found = dayIn(zone, day)
  expect(hours(found.start, found.end)).toBe(length)
  expect(found.shift).toEqual({ at: at(instant), minutes })
  expect(wallMinutes(found, found.end)).toBe(wall(24))
})

test("a range over a clock change has every day, each starting where the one before ends", () => {
  for (const { zone, day } of changes) {
    const days = clockOf(zone).days(dayNumber(day) - 20, 42)
    for (const found of days) {
      expect(new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(found.start)).toBe(plainDay(found.day))
    }
    expect(days.slice(0, -1).map(({ end }) => end)).toEqual(days.slice(1).map(({ start }) => start))
    expect(days.filter(({ shift }) => shift)).toHaveLength(1)
  }
})

test("a zone without clock changes has days of 24 hours all year", () => {
  for (const zone of ["Asia/Kolkata", "America/Phoenix", "UTC"]) {
    const days = clockOf(zone).days(dayNumber("2026-01-01"), 365)
    expect(
      days.every(({ start, end, first, shift }) => hours(start, end) === 24 && first === 0 && shift === null),
    ).toBe(true)
  }
})

test("a wall time a clock change skips moves on, and one it repeats is the first", () => {
  const madrid = clockOf("Europe/Madrid")
  const spring = dayNumber("2026-03-29")
  expect(madrid.instantAt(spring, wall(1, 30))).toBe(at("2026-03-29T00:30:00Z"))
  expect(madrid.instantAt(spring, wall(2, 30))).toBe(at("2026-03-29T01:30:00Z"))
  expect(madrid.instantAt(spring, wall(3))).toBe(at("2026-03-29T01:00:00Z"))
  expect(madrid.instantAt(spring, wall(9))).toBe(at("2026-03-29T07:00:00Z"))
  const autumn = dayNumber("2026-10-25")
  expect(madrid.instantAt(autumn, wall(2, 30))).toBe(at("2026-10-25T00:30:00Z"))
  expect(madrid.instantAt(autumn, wall(3))).toBe(at("2026-10-25T02:00:00Z"))
  expect(madrid.instantAt(autumn, wall(25))).toBe(madrid.instantAt(autumn + 1, wall(1)))
  expect(madrid.instantAt(autumn, -wall(1))).toBe(madrid.instantAt(autumn - 1, wall(23)))
})

test("every wall time of a changing day reads back as itself", () => {
  for (const { zone, day } of changes) {
    const found = dayIn(zone, day)
    for (let minutes = 0; minutes < wall(24); minutes += 15) {
      const instant = instantOn(found, minutes)
      const { at: change, minutes: skipped } = found.shift!
      const gone =
        skipped > 0 &&
        instant >= change &&
        instant < change + skipped * 60_000 &&
        wallMinutes(found, instant) !== minutes
      expect(wallMinutes(found, instant)).toBe(gone ? minutes + skipped : minutes)
    }
  }
})

test("a day whose midnight a clock change skips starts at one", () => {
  const found = dayIn("America/Santiago", "2026-09-06")
  expect(found.first).toBe(60)
  expect(hours(found.start, found.end)).toBe(23)
  expect(wallMinutes(found, found.end)).toBe(wall(24))
  expect(clockOf("America/Santiago").dayOf(found.start)).toBe(dayNumber("2026-09-06"))
})

test("weekdays count from Sunday", () => {
  expect(weekdayOf(dayNumber("2026-12-16"))).toBe(3)
  expect(weekdayOf(dayNumber("1969-12-28"))).toBe(0)
})
