import { Granularity, stdField } from "@eskais/app-sdk"
import {
  useDataLayer,
  useFormat,
  useLabels,
  useNow,
  useResourceFeed,
  useResourceList,
  useSettings,
  useUrlState,
  useView,
} from "@eskais/app-sdk/react"
import { ClockIcon, CoinsIcon, PackageIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { Stat, StatGroup, StatLabel, StatMedia, StatValue } from "@/components/ui/stat"
import { StatusPill } from "@/components/ui/status-pill"

import { orders } from "./orders"
import { OrderStatus, type Order } from "./schemas"
import { preferences } from "./settings"
import { dashboardFilter, DashboardStatus, Period } from "./url-state"
import { useText } from "./use-text"

const day = 24 * 60 * 60_000
const periodLength = { [Period.day]: day, [Period.week]: 7 * day, [Period.month]: 30 * day }
const statuses = Object.values(DashboardStatus)
const periods = Object.values(Period)

type StatusFilter = { status?: readonly Order["status"][] }

function statusFilter(status: (typeof DashboardStatus)[keyof typeof DashboardStatus]): StatusFilter {
  return status === DashboardStatus.all ? {} : { status: [status] }
}

function Stats({ filter, since }: { filter: StatusFilter; since: number }) {
  const text = useText()
  const format = useFormat({ currency: "EUR" })
  const { view } = useView(orders, undefined, { size: 200, url: false })
  const list = useResourceList(orders, { view, filter })
  const inPeriod = list.rows.filter((row) => Date.parse(row.placedAt) >= since)
  const revenue = inPeriod
    .filter((row) => row.status !== OrderStatus.cancelled)
    .reduce((total, row) => total + row.total, 0)
  const pending = inPeriod.filter((row) => row.status === OrderStatus.pending).length
  return (
    <StatGroup aria-label={text("demo.dashboard.summary")}>
      <Stat>
        <StatLabel>{text("resources.orders.other")}</StatLabel>
        <StatValue value={inPeriod.length} locale={format.locale} />
        <StatMedia tone="info">
          <PackageIcon />
        </StatMedia>
      </Stat>
      <Stat>
        <StatLabel>{text("demo.dashboard.revenue")}</StatLabel>
        <StatValue value={revenue} format={(value) => format.currency(value)} />
        <StatMedia tone="success">
          <CoinsIcon />
        </StatMedia>
      </Stat>
      <Stat>
        <StatLabel>{text("demo.dashboard.pending")}</StatLabel>
        <StatValue value={pending} locale={format.locale} />
        <StatMedia tone="warning">
          <ClockIcon />
        </StatMedia>
      </Stat>
    </StatGroup>
  )
}

function LatestOrders({ filter, now }: { filter: StatusFilter; now: number }) {
  const text = useText()
  const labels = useLabels()
  const { router } = useDataLayer()
  const format = useFormat({ currency: "EUR" })
  const { values } = useSettings(preferences)
  const feed = useResourceFeed(orders, { filter, size: values.pageSize })
  return (
    <section aria-labelledby="demo-latest-orders" className="flex flex-col gap-items">
      <h2 id="demo-latest-orders" className="text-title-sm">
        {text("demo.dashboard.latest")}
      </h2>
      {feed.isLoading ? <p className="text-body-sm text-muted-foreground">{labels.loading}</p> : null}
      <ul className="flex flex-col gap-items">
        {feed.rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-inline text-body">
            <Button
              variant="link"
              className="h-auto p-0 font-mono"
              onClick={() => router?.navigate(orders.paths.detail(row.id))}
            >
              {row.number}
            </Button>
            <span className="flex items-baseline gap-inline text-body-sm text-muted-foreground">
              {row.status === OrderStatus.pending ? (
                <StatusPill tone="warning">{text(`resources.orders.values.status.${row.status}`)}</StatusPill>
              ) : null}
              {format.relative(row.placedAt, { now })}
            </span>
            <span className="tabular-nums">{format.currency(row.total)}</span>
          </li>
        ))}
      </ul>
      {feed.hasMore ? (
        <Button variant="outline" size="sm" className="self-start" loading={feed.isLoadingMore} onClick={feed.loadMore}>
          {labels.loadMore}
        </Button>
      ) : null}
    </section>
  )
}

/**
 * The shop at a glance: a status and a period kept in the URL, totals in euros in the reader's language, and the
 * latest orders as a feed, as many at a time as the person's preferences say.
 */
export function Dashboard() {
  const text = useText()
  const [state, setState] = useUrlState(dashboardFilter)
  const now = useNow(Granularity.minute) ?? 0
  const filter = statusFilter(state.status)
  return (
    <PageLayout
      header={<PageHeader title={text("demo.nav.dashboard")} description={text("demo.dashboard.description")} />}
    >
      <div className="flex flex-col gap-section">
        <div className="flex flex-wrap items-center gap-items">
          <Select
            aria-label={text(stdField.status)}
            size="sm"
            value={state.status}
            options={statuses.map((status) => ({
              value: status,
              label:
                status === DashboardStatus.all
                  ? text("demo.dashboard.all")
                  : text(`resources.orders.values.status.${status}`),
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
        </div>
        <Stats filter={filter} since={now - periodLength[state.period]} />
        <LatestOrders filter={filter} now={now} />
      </div>
    </PageLayout>
  )
}
