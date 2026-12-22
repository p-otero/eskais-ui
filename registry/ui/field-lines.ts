import { linesField, withUi } from "@eskais/app-sdk"

import { LinesCell } from "@/components/ui/field-lines-cell"
import { lazyControl } from "@/components/ui/field-parts"

/** A record's own lines: a small table to read, rows to add, move and remove in a form. */
export const lines = /* @__PURE__ */ withUi(linesField, {
  cell: LinesCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-lines-control")),
})
