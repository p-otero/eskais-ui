import { colorField, withUi } from "@eskais/app-sdk"

import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"

function ColorCell({ value }: FieldCellProps<string>) {
  return (
    <span data-slot="resource-cell-color" className="inline-flex items-center gap-inline">
      <span aria-hidden className="size-3.5 shrink-0 rounded-full border" style={{ background: value }} />
      <span className="font-mono">{value}</span>
    </span>
  )
}

/** A colour, as CSS writes it. */
export const color = /* @__PURE__ */ withUi(colorField, {
  cell: ColorCell,
  control: /* @__PURE__ */ lazyControl<string>(() => import("@/components/ui/field-color-control")),
})
