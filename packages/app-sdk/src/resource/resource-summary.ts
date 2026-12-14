import type { CallContext, Page, Query } from "../core/contracts.ts"
import { isString } from "../core/guards.ts"
import { localeOr } from "../i18n/app-locale.ts"
import { formatMessage } from "../i18n/format.ts"
import type { Text } from "../i18n/locale.ts"
import { warnInDevelopment } from "../navigation/shortcuts.ts"
import { shownValues } from "./amounts.ts"
import { plainColumn, type ColumnWords } from "./plain-columns.ts"
import type { EmbeddedColumn } from "./relations.ts"
import { plainValues } from "./resource-texts.ts"
import type { Path, ResolvedColumn } from "./resource-types.ts"
import { isValidationFailure, issuePath, validate, type Introspect, type StandardSchema } from "./schema.ts"

/** One of a summary's fields, shown as a table column shows a value: `{ key: "paid", as: ColumnKind.currency }`. */
export type SummaryStat<S> = EmbeddedColumn<S> & { key: Path<S> }

/**
 * What a list's answer says beside its rows, over every row that matches: slots in use, a total, a count per status.
 * It is read, cached and refreshed with its page.
 */
export type ResourceSummaryOptions<S> = {
  /** Checks and types it; an answer that doesn't match keeps its rows and has no summary. */
  schema: StandardSchema<unknown, S>
  /** The sentence above the list, with the summary's plain fields: "{inUse} of {slots} slots in use". Default `resources.<key>.summary`. */
  line?: Text
  /** The figures above the list, in their order. Their labels default to `resources.<key>.fields.summary.<field>`. */
  stats?: readonly (Path<S> | SummaryStat<S>)[]
  /** The figure under a column, in the column's own format: `{ total: "amount" }` puts `amount` under `total`. */
  totals?: Readonly<Record<string, Path<S>>>
}

/** The summary a resource's list reads, carried by type only: `useResourceList` and `useResourceFeed` read it. */
export type ResourceSummarized<S> = { readonly "~summary"?: S }

/** The page came through `listPage`, which checked its `summary` with the schema `S` comes from. */
export function isSummarized<S>(
  _resource: ResourceSummarized<S>,
  page: { summary?: unknown } | undefined,
): page is { summary: S } {
  return page?.summary !== undefined
}

export type SummaryRecord = Readonly<Record<string, unknown>>

export type ResolvedSummary = {
  /** Its amounts in minor units as people see them, for the sentence and for agents: 1234 is 12.34. */
  shown(summary: SummaryRecord): SummaryRecord
  line(summary: SummaryRecord): string | undefined
  stats: readonly ResolvedColumn<SummaryRecord>[]
  /** The summary's field by the column it goes under. */
  totals: Readonly<Record<string, string>>
}

export function resolveSummary(
  declared: ResourceSummaryOptions<SummaryRecord> | undefined,
  words: ColumnWords,
  introspect: Introspect,
  columns: () => readonly ResolvedColumn<never>[],
): ResolvedSummary | undefined {
  if (declared === undefined) return undefined
  const { texts } = words
  const properties = introspect(declared.schema) ?? []
  const stats = (declared.stats ?? []).map((stat) => {
    const column = isString(stat) ? { key: stat } : stat
    return plainColumn<SummaryRecord>(words, properties, column, `summary.${column.key}`)
  })
  const totals = declared.totals ?? {}
  const shown = (summary: SummaryRecord) => {
    const own = new Set(stats.map((stat) => stat.key))
    const under = columns().flatMap(({ key, currency, minorUnits }) => {
      const field = totals[key]
      return field === undefined || own.has(field) ? [] : [{ key: field, currency, minorUnits }]
    })
    return shownValues([...stats, ...under], summary)
  }
  return {
    shown,
    line(summary) {
      const values = plainValues(shown(summary))
      if (isString(declared.line)) {
        const { code, timeZone } = localeOr(texts.locale)
        return formatMessage(declared.line, values, code, timeZone)
      }
      return texts.filled(declared.line, values) ?? texts.own("summary", values)
    },
    stats,
    totals,
  }
}

type ListService<T, F> = { list(query: Query<F>, context: CallContext): Promise<Page<T>> }

type ListedResource<T, F> = {
  readonly key: string
  readonly options: { readonly summary?: ResourceSummaryOptions<SummaryRecord> }
  readonly service: ListService<T, F>
}

/**
 * A page as the resource's service answers it, its `summary` checked by the resource's schema. What a resource doesn't
 * declare is left out.
 */
export async function listPage<T, F>(
  resource: ListedResource<T, F>,
  query: Query<F>,
  context: CallContext,
  service: ListService<T, F> = resource.service,
): Promise<Page<T>> {
  const { summary, ...page } = await service.list(query, context)
  const declared = resource.options.summary
  if (declared === undefined || summary === undefined) return page
  const checked = await validate(declared.schema, summary)
  if (!isValidationFailure(checked)) return { ...page, summary: checked.value }
  const problems = checked.issues.map((issue) => `${issuePath(issue)}: ${issue.message}`).join("; ")
  warnInDevelopment(`The summary of "${resource.key}" doesn't match its schema, so its list has none. ${problems}`)
  return page
}
