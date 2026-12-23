import { tagsField, withUi } from "@eskais/app-sdk"

import { CellBadges } from "@/components/ui/field-badges"
import { textOf } from "@/components/ui/field-format"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

function TagsCell({ value, text, options }: FieldCellProps<readonly string[]>) {
  return Array.isArray(value) ? <CellBadges items={value.map((tag) => textOf(tag, options.locale))} /> : text
}

/** Free words, a list of them. */
export const tags = /* @__PURE__ */ withUi(tagsField, {
  cell: TagsCell,
  control: /* @__PURE__ */ lazyControl<readonly string[]>(() => import("@/components/ui/field-tags-control")),
})
