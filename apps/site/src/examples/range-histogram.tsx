import { useState } from "react"

import { RangeHistogram } from "@/components/ui/range-histogram"
import { histogramBuckets, type NumberRange } from "@/lib/histogram-buckets"

const prices = Array.from({ length: 600 }, (_, index) => {
  const wave = Math.sin(index * 12.9898) * 43_758.5453
  const spread = wave - Math.floor(wave)
  return Math.round(40 + spread ** 2 * 460 + (index % 7) * 6)
})

const buckets = histogramBuckets(prices, (price) => price, { count: 24 })

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })

export default function RangeHistogramDemo() {
  const [range, setRange] = useState<NumberRange | null>({ min: 100, max: 300 })
  return (
    <div className="flex w-full max-w-md flex-col gap-items">
      <RangeHistogram
        label="Price"
        locale="en-US"
        buckets={buckets}
        value={range}
        onValueChange={setRange}
        format={(value) => dollars.format(value)}
        step={1}
      />
      <p className="text-body-sm text-muted-foreground">
        {range ? `Filtering ${dollars.format(range.min)} to ${dollars.format(range.max)}` : "Every price"}
      </p>
    </div>
  )
}
