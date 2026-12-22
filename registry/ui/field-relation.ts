import { relationField, withUi } from "@eskais/app-sdk"

import { lazyControl } from "@/components/ui/field-parts"
import { RelationCell } from "@/components/ui/resource-relation-cell"

/** Another resource's record: linked in a cell, picked by name in a form. */
export const relation = /* @__PURE__ */ withUi(relationField, {
  cell: RelationCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-relation-control")),
})
