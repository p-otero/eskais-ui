import { Granularity } from "@eskais/app-sdk/live"
import { dataLabelsOf, type ListFilter } from "@eskais/app-sdk"
import {
  useDataLayer,
  useFormat,
  useLabels,
  useLocalized,
  useResource,
  useResourceList,
  useUrlState,
  useView,
  useText,
} from "@eskais/app-sdk/react"
import { useNow, useResourceFeed } from "@eskais/app-sdk/live/react"
import { useSettings } from "@eskais/app-sdk/settings/react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { Link } from "@/components/ui/link"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ValueBadge } from "@/components/ui/resource-status"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { Stat, StatDelta, StatGroup, StatGroupNarrow, StatLabel, StatValue } from "@/components/ui/stat"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"

import { customers } from "./customers"
import { orders } from "./orders"
import { orderStatus, type Order } from "./schemas"
import { preferences } from "./settings"
import { dashboardFilter, DashboardStatus, Period } from "./url-state"

const hour = 60 * 60_000
const day = 24 * hour

const barsByPeriod = {
  [Period.day]: { count: 8, length: 3 * hour },
  [Period.week]: { count: 7, length: day },
  [Period.month]: { count: 10, length: 3 * day },
}

type OrdersFilter = ListFilter<typeof orders>

const statuses = Object.values(DashboardStatus)
const periods = Object.values(Period)

function statusFilter(status: (typeof DashboardStatus)[keyof typeof DashboardStatus]): OrdersFilter {
  return status === DashboardStatus.all ? {} : { status: [status] }
}

function between(rows: readonly Order[], from: number, to: number) {
  return rows.filter((row) => Date.parse(row.placedAt) > from && Date.parse(row.placedAt) <= to)
}

function revenueOf(rows: readonly Order[]) {
  return rows.reduce((total, row) => (row.status === orderStatus.values.cancelled ? total : total + row.total), 0)
}

function pendingOf(rows: readonly Order[]) {
  return rows.filter((row) => row.status === orderStatus.values.pending).length
}

function usePeriodOrders(filter: OrdersFilter) {
  const { view } = useView(orders, undefined, { size: 200, url: false })
  return useResourceList(orders, { view, filter }).rows
}

type PeriodProps = { rows: readonly Order[]; period: Period; now: number }

function Delta({ value, before, invert }: { value: number; before: number; invert?: boolean }) {
  const text = useText()
  const { locale } = useFormat()
  if (before === 0) return null
  return (
    <StatDelta
      value={(value - before) / before}
      invert={invert}
      comparison={text("demo.dashboard.comparison")}
      format={{ style: "percent", maximumFractionDigits: 0 }}
      locale={locale}
    />
  )
}

function Stats({ rows, period, now }: PeriodProps) {
  const text = useText()
  const { label } = useLocalized(orders)
  const format = useFormat({ currency: "EUR" })
  const length = barsByPeriod[period].count * barsByPeriod[period].length
  const current = between(rows, now - length, now)
  const previous = between(rows, now - 2 * length, now - length)
  return (
    <StatGroup narrow={StatGroupNarrow.rows} aria-label={text("demo.dashboard.summary")}>
      <Stat>
        <StatLabel>{label(2)}</StatLabel>
        <StatValue value={current.length} locale={format.locale} />
        <Delta value={current.length} before={previous.length} />
      </Stat>
      <Stat>
        <StatLabel>{text("demo.dashboard.revenue")}</StatLabel>
        <StatValue value={revenueOf(current)} format={(value) => format.currency(value)} />
        <Delta value={revenueOf(current)} before={revenueOf(previous)} />
      </Stat>
      <Stat>
        <StatLabel>{text("demo.dashboard.pending")}</StatLabel>
        <StatValue value={pendingOf(current)} locale={format.locale} />
        <Delta value={pendingOf(current)} before={pendingOf(previous)} invert />
      </Stat>
    </StatGroup>
  )
}

function RevenueChart({ rows, period, now }: PeriodProps) {
  const text = useText()
  const format = useFormat({ currency: "EUR" })
  const { count, length } = barsByPeriod[period]
  const tick = new Intl.DateTimeFormat(
    format.locale,
    period === Period.day
      ? { hour: "numeric" }
      : period === Period.week
        ? { weekday: "short" }
        : { day: "numeric", month: "short" },
  )
  const short = new Intl.NumberFormat(format.locale, {
    style: "currency",
    currency: "EUR",
    notation: "compact",
    maximumFractionDigits: 1,
  })
  const data = Array.from({ length: count }, (_, index) => {
    const to = now - (count - 1 - index) * length
    return { at: tick.format(to), revenue: revenueOf(between(rows, to - length, to)) }
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle id="demo-revenue">{text("demo.dashboard.revenue")}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer
          aria-labelledby="demo-revenue"
          config={{ revenue: { label: text("demo.dashboard.revenue"), color: "var(--chart-1)" } }}
          className="aspect-auto h-80"
        >
          <BarChart data={data} margin={{ left: 0, right: 0, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="at" tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis
              width={48}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => short.format(value)}
            />
            <ChartTooltip content={<ChartTooltipContent locale={format.locale} />} />
            <Bar dataKey="revenue" fill="var(--color-revenue)" isAnimationActive={false} />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}

function CustomerName({ id }: { id: number }) {
  return useResource(customers, id).row?.name ?? null
}

function OrderRow({ order }: { order: Order }) {
  const { router } = useDataLayer()
  const format = useFormat({ currency: "EUR" })
  const path = orders.paths.detail(order.id)
  return (
    <TableRow>
      <TableCell className="ps-0">
        <Link
          variant="nav"
          className="font-medium text-foreground"
          href={router?.href(path) ?? path}
          onNavigate={() => router?.navigate(path)}
        >
          {order.number}
        </Link>
      </TableCell>
      <TableCell className="max-w-40 truncate text-muted-foreground narrow:hidden">
        <CustomerName id={order.customerId} />
      </TableCell>
      <TableCell>
        <ValueBadge values={orderStatus} value={order.status} />
      </TableCell>
      <TableCell className="pe-0 text-end tabular-nums">{format.currency(order.total)}</TableCell>
    </TableRow>
  )
}

function LatestOrders({ filter }: { filter: OrdersFilter }) {
  const text = useText()
  const labels = useLabels(dataLabelsOf)
  const { router } = useDataLayer()
  const { values } = useSettings(preferences)
  const feed = useResourceFeed(orders, { filter, size: values.pageSize })
  const list = orders.paths.list()
  return (
    <Card>
      <CardHeader>
        <CardTitle id="demo-latest-orders">{text("demo.dashboard.latest")}</CardTitle>
        <CardAction>
          <Link variant="standalone" href={router?.href(list) ?? list} onNavigate={() => router?.navigate(list)}>
            {text("demo.dashboard.viewAll")}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {feed.isLoading ? <p className="text-body-sm text-muted-foreground">{labels.loading}</p> : null}
        <Table aria-labelledby="demo-latest-orders">
          <TableBody>
            {feed.rows.map((row) => (
              <OrderRow key={row.id} order={row} />
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

/**
 * The shop at a glance: a status and a period kept in the URL, totals in euros against the period before, and the
 * latest orders, as many as the person's preferences say.
 */
export function Dashboard() {
  const text = useText()
  const [state, setState] = useUrlState(dashboardFilter)
  const words = useLocalized(orderStatus)
  const { fieldLabel } = useLocalized(orders)
  const now = useNow(Granularity.minute) ?? 0
  const filter = statusFilter(state.status)
  const rows = usePeriodOrders(filter)
  return (
    <PageLayout variant="workspace">
      <div className="flex min-w-0 flex-col gap-section">
        <PageHeader
          title={text("demo.nav.dashboard")}
          actions={
            <>
              <Select
                aria-label={fieldLabel("status")}
                value={state.status}
                triggerProps={{ className: "w-40 narrow:hidden" }}
                options={statuses.map((status) => ({
                  value: status,
                  label: status === DashboardStatus.all ? text("demo.dashboard.all") : words.label(status),
                }))}
                onValueChange={(next) => {
                  if (next !== null) setState({ status: next })
                }}
              />
              <SegmentedControl
                aria-label={text("demo.dashboard.period")}
                value={state.period}
                onValueChange={(next) => {
                  if (next) setState({ period: next })
                }}
              >
                <SegmentedControlIndicator />
                {periods.map((period) => (
                  <SegmentedControlItem key={period} value={period}>
                    {text(`demo.dashboard.periods.${period}`)}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </>
          }
        />
        <Stats rows={rows} period={state.period} now={now} />
        <div className="@container min-w-0">
          <div className="grid min-w-0 grid-cols-1 gap-section @3xl:grid-cols-2">
            <RevenueChart rows={rows} period={state.period} now={now} />
            <LatestOrders filter={filter} />
          </div>
        </div>
      </div>
    </PageLayout>
  )
}
