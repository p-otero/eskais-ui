import { expect, test } from "vitest"

import { clockOf, dayNumber } from "@/components/ui/event-calendar-clock"
import {
  createEventIndexer,
  timedWithin,
  type CalendarEvent,
  type IndexedEvent,
} from "@/components/ui/event-calendar-index"
import { DayBlockKind, layoutDayColumn, layoutWeekRow, type DayBlock } from "@/components/ui/event-calendar-lanes"

const zone = "Europe/Madrid"
const clock = clockOf(zone)
const day = "2026-12-16"
const [wednesday] = clock.days(dayNumber(day), 1)
const week = clock.days(dayNumber("2026-12-14"), 7)

const event = (id: string, from: string, to: string, on = day): CalendarEvent => ({
  id,
  title: id,
  start: `${on}T${from}`,
  end: `${on}T${to}`,
})
const index = (events: readonly CalendarEvent[]) => createEventIndexer()(events, clock)
const lay = (events: readonly CalendarEvent[], maxLanes = 2) =>
  layoutDayColumn(wednesday!, timedWithin(index(events), wednesday!.start, wednesday!.end), maxLanes)
const brief = (block: DayBlock) =>
  block.kind === DayBlockKind.event
    ? [block.key, block.from / 60, block.to / 60, block.lane, block.lanes, block.depth]
    : ["busy", block.from / 60, block.to / 60, block.shown.map(({ event: { id } }) => id), block.hidden]

test("the index reads days, instants, offsets and wall times, and keeps its reading of an unchanged event", () => {
  const read = createEventIndexer()
  const trip: CalendarEvent = { id: "trip", title: "Trip", start: "2026-12-14", end: "2026-12-16" }
  const same = [
    { id: "wall", title: "", start: "2026-12-16T09:00", end: "2026-12-16T10:00" },
    { id: "offset", title: "", start: "2026-12-16T08:00Z", end: "2026-12-16T10:00+01:00" },
    { id: "date", title: "", start: new Date("2026-12-16T08:00Z"), end: Date.parse("2026-12-16T09:00Z") },
    { id: "away", title: "", start: "2026-12-16T03:00", end: "2026-12-16T04:00", timeZone: "America/New_York" },
  ]
  const first = read([trip, ...same, { id: "bad", title: "", start: "soon", end: "later" }], clock)
  expect(first.allDay).toMatchObject([{ start: dayNumber("2026-12-14"), end: dayNumber("2026-12-16") }])
  expect(new Set(first.timed.map(({ start, end }) => `${String(start)} ${String(end)}`)).size).toBe(1)
  expect(first.find("bad")).toBeUndefined()
  const second = read([trip, ...same.slice(1)], clock)
  expect(second.find("trip")).toBe(first.find("trip"))
  expect(read([trip, ...same], clockOf("Asia/Tokyo")).find("wall")?.start).not.toBe(first.find("wall")?.start)
})

test("events at the same time share lanes, and one takes the free lane beside it", () => {
  expect(
    lay([event("a", "09:00", "11:00"), event("b", "09:30", "10:00"), event("c", "12:00", "13:00")]).map(brief),
  ).toEqual([
    ["a", 9, 11, 0, 2, 0],
    ["b", 9.5, 10, 1, 2, 0],
    ["c", 12, 13, 0, 1, 0],
  ])
})

test("short events take enough room for their titles", () => {
  const [call, next] = lay([event("call", "09:00", "09:05"), event("next", "09:10", "10:00")])
  expect(call).toMatchObject({ from: 540, to: 564, lane: 0, lanes: 2 })
  expect(next).toMatchObject({ lane: 1, lanes: 2 })
})

test("with no lane left, a longer event lies behind the others with its title in sight", () => {
  const blocks = lay([
    event("fair", "09:00", "17:00"),
    event("a", "10:00", "11:00"),
    event("b", "10:00", "11:00"),
    event("c", "15:00", "16:00"),
  ])
  expect(blocks.map(brief)).toEqual([
    ["fair", 9, 17, 0, 1, 0],
    ["a", 10, 11, 0, 2, 1],
    ["b", 10, 11, 1, 2, 1],
    ["c", 15, 16, 0, 1, 1],
  ])
})

test("a crowd becomes lists of names beside their hours, and loses no event", () => {
  const crowd = Array.from({ length: 14 }, (_, at) => event(`c${String(at)}`, at < 10 ? "10:00" : "12:10", "13:30"))
  const blocks = lay(crowd)
  expect(blocks.map(brief)).toEqual([
    ["busy", 10, 12, ["c0", "c1", "c2", "c3"], 6],
    ["busy", 12, 13.5, ["c10", "c11", "c12", "c13"], 0],
  ])
  const all = blocks.flatMap((block) => (block.kind === DayBlockKind.busy ? block.entries : []))
  expect(new Set(all).size).toBe(14)
  expect(lay(crowd, Number.POSITIVE_INFINITY)).toHaveLength(14)
})

test("a short crowd grows to two rows when nothing follows it", () => {
  const crowd = ["a", "b", "c"].map((id) => event(id, "09:00", "09:15"))
  expect(lay(crowd)[0]).toMatchObject({ from: 540, hidden: 2 })
  expect(lay(crowd)[0]!.to).toBeCloseTo(540 + 120 / 2.8)
  expect(lay([...crowd, event("next", "09:30", "10:00")])[0]!.to).toBe(570)
})

test("an event over midnight is cut at each day, and a clock change moves it on the wall", () => {
  const night = index([{ id: "night", title: "", start: "2026-03-28T23:00", end: "2026-03-29T04:00" }])
  const [saturday, sunday] = clock.days(dayNumber("2026-03-28"), 2)
  const on = (zoned: typeof saturday) => layoutDayColumn(zoned!, timedWithin(night, zoned!.start, zoned!.end), 2)[0]
  expect(on(saturday)).toMatchObject({ from: 1380, to: 1440, startsHere: true, endsHere: false })
  expect(on(sunday)).toMatchObject({ from: 0, to: 240, startsHere: false, endsHere: true })
  expect(night.timed[0]!.end - night.timed[0]!.start).toBe(4 * 3_600_000)
})

test("a week's row stacks bars, then timed events, then a count", () => {
  const entries = index([
    { id: "fair", title: "", start: "2026-12-15", end: "2026-12-17" },
    { id: "trip", title: "", start: "2026-12-12", end: "2026-12-15" },
    { id: "move", title: "", start: "2026-12-17T12:00", end: "2026-12-18T13:00" },
  ])
  const meetings = index(["09:00", "10:00", "11:00"].map((from, at) => event(`m${String(at)}`, from, "12:00"))).timed
  const timed: IndexedEvent[][] = week.map((_, at) => (at === 2 ? [...meetings] : []))
  const spanning = [...entries.allDay, ...entries.timed]
  const cells = layoutWeekRow({ days: week, spanning, timed, rows: 4 })
  expect(cells[0]!.bars).toMatchObject([{ key: "trip", from: 0, days: 2, lane: 0, startsHere: false, endsHere: true }])
  expect(cells[1]!.bars).toMatchObject([{ key: "fair", days: 3, lane: 1 }])
  expect(cells[3]!.bars).toMatchObject([{ key: "move", days: 2, lane: 0 }])
  expect(cells[2]).toMatchObject({ lanes: 2, hidden: 2 })
  expect(cells[2]!.shown).toHaveLength(1)
  const tight = layoutWeekRow({ days: week, spanning, timed, rows: 2 })
  expect(tight.map(({ hidden }) => hidden)).toEqual([0, 1, 3, 1, 0, 0, 0])
})
