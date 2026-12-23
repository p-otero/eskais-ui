export const DateShape = {
  day: "day",
  time: "time",
} as const
export type DateShape = (typeof DateShape)[keyof typeof DateShape]

// Spec: ECMA-376 Part 1 §18.8.30 (and BIFF8's same built-ins), the number formats that show a date or a time.
const builtInDates = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47])
const builtInDays = new Set([14, 15, 16, 17, 27, 28, 29, 30, 31, 34, 35, 36])

const literal = /"[^"]*"|\[[^\]]*\]|\\./gu

/** Whether a number format shows a date or a time, and which: `undefined` for a number. */
function dateShapeOf(formatId: number, code: string | undefined): DateShape | undefined {
  if (code !== undefined) {
    const bare = code.replace(literal, "")
    if (!/[dmyhs]/iu.test(bare)) return undefined
    return /[hs]/iu.test(bare) ? "time" : "day"
  }
  if (!builtInDates.has(formatId)) return undefined
  return builtInDays.has(formatId) ? "day" : "time"
}

const dayMs = 86_400_000
// Spec: in the 1900 date system day 1 is 1900-01-01 and day 60 the 29 February 1900 Lotus counted, which never
// was; from day 61 serials count from 1899-12-30. The 1904 system counts from 1904-01-01, day 0.
const epoch1900 = Date.UTC(1899, 11, 30)
const epoch1900Early = Date.UTC(1899, 11, 31)
const epoch1904 = Date.UTC(1904, 0, 1)
const lotusLeapDay = 60

const pad = (value: number, size = 2) => String(value).padStart(size, "0")

// Spec: a workbook keeps no time zone, so a date-time is shown as the wall-clock time it holds.
function serialDate(serial: number, shape: DateShape, date1904 = false): string {
  const base = date1904 ? epoch1904 : serial < lotusLeapDay ? epoch1900Early : epoch1900
  const wall = new Date(base + Math.round(serial * dayMs))
  const day = `${pad(wall.getUTCFullYear(), 4)}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`
  if (shape === DateShape.day && wall.getTime() % dayMs === 0) return day
  const seconds = wall.getUTCSeconds()
  const time = `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}${seconds ? `:${pad(seconds)}` : ""}`
  return serial < 1 ? time : `${day} ${time}`
}

export { dateShapeOf, serialDate }
