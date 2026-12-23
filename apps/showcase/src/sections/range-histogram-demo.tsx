import { useMemo, useRef, useState } from "react"

import { FilterField } from "@/components/ui/filter-field"
import { RangeHistogram } from "@/components/ui/range-histogram"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { FilterFieldKind } from "@/lib/filter-schema"
import { histogramBuckets, type HistogramBucket, type NumberRange } from "@/lib/histogram-buckets"
import { cn } from "@/lib/utils"

const OrderStatus = { all: "all", paid: "paid", pending: "pending", refunded: "refunded" } as const
type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus]

type Order = { id: number; status: Exclude<OrderStatus, typeof OrderStatus.all>; total: number }

const statusLabels: Record<OrderStatus, string> = {
  all: "All",
  paid: "Paid",
  pending: "Pending",
  refunded: "Refunded",
}

function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return state / 4_294_967_296
  }
}

function makeOrders(count: number): Order[] {
  const random = seeded(7)
  return Array.from({ length: count }, (_, id) => {
    const pick = random()
    const status = pick < 0.62 ? OrderStatus.paid : pick < 0.88 ? OrderStatus.pending : OrderStatus.refunded
    const spread = status === OrderStatus.pending ? 0.7 : 0.55
    const centre = status === OrderStatus.paid ? 6.6 : status === OrderStatus.pending ? 5.9 : 6.2
    const normal = Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random())
    const total = Math.round(Math.exp(centre + spread * normal))
    return { id, status, total: id === 17 ? 48_000 : total }
  })
}

const orders = makeOrders(2400)

const euros = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })
const formatEuros = (value: number) => euros.format(value)

const latency = 320

function OrdersRange({ locale, bucketCount = 32 }: { locale: string; bucketCount?: number }) {
  const [status, setStatus] = useState<OrderStatus>(OrderStatus.all)
  const [shownStatus, setShownStatus] = useState<OrderStatus>(OrderStatus.all)
  const [range, setRange] = useState<NumberRange | null>(null)
  const pending = useRef<number | undefined>(undefined)
  const loading = status !== shownStatus
  const rows = useMemo(
    () => (shownStatus === OrderStatus.all ? orders : orders.filter((order) => order.status === shownStatus)),
    [shownStatus],
  )
  const buckets = useMemo(
    () => histogramBuckets(rows, (order) => order.total, { count: bucketCount }),
    [rows, bucketCount],
  )
  const matching = range
    ? rows.filter((order) => order.total >= range.min && order.total <= range.max).length
    : rows.length
  return (
    <div data-slot="range-histogram-demo-orders" className="flex w-full max-w-xl flex-col gap-group">
      <SegmentedControl<OrderStatus>
        aria-label="Order status"
        value={status}
        onValueChange={(next) => {
          if (next === null) return
          setStatus(next)
          window.clearTimeout(pending.current)
          pending.current = window.setTimeout(() => {
            setShownStatus(next)
          }, latency)
        }}
      >
        <SegmentedControlIndicator />
        {Object.values(OrderStatus).map((value) => (
          <SegmentedControlItem key={value} value={value}>
            {statusLabels[value]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <RangeHistogram
        label="Order total"
        buckets={buckets}
        loading={loading}
        value={range}
        onValueChange={setRange}
        format={formatEuros}
        step={1}
        locale={locale}
      />
      <p data-slot="range-histogram-demo-applied" className="text-body-sm text-muted-foreground tabular-nums">
        {`${new Intl.NumberFormat(locale).format(matching)} orders shown`}
      </p>
    </div>
  )
}

const uneven: HistogramBucket[] = [
  { from: 0, to: 10, count: 40 },
  { from: 10, to: 25, count: 64 },
  { from: 25, to: 50, count: 52 },
  { from: 50, to: 100, count: 31 },
  { from: 100, to: 250, count: 18 },
  { from: 250, to: 1000, count: 6 },
]

const spike: HistogramBucket[] = [3, 5, 8, 6, 4, 220, 7, 5, 3, 2, 1, 1].map((count, index) => ({
  from: index * 5,
  to: index * 5 + 5,
  count,
}))

const denseWidth = 10

const dense: HistogramBucket[] = Array.from({ length: 200 }, (_, index) => ({
  from: index * denseWidth,
  to: (index + 1) * denseWidth,
  count: orders.filter((order) => order.total >= index * denseWidth && order.total < (index + 1) * denseWidth).length,
}))

const noBuckets: readonly HistogramBucket[] = []

const states = [
  { key: "uneven", label: "Delivery time (days)", buckets: uneven, loading: false },
  { key: "outlier", label: "Basket size", buckets: spike, loading: false },
  { key: "single", label: "Seats", buckets: [{ from: 4, to: 4, count: 12 }], loading: false },
  { key: "empty", label: "Discount", buckets: noBuckets, loading: false },
  { key: "loading", label: "Weight", buckets: noBuckets, loading: true },
  { key: "dense", label: "Total, 200 buckets", buckets: dense, loading: false },
] as const

const orderBuckets = histogramBuckets(orders, (order) => order.total, { count: 24 })
const totalField = { kind: FilterFieldKind.number, label: "Order total, as a filter field" } as const

function FilterFieldRange({ locale }: { locale: string }) {
  const [value, setValue] = useState<unknown>()
  return (
    <div data-case="filter-field" className="min-w-0">
      <FilterField
        field={totalField}
        value={value}
        onValueChange={setValue}
        distribution={{ buckets: orderBuckets }}
        locale={locale}
      />
    </div>
  )
}

/** Orders filtered by status and by their total, then each state the histogram can be in. */
function RangeHistogramDemo({ locale = "en-GB", className }: { locale?: string; className?: string }) {
  return (
    <div className={cn("flex w-full flex-col gap-section", className)}>
      <OrdersRange locale={locale} />
      <div className="grid w-full gap-section @container sm:grid-cols-2 lg:grid-cols-3">
        {states.map((state) => (
          <div key={state.key} data-case={state.key} className="min-w-0">
            <RangeHistogram
              label={state.label}
              buckets={state.buckets}
              loading={state.loading}
              inputs={false}
              locale={locale}
            />
          </div>
        ))}
        <FilterFieldRange locale={locale} />
      </div>
    </div>
  )
}

export { RangeHistogramDemo }
