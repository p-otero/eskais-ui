import { assertFieldName } from "@/lib/filter-ast"
import type { SortSpec } from "@/lib/page-source"

/** `dotted`: `sort=name.asc,price.desc`. `signed`: `sort=-price,name`. `comma`: `sort=name,asc&sort=price,desc`. */
type UrlSortSyntax = "dotted" | "signed" | "comma"

/** `app`: dotted sort, pages from 1. `rest`: comma sort, pages from 1. `spring`: comma sort, pages from 0. */
type UrlGrammarPreset = "app" | "rest" | "spring"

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
 * names and values, the sort syntax and aliases, and the page's params and first number.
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
    name?: string
    /** The name in the URL for each field the table sorts by: `{ sla: "slaDueAt" }`. */
    aliases?: Readonly<Record<string, string>>
    /** One param per field instead of one joined by commas; `comma` always repeats. */
    repeat?: boolean
  }
  page?: { base?: 0 | 1; name?: string; size?: string }
}

const presets = {
  app: { syntax: "dotted", base: 1 },
  rest: { syntax: "comma", base: 1 },
  spring: { syntax: "comma", base: 0 },
} as const satisfies Record<UrlGrammarPreset, { syntax: UrlSortSyntax; base: 0 | 1 }>

function validField(field: string) {
  try {
    return assertFieldName(field)
  } catch {
    return undefined
  }
}

const readToken = {
  dotted(token: string): SortSpec {
    const match = /^(.+)\.(asc|desc)$/.exec(token)
    return { field: match?.[1] ?? token, direction: match?.[2] === "desc" ? "desc" : "asc" }
  },
  signed: (token: string): SortSpec => ({
    field: token.replace(/^[-+]/, ""),
    direction: token.startsWith("-") ? "desc" : "asc",
  }),
  comma(token: string): SortSpec {
    const match = /^(.+),(asc|desc)$/i.exec(token)
    return { field: match?.[1] ?? token, direction: match?.[2]?.toLowerCase() === "desc" ? "desc" : "asc" }
  },
} satisfies Record<UrlSortSyntax, (token: string) => SortSpec>

const writeToken = {
  dotted: (spec: SortSpec) => `${spec.field}.${spec.direction}`,
  signed: (spec: SortSpec) => (spec.direction === "desc" ? `-${spec.field}` : spec.field),
  comma: (spec: SortSpec) => `${spec.field},${spec.direction}`,
} satisfies Record<UrlSortSyntax, (spec: SortSpec) => string>

/** The grammar's sort and page, with the preset filled in. */
function urlGrammarOf(grammar: Pick<UrlGrammar, "preset" | "sort" | "page"> = {}) {
  const preset = presets[grammar.preset ?? "app"]
  const syntax = grammar.sort?.syntax ?? preset.syntax
  const base = grammar.page?.base ?? preset.base
  const toUrl = new Map<string, string>()
  const fromUrl = new Map<string, string>()
  for (const [name, field] of Object.entries(grammar.sort?.aliases ?? {})) {
    if (!toUrl.has(field)) toUrl.set(field, name)
    fromUrl.set(name, field)
  }
  const repeats = syntax === "comma" || grammar.sort?.repeat === true
  return {
    encodeSort(sort: readonly SortSpec[]): string[] {
      const tokens = sort.map((spec) => writeToken[syntax]({ ...spec, field: toUrl.get(spec.field) ?? spec.field }))
      return repeats || tokens.length === 0 ? tokens : [tokens.join(",")]
    },
    // Security: a URL is input from anyone, so a sort field that isn't a plain name is dropped.
    decodeSort(values: readonly string[]): SortSpec[] | undefined {
      if (values.length === 0) return undefined
      const tokens = syntax === "comma" ? values : values.flatMap((value) => value.split(","))
      return tokens.flatMap((token) => {
        const spec = readToken[syntax](token.trim())
        const field = validField(fromUrl.get(spec.field) ?? spec.field)
        return field === undefined ? [] : [{ field, direction: spec.direction }]
      })
    },
    encodePage: (page: number) => String(page - 1 + base),
    decodePage(raw: string | null) {
      const value = Number(raw ?? "")
      if (raw === null || raw.trim() === "" || !Number.isInteger(value)) return undefined
      const page = value - base + 1
      return page >= 1 ? page : undefined
    },
  }
}

export { urlGrammarOf }
export type { UrlGrammar, UrlGrammarPreset, UrlParamGrammar, UrlSortSyntax }
