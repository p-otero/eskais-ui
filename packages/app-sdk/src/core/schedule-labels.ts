/** A slot or a booking as its name reads it: times in the locale's clock, the column's label if the day has columns. */
export type ScheduleCellText = { start: string; end: string; column: string | undefined }

export type ScheduleLabels = {
  previousDay: string
  nextDay: string
  /** Names the column of times. */
  time: string
  /** A free slot's name: "Room A, 9:00 to 9:30, free". */
  free: (slot: ScheduleCellText) => string
  /** A slot no one may take, like one in the past. */
  unavailable: (slot: ScheduleCellText) => string
  /** A booking's name: "Team sync, Room A, 9:00 to 10:00". */
  booking: (booking: ScheduleCellText & { title: string }) => string
}

const where = (column: string | undefined) => (column === undefined ? "" : `${column}, `)

export const scheduleLabelsEn: ScheduleLabels = {
  previousDay: "Previous day",
  nextDay: "Next day",
  time: "Time",
  free: ({ start, end, column }) => `${where(column)}${start} to ${end}, free`,
  unavailable: ({ start, end, column }) => `${where(column)}${start} to ${end}, unavailable`,
  booking: ({ title, start, end, column }) => `${title}, ${where(column)}${start} to ${end}`,
}

export const scheduleLabelsEs: ScheduleLabels = {
  previousDay: "Día anterior",
  nextDay: "Día siguiente",
  time: "Hora",
  free: ({ start, end, column }) => `${where(column)}${start} a ${end}, libre`,
  unavailable: ({ start, end, column }) => `${where(column)}${start} a ${end}, no disponible`,
  booking: ({ title, start, end, column }) => `${title}, ${where(column)}${start} a ${end}`,
}
