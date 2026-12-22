import { Aggregate, Compare, defineDashboard, defineMetric, MetricFormat, TimeBucket } from "@eskais/app-sdk/features"
import { defineResource, defineValues, memoryService, MoneyUnits } from "@eskais/app-sdk"
import { z } from "zod"

import { choice, datetime, money, number } from "@/components/ui/fields"
import { ResourceDashboard } from "@/components/ui/resource-dashboard"

import { Backoffice } from "./app-sdk-backoffice"

const statuses = defineValues({
  open: "Open",
  paid: { label: "Paid", tone: "success" },
  refunded: { label: "Refunded", tone: "destructive" },
})

const order = z.object({
  id: z.number(),
  status: z.enum(statuses.values),
  total: z.number(),
  placedAt: z.iso.datetime(),
})

const now = Date.UTC(2026, 11, 12, 12)
const day = 86_400_000

const orders = defineResource("docs-dashboard-orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, {
    rows: Array.from({ length: 60 }, (_, index) => ({
      id: index + 1,
      status:
        index % 7 === 0 ? statuses.values.refunded : index % 3 === 0 ? statuses.values.open : statuses.values.paid,
      total: 40 + ((index * 37) % 160),
      placedAt: new Date(now - (index % 28) * day - index * 3_600_000).toISOString(),
    })),
  }),
  title: (row) => `Order ${String(row.id)}`,
  fields: {
    id: number(),
    status: choice(statuses, { label: "Status", required: true, filter: true }),
    total: money({ label: "Total", required: true, currency: "EUR", units: MoneyUnits.major }),
    placedAt: datetime({ label: "Placed", required: true }),
  },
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
      filter: { status: statuses.values.paid },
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
      filter: { status: statuses.values.open },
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
