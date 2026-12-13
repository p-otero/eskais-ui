import type { SortSpec } from "../core/contracts.ts"
import { SortDirection } from "../core/constants.ts"
import { isOneOf, valuesOf } from "../core/guards.ts"

/**
 * `dotted`: `sort=name.asc,price.desc`, App SDK's own. `signed`: `sort=-price,name`, a minus for descending.
 * `comma`: `sort=name,asc&sort=price,desc`, Spring's `Pageable`, one param per field. `pair`:
 * `sortField=name&sortOrder=asc`, the field and its direction in two params, for the first column only unless
 * `repeat` sends a pair per column.
 */
export const SortSyntax = { dotted: "dotted", signed: "signed", comma: "comma", pair: "pair" } as const
export type SortSyntax = (typeof SortSyntax)[keyof typeof SortSyntax]

/** How a direction is written: `{ asc: "ASC", desc: "DESC" }`. */
export type SortWords = Readonly<Record<SortDirection, string>>

export type SortGrammar = {
  /** Default `SortSyntax.dotted`. */
  syntax?: SortSyntax
  /** Default `sort`, and `sortField` with `SortSyntax.pair`. */
  name?: string
  /** `SortSyntax.pair`'s direction param. Default `sortOrder`. */
  order?: string
  /** `SortSyntax.pair`'s direction words, read in any case. Default `asc` and `desc`. */
  directions?: SortWords
  /** The name in the query for each field the app sorts by: `{ sla: "slaDueAt" }` reads `sla` as `slaDueAt`. */
  aliases?: Readonly<Record<string, string>>
  /**
   * One param per field (`sort=-a&sort=b`) instead of one joined by commas; `SortSyntax.comma` always repeats. With
   * `SortSyntax.pair`, a field and direction pair per column (`sortField=a&sortOrder=asc&sortField=b&sortOrder=desc`)
   * instead of the first column only.
   */
  repeat?: boolean
}

/** The sort's param names, with the codec's prefix. */
export type SortNames = { sort: string; order: string }

const directions = valuesOf(SortDirection)

function directionOf(raw: string) {
  const lower = raw.toLowerCase()
  return isOneOf(directions, lower) ? lower : undefined
}

function dotted(token: string): SortSpec | undefined {
  const at = token.lastIndexOf(".")
  const direction = token.slice(at + 1)
  return at > 0 && isOneOf(directions, direction) ? { field: token.slice(0, at), direction } : undefined
}

function signed(token: string): SortSpec | undefined {
  const descending = token.startsWith("-")
  const field = token.replace(/^[-+]/u, "")
  if (field === "") return undefined
  return { field, direction: descending ? SortDirection.desc : SortDirection.asc }
}

function comma(value: string): SortSpec | undefined {
  const at = value.lastIndexOf(",")
  const direction = at < 0 ? SortDirection.asc : directionOf(value.slice(at + 1))
  const field = at < 0 ? value : value.slice(0, at)
  return field === "" || direction === undefined ? undefined : { field, direction }
}

const writeToken = {
  [SortSyntax.dotted]: (field: string, direction: SortDirection) => `${field}.${direction}`,
  [SortSyntax.signed]: (field: string, direction: SortDirection) =>
    direction === SortDirection.desc ? `-${field}` : field,
  [SortSyntax.comma]: (field: string, direction: SortDirection) => `${field},${direction}`,
  [SortSyntax.pair]: (field: string) => field,
} as const satisfies Record<SortSyntax, (field: string, direction: SortDirection) => string>

const ascending = (token: string): SortSpec | undefined =>
  token === "" ? undefined : { field: token, direction: SortDirection.asc }

const readToken = {
  [SortSyntax.dotted]: dotted,
  [SortSyntax.signed]: signed,
  [SortSyntax.comma]: comma,
  [SortSyntax.pair]: ascending,
} as const satisfies Record<SortSyntax, (token: string) => SortSpec | undefined>

export type SortCodec = {
  /** The sort param's values, one per entry; with `SortSyntax.pair`, the field param's. */
  encode(sort: readonly SortSpec[]): string[]
  /** `undefined` when there is no value; entries that don't parse are dropped. Every field ascends with `pair`. */
  decode(values: readonly string[]): SortSpec[] | undefined
  /** Every sort param in order, the direction's too: `[["sortField", "name"], ["sortOrder", "asc"]]`. */
  entries(sort: readonly SortSpec[]): [string, string][]
  /** The sort the query's params hold; `undefined` when it has none. */
  read(query: URLSearchParams): SortSpec[] | undefined
}

export function sortCodec(grammar: Required<Pick<SortGrammar, "syntax">> & SortGrammar, names: SortNames): SortCodec {
  const { syntax } = grammar
  const toQuery = new Map<string, string>()
  const fromQuery = new Map<string, string>()
  for (const [name, field] of Object.entries(grammar.aliases ?? {})) {
    if (!toQuery.has(field)) toQuery.set(field, name)
    fromQuery.set(name, field)
  }
  const paired = syntax === SortSyntax.pair
  const repeats = syntax === SortSyntax.comma || paired || grammar.repeat === true
  const words: SortWords = grammar.directions ?? { [SortDirection.asc]: "asc", [SortDirection.desc]: "desc" }
  const sent = (sort: readonly SortSpec[]) => (paired && grammar.repeat !== true ? sort.slice(0, 1) : sort)
  const queryField = (field: string) => toQuery.get(field) ?? field
  const appField = (field: string) => fromQuery.get(field) ?? field

  function encode(sort: readonly SortSpec[]) {
    const tokens = sent(sort).map((spec) => writeToken[syntax](queryField(spec.field), spec.direction))
    if (repeats || tokens.length === 0) return tokens
    return [tokens.join(",")]
  }

  function decode(values: readonly string[]): SortSpec[] | undefined {
    if (values.length === 0) return undefined
    const tokens = syntax === SortSyntax.comma || paired ? values : values.flatMap((value) => value.split(","))
    return tokens.flatMap((token) => {
      const spec = readToken[syntax](token.trim())
      return spec ? [{ field: appField(spec.field), direction: spec.direction }] : []
    })
  }

  function directionOfWord(raw: string | undefined): SortDirection | undefined {
    if (raw === undefined) return SortDirection.asc
    const lower = raw.trim().toLowerCase()
    return directions.find((direction) => words[direction].toLowerCase() === lower) ?? directionOf(lower)
  }

  return {
    encode,
    decode,
    entries(sort) {
      if (!paired) return encode(sort).map((value) => [names.sort, value])
      return sent(sort).flatMap((spec): [string, string][] => [
        [names.sort, queryField(spec.field)],
        [names.order, words[spec.direction]],
      ])
    },
    read(query) {
      const fields = query.getAll(names.sort)
      if (!paired) return decode(fields)
      if (fields.length === 0) return undefined
      const orders = query.getAll(names.order)
      return fields.flatMap((raw, index) => {
        const field = raw.trim()
        const direction = directionOfWord(orders[index])
        return field === "" || direction === undefined ? [] : [{ field: appField(field), direction }]
      })
    },
  }
}
