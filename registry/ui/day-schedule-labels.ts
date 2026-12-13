/** A slot or a booking as its name reads it: times already in the locale's clock, the column's label if any. */
type DayScheduleCellText = { start: string; end: string; column: string | undefined }

type DayScheduleLabels = {
  previousDay: string
  nextDay: string
  /** Names the column of times. */
  time: string
  /** A free slot's name. */
  free: (slot: DayScheduleCellText) => string
  /** A slot no one may take, like one in the past. */
  unavailable: (slot: DayScheduleCellText) => string
  /** A booking's name. */
  booking: (booking: DayScheduleCellText & { title: string }) => string
}

const where = (column: string | undefined) => (column === undefined ? "" : `${column}, `)

const dayScheduleLabels: DayScheduleLabels = {
  previousDay: "Previous day",
  nextDay: "Next day",
  time: "Time",
  free: ({ start, end, column }) => `${where(column)}${start} to ${end}, free`,
  unavailable: ({ start, end, column }) => `${where(column)}${start} to ${end}, unavailable`,
  booking: ({ title, start, end, column }) => `${title}, ${where(column)}${start} to ${end}`,
}

export { dayScheduleLabels }
export type { DayScheduleCellText, DayScheduleLabels }
