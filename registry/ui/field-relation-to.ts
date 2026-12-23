import { relationToField, withUi } from "@eskais/app-sdk"

import { lazyControl } from "@/components/ui/field-parts"
import { RelationCell } from "@/components/ui/resource-relation-cell"

/** `relation` for the second of two resources that name each other: by key, with what its record carries. */
export const relationTo = /* @__PURE__ */ withUi(relationToField, {
  cell: RelationCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-relation-control")),
})
