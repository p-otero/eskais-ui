import { dateField, withUi } from "@eskais/app-sdk"

import { dateFormat, dateOf } from "@/components/ui/field-format"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

function DateCell({ value, text, options }: FieldCellProps<string>) {
  const day = dateOf(value)
  return day === undefined ? text : dateFormat(options.locale, { dateStyle: "medium", timeZone: "UTC" }).format(day)
}

/** A calendar day, the same in every time zone. */
export const date = /* @__PURE__ */ withUi(dateField, {
  cell: DateCell,
  control: /* @__PURE__ */ lazyControl<string>(() => import("@/components/ui/field-date-control")),
})
