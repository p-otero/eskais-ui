import { flagField, withUi } from "@eskais/app-sdk"

import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

const FlagCell = ({ value, options }: FieldCellProps<boolean>) => (value ? options.labels.yes : options.labels.no)

/** Yes or no. */
export const flag = /* @__PURE__ */ withUi(flagField, {
  cell: FlagCell,
  control: /* @__PURE__ */ lazyControl<boolean>(() => import("@/components/ui/field-flag-control")),
})
