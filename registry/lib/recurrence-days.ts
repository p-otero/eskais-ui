/**
 * Days and wall times as plain numbers: a day counts from 1970-01-01, and a wall time is the minutes since that day's
 * midnight on a clock, so `day * 1440 + minutes`. Both add and compare as numbers, with no `Date` and no zone.
 */

const minutesPerDay = 1440
const minuteMs = 60_000
const dayMs = minutesPerDay * minuteMs

/** A date on the calendar: its year, its month (1 to 12) and its day of the month. */
type CivilDate = { year: number; month: number; date: number }

/** The day number of a date. Spec: Howard Hinnant's days_from_civil, exact for every proleptic Gregorian date. */
function dayOfCivil(year: number, month: number, date: number): number {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yearOfEra = y - era * 400
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + date - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146_097 + dayOfEra - 719_468
}

/** The date of a day number. Spec: Howard Hinnant's civil_from_days. */
function civilOf(day: number): CivilDate {
  const z = day + 719_468
  const era = Math.floor(z / 146_097)
  const dayOfEra = z - era * 146_097
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365,
  )
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const shifted = Math.floor((5 * dayOfYear + 2) / 153)
  const date = dayOfYear - Math.floor((153 * shifted + 2) / 5) + 1
  const month = shifted < 10 ? shifted + 3 : shifted - 9
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, date }
}

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

const monthLength = (year: number, month: number) => (month === 2 && isLeapYear(year) ? 29 : lengths[month - 1]!)

/** 0 Sunday to 6 Saturday. */
const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7

const pad = (value: number, width = 2) => String(value).padStart(width, "0")

/** `2026-12-16`. */
function isoDay(day: number) {
  const { year, month, date } = civilOf(day)
  return `${pad(year, 4)}-${pad(month)}-${pad(date)}`
}

const isoDayPattern = /^(\d{4})-(\d{2})-(\d{2})$/u

/** The day number of `2026-12-16`, or `undefined` for anything else or a date that doesn't exist. */
function dayOfIso(text: string): number | undefined {
  const match = isoDayPattern.exec(text)
  if (!match) return undefined
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (month < 1 || month > 12 || date < 1 || date > monthLength(year, month)) return undefined
  return dayOfCivil(year, month, date)
}

/** `2026-12-16T09:30`. */
const isoWall = (wall: number) => {
  const day = Math.floor(wall / minutesPerDay)
  const minutes = wall - day * minutesPerDay
  return `${isoDay(day)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

/** How a zone turns instants into wall times and back. */
type WallZone = {
  timeZone: string | undefined
  /** The wall time an instant shows, in whole minutes. */
  wallOf: (instant: number) => number
  /**
   * The instant a wall time names. Spec (RFC 5545 3.3.5): a time a clock change skips is read with the offset before
   * the change, so it moves on by what was skipped; a time that happens twice is the first.
   */
  instantOf: (wall: number) => number
}

const partsFormats = new Map<string, Intl.DateTimeFormat>()

function formatOf(timeZone: string) {
  let format = partsFormats.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
    partsFormats.set(timeZone, format)
  }
  return format
}

function offsetReader(timeZone: string | undefined) {
  if (timeZone === undefined) return (instant: number) => -new Date(instant).getTimezoneOffset()
  if (timeZone === "UTC") return () => 0
  const format = formatOf(timeZone)
  return (instant: number) => {
    const read: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {}
    for (const part of format.formatToParts(instant)) read[part.type] = Number(part.value)
    const wall = dayOfCivil(read.year ?? 1970, read.month ?? 1, read.day ?? 1) * minutesPerDay
    return wall + (read.hour ?? 0) * 60 + (read.minute ?? 0) - Math.floor(instant / minuteMs)
  }
}

const zones = new Map<string, WallZone>()

/** A zone's wall times, through `Intl`: the runtime's own zone without one. Kept for the next call. */
function wallZone(timeZone?: string): WallZone {
  const known = zones.get(timeZone ?? "")
  if (known) return known
  const offsetAt = offsetReader(timeZone)
  const zone: WallZone = {
    timeZone,
    wallOf: (instant) => Math.floor(instant / minuteMs) + offsetAt(instant),
    instantOf: (wall) => {
      const asUtc = wall * minuteMs
      const [before, after] = [offsetAt(asUtc - dayMs), offsetAt(asUtc + dayMs)]
      if (before === after) return asUtc - before * minuteMs
      const fits = [before, after].filter((offset) => offsetAt(asUtc - offset * minuteMs) === offset)
      if (fits.length === 0) return asUtc - before * minuteMs
      return Math.min(...fits.map((offset) => asUtc - offset * minuteMs))
    },
  }
  zones.set(timeZone ?? "", zone)
  return zone
}

export {
  civilOf,
  dayMs,
  dayOfCivil,
  dayOfIso,
  isLeapYear,
  isoDay,
  isoWall,
  minuteMs,
  minutesPerDay,
  monthLength,
  pad,
  wallZone,
  weekdayOf,
}
export type { CivilDate, WallZone }
