import { assumeType } from "../core/assume.ts"
import { ColumnKind, Operation, ResourceAction } from "../core/constants.ts"
import { callWith, type CallContext, type CheckContext, type RunOptions } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { type Decision, isAllowed, unavailableError } from "../core/decision.ts"
import { localeOr } from "../i18n/current-locale.ts"
import { format } from "../i18n/fmt.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { fromMinorUnits, resolveMoney } from "../money/amount.ts"
import { appMoney } from "../money/app-money.ts"
import { listAll } from "../resource/list-all.ts"
import { declaredMoney } from "../resource/declared-options.ts"
import type { Path, Resource } from "../resource/resource-types.ts"
import type { NamedQuery } from "../query/query.ts"
import { defineView, type View, type ViewUrlOptions } from "../view/view.ts"
import {
  aggregateRows,
  Aggregate,
  type AggregateGroup,
  type AggregatePoint,
  type AggregateQuery,
  type AggregateResult,
  type TimeBucket,
} from "./aggregate.ts"

/** How a metric's value reads: `currency` in the metric's `currency` or the app's, `percent` from a ratio. */
export const MetricFormat = { number: "number", currency: "currency", percent: "percent" } as const
export type MetricFormat = (typeof MetricFormat)[keyof typeof MetricFormat]

/** What a metric's value is compared with. */
export const Compare = { previousPeriod: "previousPeriod" } as const
export type Compare = (typeof Compare)[keyof typeof Compare]

/** Where a value stands against its `limit`: under 80% of it, from 80%, and at or past it. */
export const LimitLevel = { under: "under", near: "near", reached: "reached" } as const
export type LimitLevel = (typeof LimitLevel)[keyof typeof LimitLevel]

/** A ceiling read when the metric loads: the plan's seats, the storage bought. `undefined` or `null` is no limit. */
export type MetricLimit =
  | number
  | ((context: CallContext) => number | null | undefined | Promise<number | null | undefined>)

/** The last `days` up to now, over the rows' date `field`. */
export type MetricPeriod = { field: string; days: number }

export type MetricOptions<T, F, Id = unknown> = {
  id: string
  /** Default `resources.<key>.metrics.<id>` in the locale, else the id. */
  label?: Text
  description?: Text
  aggregate: Aggregate
  /** The numeric field; `Aggregate.count` without one counts rows. */
  field?: Path<T> | (string & {})
  /** Only rows that match it count; the tile's link opens the list with it. */
  filter?: Partial<F>
  /** A value per value of this field beside the total: a bar per status. */
  groupBy?: Path<T> | (string & {})
  /** A value per step of `period`: a line over the last 30 days. Needs `period`. */
  timeBucket?: TimeBucket
  /** Only rows in the last `days` count. */
  period?: MetricPeriod
  /** `Compare.previousPeriod`: the same aggregate over the `days` before. Needs `period`. */
  compare?: Compare
  /**
   * Default `MetricFormat.number`, or `currency` over an amount in minor units; a function gets the stored value and
   * the locale.
   */
  format?: MetricFormat | ((value: number, locale: Locale) => string)
  /** For `MetricFormat.currency`: the ISO 4217 code; the field's, then the app's by default. */
  currency?: string
  /**
   * The value is whole minor units (cents): it reads as 12.34 €, and `value`, `target` and the rows keep 1234. The
   * field's by default.
   */
  minorUnits?: boolean
  /** A goal, in the unit the rows are stored in: the value's `progress` is its share of it. */
  target?: number
  /**
   * A ceiling the value counts toward, in the rows' unit: a number, or read as the metric loads,
   * `({ signal }) => plan.load({ signal }).then((data) => data.seats)`. The value gets its `limit`, `usage` and `level`.
   */
  limit?: MetricLimit
  /** Lower is better (costs, failures): a rise is the bad direction. */
  invert?: boolean
  /** Where the tile links: a `defineView` of the resource by default. */
  view?: View<T, F, Id>
}

export type MetricLoadOptions = RunOptions & {
  /** The end of the period: now by default. Pass the same one to a server render and the browser. */
  now?: Date | number | undefined
}

export type MetricValue = {
  readonly id: string
  readonly value: number | null
  readonly formatted: string
  /** With `compare`: the aggregate over the period before. */
  readonly previous?: number | null | undefined
  /** With `compare`: `(value - previous) / |previous|`, `null` when there's nothing to compare with. */
  readonly change?: number | null | undefined
  readonly target?: number | undefined
  /** With `target`: `value / target`. */
  readonly progress?: number | null | undefined
  /** With `limit`: the ceiling, as it was read. */
  readonly limit?: number | undefined
  /** With `limit`: `value / limit`, `null` without a value. */
  readonly usage?: number | null | undefined
  /** With `limit`: `near` from 80% of it, `reached` at 100%; a tile shows them as warning and destructive. */
  readonly level?: LimitLevel | undefined
  readonly groups?: readonly AggregateGroup[] | undefined
  readonly series?: readonly AggregatePoint[] | undefined
  /** With `period`: the window it covers, ISO instants. */
  readonly range?: { readonly from: string; readonly to: string } | undefined
  /** The rows it counted. */
  readonly count: number
  /** Computed in the browser from the first rows of a larger set. */
  readonly truncated: boolean
}

export type MetricUrlOptions = ViewUrlOptions & { now?: Date | number | undefined }

/** A metric is a query of its value: `queryOptionsOf(metric, { me })` reads it on the app's TanStack Query. */
export type Metric<T, F = Record<string, unknown>, Id = unknown> = NamedQuery<MetricValue> & {
  readonly id: string
  readonly options: MetricOptions<T, F, Id>
  readonly resource: Resource<T, Id, F>
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  readonly label: string
  readonly description: string | undefined
  /** A copy worded in `locale`, cached. */
  in(locale: Locale | undefined): Metric<T, F, Id>
  /** What it asks the service for: the period's window ends at `now`. */
  query(options?: { now?: Date | number | undefined }): AggregateQuery<F>
  /** Whether the session may read the resource's list. */
  check(context?: CheckContext): Decision
  /**
   * Through the service's `aggregate`, else by reading the rows (up to `metricRowsLimit`) and computing it here. A
   * session that can't read the list rejects with the tagged refusal.
   */
  load(options?: MetricLoadOptions): Promise<MetricValue>
  /** `null` reads as an empty value: "–". */
  format(value: number | null): string
  /** A value of `load` as people see it, for a chart or an agent: 1234 cents as 12.34, any other as it is. */
  shown(value: number): number
  /** The list filtered as the metric counts: its filter and, where the resource filters on it, the period. */
  url(options?: MetricUrlOptions): string
}

// oxlint-disable-next-line typescript/no-explicit-any -- a dashboard holds metrics over resources of any row type; nothing reads their rows through this type
export type AnyMetric = Metric<any, any, any>

// Perf: the most rows a metric reads to compute itself in the browser, without the service's `aggregate`.
const metricRowsLimit = 10_000

const day = 86_400_000
const empty = "–"

function timeOf(now: Date | number | undefined) {
  if (now instanceof Date) return now.getTime()
  return now ?? Date.now()
}

function changeOf(value: number | null, previous: number | null): number | null {
  if (value === null || previous === null || previous === 0) return null
  return (value - previous) / Math.abs(previous)
}

const iso = (time: number) => new Date(time).toISOString()

const near = 0.8

function levelOf(value: number | null, limit: number) {
  if (value === null) return LimitLevel.under
  if (value >= limit) return LimitLevel.reached
  return limit > 0 && value / limit >= near ? LimitLevel.near : LimitLevel.under
}

function limitOf(value: number | null, limit: number | null | undefined) {
  if (limit === null || limit === undefined) return {}
  const usage = value === null || limit === 0 ? null : value / limit
  return { limit, usage, level: levelOf(value, limit) }
}

/**
 * A number from a resource's rows: `count`, `sum`, `avg`, `min` or `max` of a field, filtered, over a period, grouped
 * or per time step, compared with the period before. The service computes it where it has `aggregate`
 * (`restService({ aggregate: true })` asks the backend); otherwise it's computed from the rows.
 */
export function defineMetric<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: MetricOptions<NoInfer<T>, NoInfer<F>, NoInfer<Id>>,
): Metric<T, F, Id> {
  if ((options.timeBucket !== undefined || options.compare !== undefined) && options.period === undefined)
    throw new TypeError(`The metric "${options.id}" needs a period for its timeBucket or compare.`)
  const { field } = options
  const counts = options.aggregate === Aggregate.count || field === undefined
  const declared = counts ? undefined : declaredMoney(resource.options, field)
  const money = resolveMoney([options, declared])
  const isMinor = !counts && money.minorUnits === true
  if (isFunction(money.currency) && (isMinor || options.format === MetricFormat.currency))
    throw new TypeError(
      `The metric "${options.id}" adds up "${String(field)}", whose currency depends on the record: give the metric a currency, and a filter for its rows.`,
    )
  const currency = isString(money.currency) ? money.currency : undefined
  const chosen = options.format ?? (isMinor && declared?.as !== ColumnKind.number ? MetricFormat.currency : undefined)
  let ownView: View<T, F, Id> | undefined
  const viewOf = (): View<T, F, Id> => {
    if (options.view) return options.view
    ownView ??= defineView(resource)
    return ownView
  }

  function query(given: { now?: Date | number | undefined } = {}): AggregateQuery<F> {
    const now = timeOf(given.now)
    const period = options.period
    return {
      aggregate: options.aggregate,
      filter: resource.filterOf({ ...options.filter }),
      ...(options.field === undefined ? {} : { field: options.field }),
      ...(options.groupBy === undefined ? {} : { groupBy: options.groupBy }),
      ...(options.timeBucket === undefined || period === undefined
        ? {}
        : { bucket: { field: period.field, unit: options.timeBucket } }),
      ...(period === undefined
        ? {}
        : { range: { field: period.field, from: iso(now - period.days * day), to: iso(now) } }),
    }
  }

  const check = (context: CheckContext = {}) => resource.check(ResourceAction.list, undefined, context)

  async function compute(asked: AggregateQuery<F>, context: CallContext): Promise<AggregateResult> {
    const service = resource.service
    if (service.aggregate) return service.aggregate(asked, context)
    const read = await listAll(resource, context, {
      filter: asked.filter,
      ...(asked.search === undefined ? {} : { search: asked.search }),
      limit: metricRowsLimit,
    })
    const result = aggregateRows(read.rows, asked)
    return read.truncated ? { ...result, truncated: true } : result
  }

  const metricKey = [...resource.queryKey, "metric", options.id]
  const localized = new WeakMap<Locale, Metric<T, F, Id>>()

  const shown = (value: number) => (isMinor ? fromMinorUnits(value, currency ?? appMoney()?.currency) : value)

  function make(locale: Locale | undefined): Metric<T, F, Id> {
    const formatValue = (value: number | null) => {
      if (value === null) return empty
      const words = localeOr(locale)
      if (isFunction(chosen)) return chosen(value, words)
      const formatter = format(words)
      if (chosen === MetricFormat.currency)
        return formatter.currency(value, currency ?? appMoney()?.currency, { minorUnits: isMinor })
      if (chosen === MetricFormat.percent) return formatter.percent(value, 1)
      return formatter.number(shown(value), { maximumFractionDigits: 2 })
    }
    const label =
      resolveText(options.label, locale) ??
      lookup(locale, `resources.${resource.key}.metrics.${options.id}`) ??
      options.id
    return {
      id: options.id,
      key: metricKey,
      refresh: undefined,
      options,
      resource,
      locale,
      label,
      description: resolveText(options.description, locale),
      in: (next) => {
        if (!next) return definition
        const known = localized.get(next)
        if (known) return known
        const fresh = make(next)
        localized.set(next, fresh)
        return fresh
      },
      query,
      check,
      format: formatValue,
      shown,
      async load(run: MetricLoadOptions = {}) {
        const allowed = check({ session: run.session })
        if (!isAllowed(allowed)) throw unavailableError(options.id, allowed.reason)
        const asked = query({ now: run.now })
        const range = asked.range
        const previousQuery =
          options.compare === undefined || range === undefined || options.period === undefined
            ? undefined
            : {
                ...asked,
                bucket: undefined,
                groupBy: undefined,
                range: {
                  ...range,
                  from: iso(new Date(range.from).getTime() - options.period.days * day),
                  to: range.from,
                },
              }
        const limit = options.limit
        const [current, before, ceiling] = await Promise.all([
          callWith(run, Operation.query, (context) => compute(asked, context)),
          previousQuery === undefined
            ? undefined
            : callWith(run, Operation.query, (context) => compute(previousQuery, context)),
          isFunction(limit) ? callWith(run, Operation.query, (context) => Promise.resolve(limit(context))) : limit,
        ])
        const target = options.target
        return {
          id: options.id,
          value: current.value,
          formatted: formatValue(current.value),
          ...(before === undefined ? {} : { previous: before.value, change: changeOf(current.value, before.value) }),
          ...(target === undefined
            ? {}
            : { target, progress: current.value === null || target === 0 ? null : current.value / target }),
          ...limitOf(current.value, ceiling),
          ...(current.groups === undefined ? {} : { groups: current.groups }),
          ...(current.series === undefined ? {} : { series: current.series }),
          ...(range === undefined ? {} : { range: { from: range.from, to: range.to } }),
          count: current.count,
          truncated: current.truncated === true || before?.truncated === true,
        }
      },
      url(given = {}) {
        const view = viewOf()
        const { now, ...urlOptions } = given
        const own = isRecord(options.filter) ? options.filter : {}
        const period = options.period
        const time = timeOf(now)
        const dated =
          period === undefined
            ? {}
            : {
                [period.field]: {
                  from: iso(time - period.days * day).slice(0, 10),
                  to: iso(time).slice(0, 10),
                },
              }
        const entries = Object.entries({ ...own, ...dated }).filter(([key]) => isAllowed(view.checkFilter(key)))
        // Workaround: the keys passed the view's `checkFilter`, so they're filters of `F`.
        return view.url({ filter: assumeType<Partial<F>>(Object.fromEntries(entries)) }, urlOptions)
      },
    }
  }

  const definition = make(undefined)
  return definition
}
