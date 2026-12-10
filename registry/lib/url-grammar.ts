import { assertFieldName } from "@/lib/filter-ast"
import type { SortDirection, SortSpec } from "@/lib/page-source"

/**
 * `dotted`: `sort=name.asc,price.desc`. `signed`: `sort=-price,name`. `comma`: `sort=name,asc&sort=price,desc`.
 * `pair`: `sortField=name&sortOrder=asc`, the field and its direction in two params, for the first column only unless
 * `repeat` writes a pair per column.
 */
const UrlSortSyntax = { dotted: "dotted", signed: "signed", comma: "comma", pair: "pair" } as const
type UrlSortSyntax = (typeof UrlSortSyntax)[keyof typeof UrlSortSyntax]

/** `app`: dotted sort, pages from 1. `rest`: comma sort, pages from 1. `spring`: comma sort, pages from 0. */
const UrlGrammarPreset = { app: "app", rest: "rest", spring: "spring" } as const
type UrlGrammarPreset = (typeof UrlGrammarPreset)[keyof typeof UrlGrammarPreset]

/**
 * `number`: the page's number and size, `page=2&size=25`. `offset`: the rows to skip and the most to return,
 * `offset=25&limit=25`; an offset inside a page reads as that page.
 */
const UrlPageStyle = { number: "number", offset: "offset" } as const
type UrlPageStyle = (typeof UrlPageStyle)[keyof typeof UrlPageStyle]

/** How a direction is written with `UrlSortSyntax.pair`: `{ asc: "ASC", desc: "DESC" }`. */
type UrlSortWords = Readonly<Record<SortDirection, string>>

type UrlParamGrammar<V = unknown> = {
  /** The param's name in the URL. Default the filter's key. */
  name?: string
  /** `undefined` leaves the param out; a list writes it once per entry. */
  encode?(value: V): string | readonly string[] | undefined
  /** Every value the param has. What it returns is the filter's value as is, so it must check what it reads. */
  decode?(values: readonly string[]): V | undefined
}

/**
 * How a table's URL reads, in the same shape as App SDK's query grammar, so one object can serve both: per-param
 * names and values, the sort syntax and aliases, and the page's style, params and first number.
 */
type UrlGrammar<V = Record<string, unknown>> = {
  preset?: UrlGrammarPreset
  /** Before every name, after the codec's own `prefix`. */
  prefix?: string
  params?: { readonly [Key in keyof V]?: UrlParamGrammar<V[Key]> }
  /** The param of the schema's search field (its first text field). Default the field's key. */
  search?: string
  sort?: {
    syntax?: UrlSortSyntax
    /** Default `sort`, and `sortField` with `UrlSortSyntax.pair`. */
    name?: string
    /** `UrlSortSyntax.pair`'s direction param. Default `sortOrder`. */
    order?: string
    /** `UrlSortSyntax.pair`'s direction words, read in any case. Default `asc` and `desc`. */
    directions?: UrlSortWords
    /** The name in the URL for each field the table sorts by: `{ sla: "slaDueAt" }`. */
    aliases?: Readonly<Record<string, string>>
    /**
     * One param per field instead of one joined by commas; `comma` always repeats. With `pair`, a field and direction
     * pair per column instead of the first column only.
     */
    repeat?: boolean
  }
  page?: {
    /** Default `UrlPageStyle.number`. */
    style?: UrlPageStyle
    /** The first page's number in the URL, with `UrlPageStyle.number`. The table's own pages always start at 1. */
    base?: 0 | 1
    /** Default `page`, and `offset` with `UrlPageStyle.offset`. */
    name?: string
    /** The page size's param. Default `size`, and `limit` with `UrlPageStyle.offset`. */
    size?: string
  }
}

type UrlSortNames = { sort: string; order: string }

const presets = {
  [UrlGrammarPreset.app]: { syntax: UrlSortSyntax.dotted, base: 1 },
  [UrlGrammarPreset.rest]: { syntax: UrlSortSyntax.comma, base: 1 },
  [UrlGrammarPreset.spring]: { syntax: UrlSortSyntax.comma, base: 0 },
} as const satisfies Record<UrlGrammarPreset, { syntax: UrlSortSyntax; base: 0 | 1 }>

const directions = ["asc", "desc"] as const satisfies readonly SortDirection[]

function validField(field: string) {
  try {
    return assertFieldName(field)
  } catch {
    return undefined
  }
}

const readToken = {
  [UrlSortSyntax.dotted](token: string): SortSpec {
    const match = /^(.+)\.(asc|desc)$/.exec(token)
    return { field: match?.[1] ?? token, direction: match?.[2] === "desc" ? "desc" : "asc" }
  },
  [UrlSortSyntax.signed]: (token: string): SortSpec => ({
    field: token.replace(/^[-+]/, ""),
    direction: token.startsWith("-") ? "desc" : "asc",
  }),
  [UrlSortSyntax.comma](token: string): SortSpec {
    const match = /^(.+),(asc|desc)$/i.exec(token)
    return { field: match?.[1] ?? token, direction: match?.[2]?.toLowerCase() === "desc" ? "desc" : "asc" }
  },
  [UrlSortSyntax.pair]: (token: string): SortSpec => ({ field: token, direction: "asc" }),
} as const satisfies Record<UrlSortSyntax, (token: string) => SortSpec>

const writeToken = {
  [UrlSortSyntax.dotted]: (spec: SortSpec) => `${spec.field}.${spec.direction}`,
  [UrlSortSyntax.signed]: (spec: SortSpec) => (spec.direction === "desc" ? `-${spec.field}` : spec.field),
  [UrlSortSyntax.comma]: (spec: SortSpec) => `${spec.field},${spec.direction}`,
  [UrlSortSyntax.pair]: (spec: SortSpec) => spec.field,
} as const satisfies Record<UrlSortSyntax, (spec: SortSpec) => string>

const defaultPageSize = 25

/** The grammar's sort and page, with the preset filled in. */
function urlGrammarOf(grammar: Pick<UrlGrammar, "preset" | "sort" | "page"> = {}) {
  const preset = presets[grammar.preset ?? UrlGrammarPreset.app]
  const syntax = grammar.sort?.syntax ?? preset.syntax
  const base = grammar.page?.base ?? preset.base
  const byOffset = grammar.page?.style === UrlPageStyle.offset
  const paired = syntax === UrlSortSyntax.pair
  const toUrl = new Map<string, string>()
  const fromUrl = new Map<string, string>()
  for (const [name, field] of Object.entries(grammar.sort?.aliases ?? {})) {
    if (!toUrl.has(field)) toUrl.set(field, name)
    fromUrl.set(name, field)
  }
  const repeats = syntax === UrlSortSyntax.comma || paired || grammar.sort?.repeat === true
  const words: UrlSortWords = grammar.sort?.directions ?? { asc: "asc", desc: "desc" }
  const sent = (sort: readonly SortSpec[]) => (paired && grammar.sort?.repeat !== true ? sort.slice(0, 1) : sort)
  const urlField = (field: string) => toUrl.get(field) ?? field
  // Security: a URL is input from anyone, so a sort field that isn't a plain name is dropped.
  const tableField = (field: string) => validField(fromUrl.get(field) ?? field)
  const directionOfWord = (raw: string | undefined): SortDirection | undefined => {
    if (raw === undefined) return "asc"
    const lower = raw.trim().toLowerCase()
    return directions.find((direction) => words[direction].toLowerCase() === lower || direction === lower)
  }

  const encodeSort = (sort: readonly SortSpec[]): string[] => {
    const tokens = sent(sort).map((spec) => writeToken[syntax]({ ...spec, field: urlField(spec.field) }))
    return repeats || tokens.length === 0 ? tokens : [tokens.join(",")]
  }

  const decodeSort = (values: readonly string[]): SortSpec[] | undefined => {
    if (values.length === 0) return undefined
    const tokens = syntax === UrlSortSyntax.comma || paired ? values : values.flatMap((value) => value.split(","))
    return tokens.flatMap((token) => {
      const spec = readToken[syntax](token.trim())
      const field = tableField(spec.field)
      return field === undefined ? [] : [{ field, direction: spec.direction }]
    })
  }

  return {
    sortSyntax: syntax,
    /** The default param names: `sort` or `sortField`, `sortOrder`, `page` or `offset`, and `size` or `limit`. */
    names: {
      sort: paired ? "sortField" : "sort",
      order: "sortOrder",
      page: byOffset ? "offset" : "page",
      size: byOffset ? "limit" : "size",
    },
    /** Every sort param in order, the direction's too with `pair`. */
    sortEntries(sort: readonly SortSpec[], names: UrlSortNames): [string, string][] {
      if (!paired) return encodeSort(sort).map((value) => [names.sort, value])
      return sent(sort).flatMap((spec): [string, string][] => [
        [names.sort, urlField(spec.field)],
        [names.order, words[spec.direction]],
      ])
    },
    /** The sort the params hold, empty values left out; `undefined` when there is no sort param. */
    readSort(params: URLSearchParams, names: UrlSortNames): SortSpec[] | undefined {
      if (!params.has(names.sort)) return undefined
      const fields = params.getAll(names.sort)
      if (!paired) return decodeSort(fields.filter((value) => value !== "")) ?? []
      const orders = params.getAll(names.order)
      return fields.flatMap((raw, index) => {
        const field = raw.trim() === "" ? undefined : tableField(raw.trim())
        const direction = directionOfWord(orders[index])
        return field === undefined || direction === undefined ? [] : [{ field, direction }]
      })
    },
    /** The page param's value; `offset` counts rows with `size`. */
    encodePage: (page: number, size = defaultPageSize) => String(byOffset ? (page - 1) * size : page - 1 + base),
    /** `undefined` for a value that isn't a page; `offset` reads it with `size`, so one inside a page is that page. */
    decodePage(raw: string | null, size = defaultPageSize) {
      const value = Number(raw ?? "")
      if (raw === null || raw.trim() === "" || !Number.isInteger(value)) return undefined
      const page = byOffset ? (value < 0 ? 0 : Math.floor(value / size) + 1) : value - base + 1
      return page >= 1 ? page : undefined
    },
  }
}

export { UrlGrammarPreset, UrlPageStyle, UrlSortSyntax, urlGrammarOf }
export type { UrlGrammar, UrlParamGrammar, UrlSortWords }
