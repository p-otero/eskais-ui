import { timeField, withUi } from "@eskais/app-sdk"

import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

const TimeCell = ({ text }: FieldCellProps<string>) => text

/** A time of day. */
export const time = /* @__PURE__ */ withUi(timeField, {
  cell: TimeCell,
  control: /* @__PURE__ */ lazyControl<string>(() => import("@/components/ui/field-time-control")),
})
