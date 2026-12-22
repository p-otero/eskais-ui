import { durationField, withUi } from "@eskais/app-sdk"

import { durationText } from "@/components/ui/field-duration-text"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

const DurationCell = ({ value, text }: FieldCellProps<string>) => durationText(value) ?? text

/** A length of time, read as `1:30:00`. */
export const duration = /* @__PURE__ */ withUi(durationField, {
  cell: DurationCell,
  control: /* @__PURE__ */ lazyControl<string | number>(() => import("@/components/ui/field-duration-control")),
})
