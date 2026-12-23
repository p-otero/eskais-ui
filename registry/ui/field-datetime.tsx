import { ColumnKind, datetimeField, withUi } from "@eskais/app-sdk"

import { dateFormat, dateOf } from "@/components/ui/field-format"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"
import { RelativeTime } from "@/components/ui/relative-time"

function DatetimeCell({ value, text, column, options }: FieldCellProps<string>) {
  const instant = dateOf(value)
  if (instant === undefined) return text
  if (column.kind === ColumnKind.relativeTime)
    return <RelativeTime value={instant} now={options.now} locale={options.locale} formatStyle="short" />
  return dateFormat(options.locale, { dateStyle: "medium", timeStyle: "short" }).format(instant)
}

/** An instant, in the reader's time zone, or the time since with `relative`. */
export const datetime = /* @__PURE__ */ withUi(datetimeField, {
  cell: DatetimeCell,
  control: /* @__PURE__ */ lazyControl<string>(() => import("@/components/ui/field-datetime-control")),
})
