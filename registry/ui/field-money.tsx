import { moneyField, withUi } from "@eskais/app-sdk"

import { numberText } from "@/components/ui/field-format"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

function MoneyCell({ value, text, row, column, options }: FieldCellProps<number>) {
  return typeof value === "number" ? numberText(column, value, row, options) : text
}

/** Money: shown and typed in its currency's units, however the backend keeps it. */
export const money = /* @__PURE__ */ withUi(moneyField, {
  cell: MoneyCell,
  control: /* @__PURE__ */ lazyControl<number>(() => import("@/components/ui/field-money-control")),
})
