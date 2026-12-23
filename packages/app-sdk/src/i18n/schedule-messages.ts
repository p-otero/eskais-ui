import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { scheduleEn } from "./catalog-en-features.ts"
import type { ScheduleCellText, ScheduleLabels } from "../core/schedule-labels.ts"
import type { MessageValues } from "./format.ts"

const InColumn = { yes: "yes", no: "no" } as const

const scheduleCell = ({ start, end, column }: ScheduleCellText) => ({
  start,
  end,
  column: column ?? "",
  inColumn: column === undefined ? InColumn.no : InColumn.yes,
})

/** `ScheduleLabels` in a locale; `useLabels(scheduleLabelsOf)` reads it in the layer's. */
export const scheduleLabelsOf: LabelsOf<ScheduleLabels> = /* @__PURE__ */ defineLabels(
  { schedule: scheduleEn },
  ({ t }) => {
    const s = (key: string, values?: MessageValues) => t(`schedule.${key}`, values)
    const cell = scheduleCell
    return {
      previousDay: s("previousDay"),
      nextDay: s("nextDay"),
      time: s("time"),
      free: (slot) => s("free", cell(slot)),
      unavailable: (slot) => s("unavailable", cell(slot)),
      booking: (booking) => s("booking", { ...cell(booking), title: booking.title }),
    }
  },
)
