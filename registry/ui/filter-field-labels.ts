import type { RangeHistogramLabels } from "@/components/ui/range-histogram-labels"
import type { NumberOp } from "@/lib/filter-schema"

type FilterFieldLabels = {
  /** The choice that clears a single option or a boolean. */
  any: string
  yes: string
  no: string
  from: string
  to: string
  min: string
  max: string
  value: string
  comparison: string
  operators: Record<NumberOp | "between", string>
  /** In place of a control that couldn't load, beside a button that says `retry`. */
  failed: string
  retry: string
  /** The words of a number field shown over a distribution; `min` and `max` come from the labels above. */
  range?: Partial<RangeHistogramLabels>
}

const filterFieldLabels: FilterFieldLabels = {
  any: "Any",
  yes: "Yes",
  no: "No",
  from: "From",
  to: "To",
  min: "Minimum",
  max: "Maximum",
  value: "Value",
  comparison: "Comparison",
  operators: {
    eq: "Equals",
    neq: "Is not",
    lt: "Less than",
    lte: "At most",
    gt: "More than",
    gte: "At least",
    between: "Between",
  },
  failed: "This filter couldn't load.",
  retry: "Try again",
}

export { filterFieldLabels }
export type { FilterFieldLabels }
