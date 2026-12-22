import { numberField, withUi } from "@eskais/app-sdk"

import { numberText } from "@/components/ui/field-format"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

function NumberCell({ value, text, row, column, options }: FieldCellProps<number>) {
  return typeof value === "number" ? numberText(column, value, row, options) : text
}

/** A number that isn't money. */
export const number = /* @__PURE__ */ withUi(numberField, {
  cell: NumberCell,
  control: /* @__PURE__ */ lazyControl<number>(() => import("@/components/ui/field-number-control")),
})
