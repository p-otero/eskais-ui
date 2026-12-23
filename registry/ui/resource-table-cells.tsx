import type { ReactNode } from "react"

import type { SortValue } from "@/lib/data-table-model"
import { stringOf } from "@/lib/narrow"

/** A cell at rest that will choose its value in place: on a touch screen, already as tall as the control that comes. */
function cellPlace(children: ReactNode) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center pointer-coarse:min-h-(--control-height-touch)">
      {children}
    </span>
  )
}

function sortValueOf(value: unknown): SortValue {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value
  if (typeof value === "bigint" || value === null || value === undefined || value instanceof Date) return value
  return stringOf(value)
}

export { cellPlace, sortValueOf }
