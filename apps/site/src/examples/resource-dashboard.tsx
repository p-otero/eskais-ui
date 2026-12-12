import {
  Aggregate,
  Compare,
  defineDashboard,
  defineMetric,
  defineResource,
  defineValues,
  memoryService,
  MetricFormat,
  TimeBucket,
} from "@eskais/app-sdk"
import { z } from "zod"

import { ResourceDashboard } from "@/components/ui/resource-dashboard"

import { Backoffice } from "./app-sdk-backoffice"

const Status = { open: "open", paid: "paid", refunded: "refunded" } as const

const statuses = defineValues(Status, {
  labels: { open: "Open", paid: "Paid", refunded: "Refunded" },
  tones: { paid: "success", refunded: "destructive" },
})

const order = z.object({
  id: z.number(),
  status: z.enum(Status).meta({ title: "Status" }),
  total: z.number().meta({ title: "Total" }),
  placedAt: z.iso.datetime().meta({ title: "Placed" }),
})

const now = Date.UTC(2026, 11, 12, 12)
const day = 86_400_000

const orders = defineResource<z.infer<typeof order>>()({
  key: "docs-dashboard-orders",
  label: { one: "Order", other: "Orders" },
  schema: order,
  service: memoryService(order, {
    rows: Array.from({ length: 60 }, (_, index) => ({
      id: index + 1,
      status: index % 7 === 0 ? Status.refunded : index % 3 === 0 ? Status.open : Status.paid,
      total: 40 + ((index * 37) % 160),
      placedAt: new Date(now - (index % 28) * day - index * 3_600_000).toISOString(),
    })),
  }),
  columns: [{ key: "status", values: statuses }, { key: "total" }, { key: "placedAt" }],
  filters: [{ key: "status" }],
})

const sales = defineDashboard({
  id: "docs-sales",
  label: "Sales",
  metrics: [
    defineMetric(orders, {
      id: "revenue",
      label: "Revenue",
      aggregate: Aggregate.sum,
      field: "total",
      filter: { status: Status.paid },
      period: { field: "placedAt", days: 14 },
      compare: Compare.previousPeriod,
      format: MetricFormat.currency,
      currency: "EUR",
      target: 3000,
    }),
    defineMetric(orders, {
      id: "open",
      label: "Open orders",
      aggregate: Aggregate.count,
      filter: { status: Status.open },
    }),
    defineMetric(orders, { id: "byStatus", label: "By status", aggregate: Aggregate.count, groupBy: "status" }),
    defineMetric(orders, {
      id: "daily",
      label: "Orders per day",
      aggregate: Aggregate.count,
      period: { field: "placedAt", days: 14 },
      timeBucket: TimeBucket.day,
    }),
  ],
})

export default function ResourceDashboardDemo() {
  return <Backoffice>{() => <ResourceDashboard dashboard={sales} now={now} className="w-full" />}</Backoffice>
}
