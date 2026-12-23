import type { CheckContext } from "../core/contracts.ts"
import { RefusalSubject, refuseUnknown } from "../core/refusal.ts"
import { type Decision, isAllowed } from "../core/decision.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { AnyMetric, MetricLoadOptions, MetricValue } from "./metric.ts"

/** How a tile draws its metric: a number, bars per `groupBy` value, or a line per `timeBucket` step. */
export const TileKind = { stat: "stat", bars: "bars", line: "line" } as const
export type TileKind = (typeof TileKind)[keyof typeof TileKind]

/** One tile of the layout, by its metric's id. */
export type DashboardTile = {
  metric: string
  /** Default `line` for a metric with a `timeBucket`, `bars` for one with a `groupBy`, else `stat`. */
  kind?: TileKind
  /** Columns it spans in the grid. Default 1, 2 for a chart. */
  span?: 1 | 2
}

export type DashboardOptions = {
  id: string
  label?: Text
  metrics: readonly AnyMetric[]
  /** In order; every metric as its default tile by default. */
  layout?: readonly DashboardTile[]
}

export type ResolvedTile = { readonly metric: AnyMetric; readonly kind: TileKind; readonly span: 1 | 2 }

export type Dashboard = {
  readonly id: string
  readonly options: DashboardOptions
  readonly label: string | undefined
  readonly locale: Locale | undefined
  readonly metrics: readonly AnyMetric[]
  /** A copy worded in `locale`, its metrics too. */
  in(locale: Locale | undefined): Dashboard
  metric(id: string): AnyMetric | undefined
  /** The layout's tiles whose resource the session may list; the others leave the dashboard. */
  tiles(context?: CheckContext): readonly ResolvedTile[]
  /** An unknown metric, or one the session can't read, with why. */
  checkMetric(id: string, context?: CheckContext): Decision
  /** Every tile's value, by metric id, loaded together; a metric that fails rejects the whole load. */
  load(options?: MetricLoadOptions): Promise<Readonly<Record<string, MetricValue>>>
}

function defaultKind(metric: AnyMetric): TileKind {
  if (metric.options.timeBucket !== undefined) return TileKind.line
  if (metric.options.groupBy !== undefined) return TileKind.bars
  return TileKind.stat
}

/** Metrics laid out as tiles: stats, bars and lines, each linking to the list it counts. */
export function defineDashboard(options: DashboardOptions): Dashboard {
  const ids = new Set<string>()
  for (const metric of options.metrics) {
    if (ids.has(metric.id)) throw new TypeError(`The dashboard "${options.id}" has two metrics named "${metric.id}".`)
    ids.add(metric.id)
  }
  const layout: readonly DashboardTile[] = options.layout ?? options.metrics.map((metric) => ({ metric: metric.id }))
  const unknown = layout.find((tile) => !ids.has(tile.metric))
  if (unknown)
    throw new TypeError(`The dashboard "${options.id}" lays out "${unknown.metric}", which isn't one of its metrics.`)

  const localized = new WeakMap<Locale, Dashboard>()

  function make(locale: Locale | undefined): Dashboard {
    const metrics = options.metrics.map((metric) => metric.in(locale))
    const metric = (id: string) => metrics.find((entry) => entry.id === id)
    const resolved = layout.flatMap((tile): ResolvedTile[] => {
      const found = metric(tile.metric)
      if (!found) return []
      const kind = tile.kind ?? defaultKind(found)
      return [{ metric: found, kind, span: tile.span ?? (kind === TileKind.stat ? 1 : 2) }]
    })
    const tiles = (context: CheckContext = {}) => resolved.filter((tile) => isAllowed(tile.metric.check(context)))
    return {
      id: options.id,
      options,
      label: resolveText(options.label, locale),
      locale,
      metrics,
      in: (next) => {
        if (!next) return definition
        const known = localized.get(next)
        if (known) return known
        const fresh = make(next)
        localized.set(next, fresh)
        return fresh
      },
      metric,
      tiles,
      checkMetric(id, context = {}) {
        const found = metric(id)
        if (!found)
          return refuseUnknown(
            RefusalSubject.metric,
            id,
            locale,
            metrics.map((entry) => entry.id),
          )
        return found.check(context)
      },
      async load(run = {}) {
        const shown = tiles({ session: run.session })
        const values = await Promise.all(shown.map((tile) => tile.metric.load(run)))
        return Object.fromEntries(values.map((value) => [value.id, value]))
      },
    }
  }

  const definition = make(undefined)
  return definition
}
