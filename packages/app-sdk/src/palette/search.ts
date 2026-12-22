import { isAbortFailure } from "../async/wait.ts"
import { isAllowed } from "../core/decision.ts"
import { ResourceAction } from "../core/constants.ts"
import type { CheckContext, Page, RunOptions } from "../core/contracts.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import type { Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { seenRecord } from "../resource/seen-record.ts"
import { valueAt } from "../services/memory-query.ts"

export type SearchSource = {
  resource: AnyResource
  /** The fields a hit is ranked by, best first. Default the resource's title field. */
  fields?: readonly string[] | undefined
  /** Multiplies its hits' scores. Default 1. */
  weight?: number | undefined
  /** Hits read from it. Default the search's `perResource`. */
  limit?: number | undefined
}

export type SearchHit = {
  /** `<resource key>:<id>`: unique across the results. */
  key: string
  resource: string
  id: string
  title: string
  description: string | undefined
  /** The record's own page. */
  path: string
  /** Higher ranks first: 1 for a field equal to the text, down to 0.2 for a match the server found elsewhere. */
  score: number
  /** The record as the session sees it: without its `data` and what `can` hides. `rank` gets it whole. */
  row: unknown
}

export type SearchGroup = { resource: string; label: string; hits: readonly SearchHit[] }

export type SearchResults = {
  text: string
  /** Best group first, each with its best hit first. */
  groups: readonly SearchGroup[]
  /** Every hit, best first. */
  hits: readonly SearchHit[]
  /** The resources whose search failed; the others still answer. */
  failed: readonly { resource: string; error: unknown }[]
}

export type SearchOptions = {
  /** Default `search`. */
  id?: string
  resources: readonly (AnyResource | SearchSource)[]
  /** Hits across every resource. Default 20. */
  limit?: number
  /** Default 5. */
  perResource?: number
  /** Shorter text searches nothing. Default 2. */
  minLength?: number
  /** How long typing pauses before a search, in ms. Default 200. */
  debounce?: number
  /** A hit's score from its default one. */
  rank?: (hit: SearchHit, text: string) => number
}

export type SearchQueryOptions = RunOptions & { locale?: Locale | undefined }

export type Search = {
  readonly id: string
  readonly options: SearchOptions
  readonly limit: number
  readonly minLength: number
  readonly debounce: number
  /** The sources the session may list. */
  sources(context?: CheckContext): readonly SearchSource[]
  /**
   * Each source's search (`q`) in parallel, as the session (its tenant included), cancelled with `signal`. Rows the
   * session can't read are left out; a source that fails is listed in `failed`.
   */
  query(text: string, options?: SearchQueryOptions): Promise<SearchResults>
}

/** Without accents or case, as the palette matches. */
export const foldText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()

const wordStart = /[\s\-_./@]/u

function fieldScore(value: unknown, wanted: string): number {
  const text = isString(value) ? foldText(value) : isNumber(value) ? String(value) : ""
  if (text === "") return 0
  if (text === wanted) return 1
  if (text.startsWith(wanted)) return 0.8
  const at = text.indexOf(wanted)
  if (at > 0 && wordStart.test(text[at - 1] ?? "")) return 0.6
  return at > 0 ? 0.4 : 0
}

const isSource = (entry: AnyResource | SearchSource): entry is SearchSource =>
  "resource" in entry && isRecord(entry.resource) && !("service" in entry)

const empty = (text: string): SearchResults => ({ text, groups: [], hits: [], failed: [] })

/** Global search over resources' own search endpoints, ranked and grouped by resource, for the palette. */
export function defineSearch(options: SearchOptions): Search {
  const id = options.id ?? "search"
  const limit = options.limit ?? 20
  const perResource = options.perResource ?? 5
  const minLength = options.minLength ?? 2
  const all: SearchSource[] = options.resources.map((entry) => (isSource(entry) ? entry : { resource: entry }))

  const sources = (context: CheckContext = {}) =>
    all.filter((source) => isAllowed(source.resource.check(ResourceAction.list, undefined, context)))

  async function fromSource(source: SearchSource, text: string, given: SearchQueryOptions, signal: AbortSignal) {
    const resource = source.resource.in(given.locale)
    const filter: unknown = resource.filterOf({})
    const page: Page<unknown> = await resource.service.list(
      {
        filter,
        search: text,
        sort: [],
        size: source.limit ?? perResource,
        position: { page: 1 },
      },
      { signal, session: given.session },
    )
    const wanted = foldText(text)
    const fields = source.fields ?? (resource.titleField === undefined ? [] : [resource.titleField])
    const hits = page.items
      .filter((row) => isAllowed(resource.check(ResourceAction.get, row, { session: given.session })))
      .map((row): SearchHit => {
        const title = resource.title(row)
        const best = Math.max(
          fieldScore(title, wanted),
          ...fields.map((field) => fieldScore(valueAt(row, field), wanted)),
        )
        const hit = {
          key: `${resource.key}:${resource.idKey(resource.idOf(row))}`,
          resource: resource.key,
          id: resource.idKey(resource.idOf(row)),
          title,
          description: resource.description(row),
          path: resource.paths.record(row),
          score: Math.max(best, 0.2) * (source.weight ?? 1),
          row,
        }
        const score = options.rank ? options.rank(hit, text) : hit.score
        return { ...hit, score, row: seenRecord(resource, row, given.session) }
      })
      .toSorted((a, b) => b.score - a.score)
    return { resource: resource.key, label: resource.label(2), hits }
  }

  async function query(text: string, given: SearchQueryOptions = {}): Promise<SearchResults> {
    const trimmed = text.trim()
    if (trimmed.length < minLength) return empty(text)
    const signal = given.signal ?? new AbortController().signal
    const asked = sources({ session: given.session })
    const settled = await Promise.allSettled(asked.map((source) => fromSource(source, trimmed, given, signal)))
    signal.throwIfAborted()
    const failed: { resource: string; error: unknown }[] = []
    const groups: SearchGroup[] = []
    for (const [index, result] of settled.entries()) {
      if (result.status === "fulfilled") groups.push(result.value)
      else if (isAbortFailure(result.reason)) throw result.reason
      else failed.push({ resource: asked[index]?.resource.key ?? "", error: result.reason })
    }
    const kept = new Set(
      groups
        .flatMap((group) => group.hits)
        .toSorted((a, b) => b.score - a.score)
        .slice(0, limit),
    )
    const trimmedGroups = groups
      .map((group) => ({ ...group, hits: group.hits.filter((hit) => kept.has(hit)) }))
      .filter((group) => group.hits.length > 0)
      .toSorted((a, b) => (b.hits[0]?.score ?? 0) - (a.hits[0]?.score ?? 0))
    return { text, groups: trimmedGroups, hits: [...kept], failed }
  }

  return { id, options, limit, minLength, debounce: options.debounce ?? 200, sources, query }
}
