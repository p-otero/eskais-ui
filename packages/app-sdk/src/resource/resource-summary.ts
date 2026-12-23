import type { CallContext, Page, Query } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { localeOr } from "../i18n/current-locale.ts"
import { formatMessage } from "../i18n/format.ts"
import type { Text } from "../i18n/locale.ts"
import { warnInDevelopment } from "../navigation/shortcuts.ts"
import { shownValues } from "./amounts.ts"
import { resolvedColumn } from "../field/field-column.ts"
import type { FieldTexts } from "../field/field-words.ts"
import type { AnyField, Fields } from "../field/field.ts"
import { plainValues, type ResourceTexts } from "./resource-texts.ts"
import { showsTo } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { Path, ResolvedColumn } from "./resource-types.ts"
import { checkRows } from "./row-check.ts"
import type { CheckedResource } from "./row-misfits.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "./schema.ts"

/**
 * What a list's answer says beside its rows, over every row that matches: slots in use, a total, a count per status.
 * It is read, cached and refreshed with its page.
 */
export type ResourceSummaryOptions<S, Stat extends Path<S> = Path<S>> = {
  /** Checks and types it; an answer that doesn't match keeps its rows and has no summary. */
  schema: StandardSchema<unknown, S>
  /** The sentence above the list, with the summary's plain fields: "{inUse} of {slots} slots in use". Default `resources.<key>.summary`. */
  line?: Text
  /**
   * The figures above the list, in their order, each as its field shows it: `{ owed: money({ label: "To collect" }) }`.
   * A catalog words them under `resources.<key>.fields.summary.<key>`.
   */
  stats?: { readonly [K in Stat]?: AnyField }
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

type SummaryContext = { readonly session?: Session | null | undefined }

type SummaryPlace = Omit<FieldTexts, "locale"> & {
  columns: () => readonly ResolvedColumn<never>[]
  session: SummaryContext["session"]
}

function withoutPaths(summary: SummaryRecord, hidden: ReadonlySet<string>, prefix = ""): SummaryRecord {
  return Object.fromEntries(
    Object.entries(summary).flatMap(([key, value]): [string, unknown][] => {
      const path = `${prefix}${key}`
      if (hidden.has(path)) return []
      return [[key, isRecord(value) ? withoutPaths(value, hidden, `${path}.`) : value]]
    }),
  )
}

function resolveSummary(
  declared: ResourceSummaryOptions<SummaryRecord> | undefined,
  texts: ResourceTexts,
  { columns, session, ...place }: SummaryPlace,
): ResolvedSummary | undefined {
  if (declared === undefined) return undefined
  const fields: Fields = Object.fromEntries(
    Object.entries(declared.stats ?? {}).flatMap(([key, field]) => (field === undefined ? [] : [[key, field]])),
  )
  const words: FieldTexts = { ...place, locale: texts.locale }
  const all = Object.entries(fields).map(([key, field]) =>
    resolvedColumn<SummaryRecord>(key, field, words, { path: `summary.${key}`, beside: fields }),
  )
  const stats = all.filter((stat) => showsTo(stat.can, session))
  const unseenColumns = new Set(columns().flatMap(({ key, can }) => (showsTo(can, session) ? [] : [key])))
  // Security: a figure hidden above the list or by the column it goes under is hidden in both places.
  const hidden = new Set([
    ...all.flatMap(({ key, can }) => (showsTo(can, session) ? [] : [key])),
    ...Object.entries(declared.totals ?? {}).flatMap(([column, field]) => (unseenColumns.has(column) ? [field] : [])),
  ])
  const totals = Object.fromEntries(Object.entries(declared.totals ?? {}).filter(([, field]) => !hidden.has(field)))
  const shown = (summary: SummaryRecord) => {
    const own = new Set(stats.map((stat) => stat.key))
    const under = columns().flatMap(({ key, currency, minorUnits }) => {
      const field = totals[key]
      return field === undefined || own.has(field) ? [] : [{ key: field, currency, minorUnits }]
    })
    return shownValues([...stats, ...under], withoutPaths(summary, hidden))
  }
  return {
    shown,
    line(summary) {
      const values = plainValues(shown(summary))
      const translated = isString(declared.line) ? texts.own("summary", values) : undefined
      if (translated !== undefined) return translated
      if (isString(declared.line)) {
        const { code, timeZone } = localeOr(texts.locale)
        return formatMessage(declared.line, values, code, timeZone)
      }
      return texts.filled(declared.line, values) ?? texts.own("summary", values)
    },
    stats: stats.filter((stat) => !hidden.has(stat.key)),
    totals,
  }
}

/** A resource's `summary`, as the person of the context's session sees it. */
export const summaryIn =
  (
    declared: ResourceSummaryOptions<SummaryRecord> | undefined,
    texts: ResourceTexts,
    place: Omit<SummaryPlace, "session">,
  ) =>
  (context?: SummaryContext) =>
    resolveSummary(declared, texts, { ...place, session: context?.session })

type ListService<T, F> = { list(query: Query<F>, context: CallContext): Promise<Page<T>> }

type ListedResource<T, F> = Omit<CheckedResource, "options"> & {
  readonly options: { readonly summary?: ResourceSummaryOptions<SummaryRecord> } & CheckedResource["options"]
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
  checkRows(resource, page.items)
  const declared = resource.options.summary
  if (declared === undefined || summary === undefined) return page
  const checked = await validate(declared.schema, summary)
  if (!isValidationFailure(checked)) return { ...page, summary: checked.value }
  const problems = checked.issues.map((issue) => `${issuePath(issue)}: ${issue.message}`).join("; ")
  warnInDevelopment(`The summary of "${resource.key}" doesn't match its schema, so its list has none. ${problems}`)
  return page
}
