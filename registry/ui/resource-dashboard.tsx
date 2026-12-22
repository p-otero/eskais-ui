"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { RefusalSubject, refuseUnknown } from "@eskais/app-sdk/blocks"
import { dashboardLabelsOf, dataLabelsOf } from "@eskais/app-sdk"
import { LimitLevel, TileKind } from "@eskais/app-sdk/features"
import { DecisionKind, RefusalKind, type DashboardLabels } from "@eskais/app-sdk"
import { type AnyMetric, type Dashboard, type MetricValue } from "@eskais/app-sdk/features"
import { useAgentSession, useLabels } from "@eskais/app-sdk/react"
import { useDashboard } from "@eskais/app-sdk/features/react"
import { useDataLayer, type DashboardTileState } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import type { ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"

import { ChartDataTable, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import {
  DashboardCard,
  DashboardChart,
  DashboardGrid,
  DashboardStat,
  DashboardStats,
} from "@/components/ui/dashboard-grid"
import { Link } from "@/components/ui/link"
import { resourceDashboard, type ResourceDashboardHandle } from "@/components/ui/resource-dashboard-primitive"
import { StatDelta } from "@/components/ui/stat"
import { StatusPill, type StatusTone } from "@/components/ui/status-pill"
import { cn } from "@/lib/utils"

const { Root: AgentRoot } = createParts(resourceDashboard, { root: "span" })

type ResourceDashboardProps = {
  dashboard: Dashboard
  /** The end of every period; the time it mounted by default. Pass the server's to a server render. */
  now?: Date | number
  /** The dashboard's name, for the stats row and agents: its `label` by default. */
  label?: string
  /** Columns of chart cards on a wide container. Default 2. */
  columns?: 2 | 3 | 4
  /** Over the catalog's `dashboard` texts. */
  labels?: Partial<DashboardLabels>
  className?: string
}

const shortDay = (bucket: string, locale: string) =>
  new Date(`${bucket}T00:00:00Z`).toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" })

function seriesConfig(metric: AnyMetric): ChartConfig {
  return {
    key: { label: metric.label },
    value: { label: metric.label, color: "var(--chart-1)" },
    target: { label: metric.label, color: "var(--series-target)" },
  }
}

const wholeNumbers = (value: MetricValue) =>
  [...(value.groups ?? []), ...(value.series ?? [])].every((point) => Number.isInteger(point.value ?? 0))

function TileChart({ tile, value, locale }: { tile: DashboardTileState; value: MetricValue; locale: string }) {
  const { metric } = tile
  const config = seriesConfig(metric)
  const format = (number: number) => metric.format(number)
  const target = value.target
  const decimals = !wholeNumbers(value)
  const tooltip = <ChartTooltipContent format={format} />
  if (tile.kind === TileKind.bars) {
    const words = metric.resource.columns().find((column: { key: string }) => column.key === metric.options.groupBy)
    const data = (value.groups ?? []).map((group) => ({
      key: words?.options?.find((option: { value: string }) => option.value === group.group)?.label ?? group.group,
      value: group.value ?? 0,
    }))
    return (
      <>
        <DashboardChart config={config}>
          <BarChart accessibilityLayer data={data}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="key" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width="auto" allowDecimals={decimals} tickFormatter={format} />
            <ChartTooltip content={tooltip} />
            <Bar dataKey="value" fill="var(--color-value)" radius={4} maxBarSize={72} />
            {target === undefined ? null : (
              <ReferenceLine y={target} stroke="var(--color-target)" strokeDasharray="4 4" />
            )}
          </BarChart>
        </DashboardChart>
        <ChartDataTable
          aria-label={metric.label}
          className="sr-only"
          data={data}
          labelKey="key"
          keys={["value"]}
          format={format}
        />
      </>
    )
  }
  const data = (value.series ?? []).map((point) => ({ key: shortDay(point.bucket, locale), value: point.value ?? 0 }))
  return (
    <>
      <DashboardChart config={config}>
        <LineChart accessibilityLayer data={data}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="key" tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width="auto" allowDecimals={decimals} tickFormatter={format} />
          <ChartTooltip content={tooltip} />
          <Line dataKey="value" type="linear" stroke="var(--color-value)" strokeWidth={2} dot={false} />
        </LineChart>
      </DashboardChart>
      <ChartDataTable
        aria-label={metric.label}
        className="sr-only"
        data={data}
        labelKey="key"
        keys={["value"]}
        format={format}
      />
    </>
  )
}

const limitTones = {
  [LimitLevel.under]: "success",
  [LimitLevel.near]: "warning",
  [LimitLevel.reached]: "destructive",
} as const satisfies Record<LimitLevel, StatusTone>

/**
 * A `defineDashboard` as stat tiles and chart cards, each titled by a link to the list it counts, filtered as it
 * counts. Changes against the period before read with their direction in words; a target shows under the value and
 * as a dashed line. Agents get "Sales metrics" with `value` and `open`.
 */
function ResourceDashboard({
  dashboard: given,
  now,
  label,
  columns = 2,
  labels: labelsProp,
  className,
}: ResourceDashboardProps) {
  const state = useDashboard(given, now === undefined ? {} : { now })
  const { dashboard, tiles } = state
  const { router, localeCode, errors, locale } = useDataLayer()
  const data = useLabels(dataLabelsOf)
  const dashboardLabels = useLabels(dashboardLabelsOf)
  const agentSession = useAgentSession()
  const labels = { ...dashboardLabels, ...labelsProp }
  const percent = new Intl.NumberFormat(localeCode, { style: "percent", maximumFractionDigits: 0 })
  const name = label ?? dashboard.label ?? dashboard.id
  const stats = tiles.filter((tile) => tile.kind === TileKind.stat)
  const charts = tiles.filter((tile) => tile.kind !== TileKind.stat)
  const pathOf = (metric: AnyMetric) => metric.url({ now: state.now })

  const title = (metric: AnyMetric): ReactNode =>
    router ? (
      <Link
        href={metric.url({ now: state.now, router })}
        onFollow={() => {
          router.navigate(pathOf(metric))
        }}
        variant="nav"
        className="text-foreground"
      >
        {metric.label}
      </Link>
    ) : (
      metric.label
    )

  const tileOf = (action: string, raw: unknown) => {
    const text = typeof raw === "string" ? raw.trim().toLocaleLowerCase() : ""
    const found = tiles.find(
      (tile) => tile.metric.id.toLocaleLowerCase() === text || tile.metric.label.toLocaleLowerCase() === text,
    )
    if (found) return found
    const known = tiles.map((tile) => tile.metric.label)
    throw new ActionRefusedError(
      action,
      {
        kind: DecisionKind.denied,
        code: RefusalKind.unavailable,
        reason: refuseUnknown(RefusalSubject.metric, text, locale, known).reason,
      },
      data.refusal,
    )
  }

  const handle: ResourceDashboardHandle = {
    refusal: data.refusal,
    check: (raw) => {
      const tile = tileOf("value", raw)
      const allowed = dashboard.checkMetric(tile.metric.id, { session: agentSession })
      if (allowed.kind !== DecisionKind.allowed) return allowed.reason
      if (tile.error) return errors.text(errors.classify(tile.error), locale, data.errors)
      return tile.value === undefined ? data.refusals.stillLoading : undefined
    },
    checkOpen: (raw) => {
      const allowed = dashboard.checkMetric(tileOf("open", raw).metric.id, { session: agentSession })
      return allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
    },
    value(raw) {
      const { metric, value } = tileOf("value", raw)
      if (value === undefined) return undefined
      const shown = (number: number | null) => (number === null ? null : metric.shown(number))
      const shownPoint = <Point extends { value: number | null }>(point: Point) => ({
        ...point,
        value: shown(point.value),
      })
      return {
        metric: metric.id,
        label: metric.label,
        value: shown(value.value),
        formatted: value.formatted,
        ...(value.previous === undefined ? {} : { previous: shown(value.previous), change: value.change }),
        ...(value.target === undefined ? {} : { target: shown(value.target), progress: value.progress }),
        ...(value.limit === undefined ? {} : { limit: shown(value.limit), usage: value.usage, level: value.level }),
        ...(value.groups === undefined ? {} : { groups: value.groups.map(shownPoint) }),
        ...(value.series === undefined ? {} : { series: value.series.map(shownPoint) }),
        list: new URL(metric.url({ now: state.now, router }), document.baseURI).href,
      }
    },
    open: (raw) => {
      const { metric } = tileOf("open", raw)
      if (router) router.navigate(pathOf(metric))
      else window.location.assign(metric.url({ now: state.now }))
    },
    items: () => tiles.map((tile) => ({ value: tile.metric.id, label: tile.metric.label })),
  }

  return (
    <div data-slot="resource-dashboard" className={cn("flex min-w-0 flex-col", className)}>
      <AgentRoot handle={handle} aria-label={labels.metrics(name)} className="sr-only" />
      <DashboardGrid
        columns={columns}
        labels={{ loading: data.loading, refreshing: data.controls.refreshing, retry: data.retry }}
        stats={
          stats.length === 0 ? undefined : (
            <DashboardStats aria-label={labels.figures(name)} loading={stats.some((tile) => tile.isLoading)}>
              {stats.map((tile) => {
                const { metric, value } = tile
                const change = value?.change
                return (
                  <DashboardStat
                    key={metric.id}
                    data-slot="resource-dashboard-stat"
                    label={title(metric)}
                    loading={tile.isLoading}
                    delta={
                      change === undefined || change === null ? undefined : (
                        <StatDelta
                          value={change}
                          invert={metric.options.invert === true}
                          format={{ style: "percent", maximumFractionDigits: 1 }}
                          locale={localeCode}
                          comparison={labels.comparison}
                        />
                      )
                    }
                    hint={
                      value?.limit !== undefined ? (
                        <StatusPill tone={limitTones[value.level ?? LimitLevel.under]}>
                          {labels.limit(metric.format(value.limit), percent.format(value.usage ?? 0))}
                        </StatusPill>
                      ) : value?.target === undefined ? undefined : (
                        labels.target(metric.format(value.target))
                      )
                    }
                  >
                    {tile.error
                      ? errors.text(errors.classify(tile.error), locale, data.errors)
                      : (value?.formatted ?? "–")}
                  </DashboardStat>
                )
              })}
            </DashboardStats>
          )
        }
      >
        {charts.map((tile) => (
          <DashboardCard
            key={tile.metric.id}
            data-slot="resource-dashboard-card"
            title={title(tile.metric)}
            description={
              tile.value === undefined ? undefined : (
                <span className="text-title text-foreground tabular-nums">{tile.value.formatted}</span>
              )
            }
            span={tile.span}
            status={tile.isLoading ? "pending" : tile.error ? "error" : "success"}
            data={tile.value}
            error={tile.error}
            onRetry={state.refetch}
          >
            {(value) => <TileChart tile={tile} value={value} locale={localeCode} />}
          </DashboardCard>
        ))}
      </DashboardGrid>
    </div>
  )
}

export { ResourceDashboard }
export type { ResourceDashboardProps }
