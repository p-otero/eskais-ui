import { groupField, withUi } from "@eskais/app-sdk"

import { GroupCell } from "@/components/ui/field-group-cell"
import { lazyControl } from "@/components/ui/field-parts"

/** A record inside the record: its fields under one label. */
export const group = /* @__PURE__ */ withUi(groupField, {
  cell: GroupCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-group-control")),
})
