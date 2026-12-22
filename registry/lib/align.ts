/** Where something sits along a line: at its start, centered or at its end, in the writing direction. */
export const Align = {
  start: "start",
  center: "center",
  end: "end",
} as const
export type Align = (typeof Align)[keyof typeof Align]
