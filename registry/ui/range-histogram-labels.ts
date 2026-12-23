/** How many values a range holds, for its words: `text` is the count written in the locale. */
type RangeHistogramCount = {
  count: number
  text: string
  /** False when the range cuts a bucket, so the count is worked out from its share of that bucket. */
  exact: boolean
}

type RangeHistogramLabels = {
  /** Names the lower thumb and the lower number box. */
  min: string
  /** Names the upper thumb and the upper number box. */
  max: string
  /** The count beside the label, also read with the range once it's chosen. */
  results: (count: RangeHistogramCount) => string
  /** A range in words, from its two ends already formatted. */
  between: (from: string, to: string) => string
  /** Instead of the bars, when there are no values to count. */
  empty: string
  /** The caption of the table that reads the distribution to screen readers. */
  distribution: (label: string) => string
  /** The table's column of ranges. */
  range: string
  /** The table's column of counts. */
  count: string
}

const rangeHistogramLabels: RangeHistogramLabels = {
  min: "Minimum",
  max: "Maximum",
  results: ({ count, text, exact }) => `${exact ? "" : "About "}${text} ${count === 1 ? "result" : "results"}`,
  between: (from, to) => `${from} – ${to}`,
  empty: "No values to show",
  distribution: (label) => `${label} distribution`,
  range: "Range",
  count: "Count",
}

export { rangeHistogramLabels }
export type { RangeHistogramCount, RangeHistogramLabels }
