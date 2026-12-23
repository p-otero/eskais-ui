import { describe, expect, test } from "vitest"

import { dayOfIso, isoWall, minutesPerDay, wallZone } from "@/lib/recurrence-days"
import { occurrencesOf } from "@/lib/recurrence-expand"
import { formatRecurrence, formatRule, parseRecurrence, parseRule, RecurrenceFrequency } from "@/lib/recurrence-rule"
import { keepOccurrence, shiftSeries, skipOccurrence, splitSeries } from "@/lib/recurrence-series"
import { describeRecurrence, type RecurrenceTextLabels } from "@/lib/recurrence-text"

const madrid = wallZone("Europe/Madrid")
const newYork = wallZone("America/New_York")

const wallOf = (text: string) => {
  const day = dayOfIso(text.slice(0, 10))
  if (day === undefined) throw new RangeError(text)
  const [hours = 0, minutes = 0] = text.slice(11).split(":").map(Number)
  return day * minutesPerDay + hours * 60 + minutes
}

const datesOf = (lines: string | readonly string[], start: string, { limit = 50, zone = madrid, to = "" } = {}) =>
  occurrencesOf(parseRecurrence(lines), wallOf(start), {
    limit,
    zone,
    ...(to ? { to: wallOf(to) } : {}),
  }).map((wall) => isoWall(wall).slice(0, start.length > 10 ? 16 : 10))

describe("lines", () => {
  test.each([
    "RRULE:FREQ=WEEKLY;BYDAY=TU",
    "RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630T215959Z;BYDAY=MO,TH",
    "RRULE:FREQ=MONTHLY;COUNT=6;BYDAY=-1FR",
    "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
    "RRULE:FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYMONTHDAY=2,3,4,5,6,7,8;BYDAY=TU",
    "RRULE:FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO;WKST=SU",
    "RRULE:FREQ=DAILY;UNTIL=20271231;BYHOUR=9,17;BYMINUTE=30",
  ])("%s reads back as it was written", (line) => {
    expect(formatRule(parseRule(line))).toBe(line)
  })

  test("a set keeps its dates out and in, grouped by zone and kind, and lines it doesn't know", () => {
    const lines = [
      "RRULE:FREQ=WEEKLY;BYDAY=TU",
      "EXDATE;TZID=Europe/Madrid:20261222T090000,20261229T090000",
      "EXDATE;VALUE=DATE:20270105",
      "RDATE:20270107T080000Z",
      "X-EXTRA:kept",
    ]
    const set = parseRecurrence(lines)
    expect(set.exdates).toHaveLength(3)
    expect(formatRecurrence(set)).toEqual(lines)
  })

  test("reads a bare rule, any case, and a rule wrapped in text with line breaks", () => {
    expect(parseRecurrence("freq=weekly;byday=tu").rule).toEqual({
      frequency: RecurrenceFrequency.weekly,
      interval: 1,
      byDay: [{ weekday: 2 }],
    })
    expect(parseRecurrence("RRULE:FREQ=DAILY\r\nEXDATE:20261222T090000").exdates).toHaveLength(1)
  })

  test.each([
    ["RRULE:FREQ=HOURLY", /HOURLY/u],
    ["RRULE:FREQ=WEEKLY;COUNT=2;UNTIL=20270101", /COUNT or UNTIL, not both/u],
    ["RRULE:FREQ=WEEKLY;BYDAY=XX", /XX/u],
    ["RRULE:FREQ=MONTHLY;BYMONTHDAY=32", /32/u],
    ["RRULE:INTERVAL=2", /FREQ/u],
  ])("refuses %s with why", (line, why) => {
    expect(() => parseRecurrence(line)).toThrow(why)
  })
})

const twoWeekly = (weekStart: string) => `RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=${weekStart}`

describe("RFC 5545 examples", () => {
  test("every other week on Monday, Wednesday and Friday until 24 December 1997", () => {
    const dates = datesOf(
      "RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=19971224T000000Z;WKST=SU;BYDAY=MO,WE,FR",
      "1997-09-01T09:00",
      { zone: newYork },
    )
    expect(dates).toHaveLength(25)
    expect(dates.slice(0, 7)).toEqual([
      "1997-09-01T09:00",
      "1997-09-03T09:00",
      "1997-09-05T09:00",
      "1997-09-15T09:00",
      "1997-09-17T09:00",
      "1997-09-19T09:00",
      "1997-09-29T09:00",
    ])
    expect(dates.at(-1)).toBe("1997-12-22T09:00")
  })

  test("monthly on the first Friday, 10 times", () => {
    expect(datesOf("RRULE:FREQ=MONTHLY;COUNT=10;BYDAY=1FR", "1997-09-05")).toEqual([
      "1997-09-05",
      "1997-10-03",
      "1997-11-07",
      "1997-12-05",
      "1998-01-02",
      "1998-02-06",
      "1998-03-06",
      "1998-04-03",
      "1998-05-01",
      "1998-06-05",
    ])
  })

  test("every Friday the 13th, the start left out", () => {
    const lines = ["RRULE:FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13", "EXDATE;VALUE=DATE:19970902"]
    expect(datesOf(lines, "1997-09-02", { limit: 5 })).toEqual([
      "1998-02-13",
      "1998-03-13",
      "1998-11-13",
      "1999-08-13",
      "2000-10-13",
    ])
  })

  test("the last work day of the month", () => {
    expect(datesOf("RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1", "1997-09-30", { limit: 6 })).toEqual([
      "1997-09-30",
      "1997-10-31",
      "1997-11-28",
      "1997-12-31",
      "1998-01-30",
      "1998-02-27",
    ])
  })

  test("US presidential election day", () => {
    const rule = "RRULE:FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8"
    expect(datesOf(rule, "1996-11-05", { limit: 3 })).toEqual(["1996-11-05", "2000-11-07", "2004-11-02"])
  })

  test("the second-to-last Monday, 6 times", () => {
    expect(datesOf("RRULE:FREQ=MONTHLY;COUNT=6;BYDAY=-2MO", "1997-09-22")).toEqual([
      "1997-09-22",
      "1997-10-20",
      "1997-11-17",
      "1997-12-22",
      "1998-01-19",
      "1998-02-16",
    ])
  })

  test("the week's start changes which Sundays a two-weekly rule reaches", () => {
    expect(datesOf(twoWeekly("MO"), "1997-08-05")).toEqual(["1997-08-05", "1997-08-10", "1997-08-19", "1997-08-24"])
    expect(datesOf(twoWeekly("SU"), "1997-08-05")).toEqual(["1997-08-05", "1997-08-17", "1997-08-19", "1997-08-31"])
  })
})

describe("calendar edges", () => {
  test("day 31 skips the months without one, and -1 is every month's last day", () => {
    expect(datesOf("RRULE:FREQ=MONTHLY;BYMONTHDAY=31", "2026-01-31", { limit: 5 })).toEqual([
      "2026-01-31",
      "2026-03-31",
      "2026-05-31",
      "2026-07-31",
      "2026-08-31",
    ])
    expect(datesOf("RRULE:FREQ=MONTHLY;BYMONTHDAY=-1", "2026-01-31", { limit: 4 })).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ])
  })

  test("a fifth Friday only in the months that have one", () => {
    expect(datesOf("RRULE:FREQ=MONTHLY;BYDAY=5FR", "2026-01-30", { limit: 4 })).toEqual([
      "2026-01-30",
      "2026-05-29",
      "2026-07-31",
      "2026-10-30",
    ])
  })

  test("29 February repeats only in leap years, 2100 not one", () => {
    expect(datesOf("RRULE:FREQ=YEARLY;COUNT=3", "2024-02-29")).toEqual(["2024-02-29", "2028-02-29", "2032-02-29"])
    expect(datesOf("RRULE:FREQ=YEARLY", "2096-02-29", { limit: 2 })).toEqual(["2096-02-29", "2104-02-29"])
  })

  test("the start always counts, even off the rule", () => {
    expect(datesOf("RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO", "2026-12-16")).toEqual([
      "2026-12-16",
      "2026-12-21",
      "2026-12-28",
    ])
  })

  test("a rule that never matches ends instead of searching forever", () => {
    expect(datesOf("RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", "2026-01-01")).toEqual(["2026-01-01"])
  })
})

describe("time zones", () => {
  test("9:00 in Madrid stays 9:00 through the change to summer and back", () => {
    const set = parseRecurrence("RRULE:FREQ=DAILY;COUNT=3")
    const spring = occurrencesOf(set, wallOf("2026-03-28T09:00"), { zone: madrid }).map(madrid.instantOf)
    expect(spring.map((instant) => new Date(instant).toISOString())).toEqual([
      "2026-03-28T08:00:00.000Z",
      "2026-03-29T07:00:00.000Z",
      "2026-03-30T07:00:00.000Z",
    ])
    const autumn = occurrencesOf(set, wallOf("2026-10-24T09:00"), { zone: madrid }).map(madrid.instantOf)
    expect(autumn.map((instant) => new Date(instant).toISOString())).toEqual([
      "2026-10-24T07:00:00.000Z",
      "2026-10-25T08:00:00.000Z",
      "2026-10-26T08:00:00.000Z",
    ])
  })

  test("2:30 on the night the clocks go forward happens at 3:30; on the night they go back, at the first 2:30", () => {
    expect(new Date(madrid.instantOf(wallOf("2026-03-29T02:30"))).toISOString()).toBe("2026-03-29T01:30:00.000Z")
    expect(new Date(madrid.instantOf(wallOf("2026-10-25T02:30"))).toISOString()).toBe("2026-10-25T00:30:00.000Z")
    expect(datesOf("RRULE:FREQ=DAILY;COUNT=3", "2026-03-28T02:30")).toEqual([
      "2026-03-28T02:30",
      "2026-03-29T02:30",
      "2026-03-30T02:30",
    ])
  })

  test("UNTIL in UTC ends a Madrid series on the zone's day, and EXDATE in another zone skips the same instant", () => {
    const lines = ["RRULE:FREQ=DAILY;UNTIL=20261218T080000Z", "EXDATE;TZID=America/New_York:20261217T030000"]
    expect(datesOf(lines, "2026-12-15T09:00")).toEqual(["2026-12-15T09:00", "2026-12-16T09:00", "2026-12-18T09:00"])
  })
})

describe("series", () => {
  const place = { zone: madrid, allDay: false }
  const weekly = parseRecurrence("RRULE:FREQ=WEEKLY;BYDAY=MO,WE")
  const start = wallOf("2026-12-07T09:00")

  test("skip and keep a date", () => {
    const skipped = skipOccurrence(weekly, wallOf("2026-12-09T09:00"), place)
    expect(formatRecurrence(skipped)).toEqual([
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
      "EXDATE;TZID=Europe/Madrid:20261209T090000",
    ])
    expect(keepOccurrence(skipped, wallOf("2026-12-09T09:00"), place)).toEqual(weekly)
  })

  test("splitting ends the first part the second before and keeps its count across both", () => {
    const { before, after } = splitSeries(weekly, start, wallOf("2026-12-16T09:00"), place)
    expect(formatRecurrence(before ?? weekly)).toEqual(["RRULE:FREQ=WEEKLY;UNTIL=20261216T075959Z;BYDAY=MO,WE"])
    expect(formatRecurrence(after)).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"])
    const counted = splitSeries(
      parseRecurrence("RRULE:FREQ=WEEKLY;COUNT=6;BYDAY=MO,WE"),
      start,
      wallOf("2026-12-16T09:00"),
      place,
    )
    expect(formatRule(counted.before!.rule!)).toBe("RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO,WE")
    expect(formatRule(counted.after.rule!)).toBe("RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO,WE")
    expect(splitSeries(weekly, start, start, place).before).toBeNull()
  })

  test("shifting a series moves its weekdays and its skipped dates", () => {
    const skipped = skipOccurrence(weekly, wallOf("2026-12-09T09:00"), place)
    expect(formatRecurrence(shiftSeries(skipped, 1, 30))).toEqual([
      "RRULE:FREQ=WEEKLY;BYDAY=TU,TH",
      "EXDATE;TZID=Europe/Madrid:20261210T093000",
    ])
  })
})

const say = (lines: string | string[], start: string, options = {}) =>
  describeRecurrence(parseRecurrence(lines), wallOf(start), { locale: "en-GB", zone: madrid, ...options })

describe("sentences", () => {
  test.each([
    ["RRULE:FREQ=WEEKLY;BYMONTH=1,2,3,4,5,6,7,9,10,11,12;BYDAY=TU", "Weekly on Tuesday, except in August, at 9:00"],
    ["RRULE:FREQ=MONTHLY;BYDAY=-1FR", "Monthly on the last Friday, at 9:00"],
    [
      "RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630T215959Z;BYDAY=MO,TH",
      "Every 2 weeks on Monday and Thursday, at 9:00, until 30 June 2027",
    ],
    ["RRULE:FREQ=MONTHLY;COUNT=6;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1", "Monthly on the last weekday, at 9:00, 6 times"],
    ["RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH", "Annually on the fourth Thursday of November, at 9:00"],
    ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "Every weekday, at 9:00"],
  ])("%s", (line, sentence) => {
    expect(say(line, "2026-12-15T09:00")).toBe(sentence)
  })

  test("another language reorders and agrees through its labels", () => {
    const spanish: Partial<RecurrenceTextLabels> = {
      every: (unit, interval) =>
        interval === 1
          ? { day: "Cada día", week: "Cada semana", month: "Cada mes", year: "Cada año" }[unit]
          : `Cada ${String(interval)} ${{ day: "días", week: "semanas", month: "meses", year: "años" }[unit]}`,
      onWeekdays: (days) => `los ${days}`,
      nthWeekday: (nth, day) => `el ${nth === -1 ? "último" : `${String(nth)}.º`} ${day}`,
      onNth: (days) => days,
      at: (time) => `a las ${time}`,
      until: (date) => `hasta el ${date}`,
      exceptMonths: (months) => `salvo en ${months}`,
      sentence: ({ every, on, months, at, end }) =>
        [[every, on].filter(Boolean).join(" "), months, at, end].filter(Boolean).join(", "),
    }
    const options = { locale: "es", labels: spanish }
    expect(say("RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630T215959Z;BYDAY=MO,TH", "2026-12-15T09:00", options)).toBe(
      "Cada 2 semanas los lunes y jueves, a las 9:00, hasta el 30 de junio de 2027",
    )
    expect(say("RRULE:FREQ=MONTHLY;BYDAY=-1FR", "2026-12-15T09:00", options)).toBe(
      "Cada mes el último viernes, a las 9:00",
    )
  })
})
