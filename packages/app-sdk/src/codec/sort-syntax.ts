import type { SortSpec } from "../core/contracts.ts"
import { SortDirection } from "../core/constants.ts"
import { isOneOf, valuesOf } from "../core/guards.ts"

/**
 * `dotted`: `sort=name.asc,price.desc`, App SDK's own. `signed`: `sort=-price,name`, a minus for descending.
 * `comma`: `sort=name,asc&sort=price,desc`, Spring's `Pageable`, one param per field.
 */
export const SortSyntax = { dotted: "dotted", signed: "signed", comma: "comma" } as const
export type SortSyntax = (typeof SortSyntax)[keyof typeof SortSyntax]

export type SortGrammar = {
  /** Default `SortSyntax.dotted`. */
  syntax?: SortSyntax
  /** Default `sort`. */
  name?: string
  /** The name in the query for each field the app sorts by: `{ sla: "slaDueAt" }` reads `sla` as `slaDueAt`. */
  aliases?: Readonly<Record<string, string>>
  /** One param per field (`sort=-a&sort=b`) instead of one joined by commas; `SortSyntax.comma` always repeats. */
  repeat?: boolean
}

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
} as const satisfies Record<SortSyntax, (field: string, direction: SortDirection) => string>

const readToken = {
  [SortSyntax.dotted]: dotted,
  [SortSyntax.signed]: signed,
  [SortSyntax.comma]: comma,
} as const satisfies Record<SortSyntax, (token: string) => SortSpec | undefined>

export type SortCodec = {
  /** The param's values, one per entry. */
  encode(sort: readonly SortSpec[]): string[]
  /** `undefined` when there is no value; entries that don't parse are dropped. */
  decode(values: readonly string[]): SortSpec[] | undefined
}

export function sortCodec(grammar: Required<Pick<SortGrammar, "syntax">> & SortGrammar): SortCodec {
  const { syntax } = grammar
  const toQuery = new Map<string, string>()
  const fromQuery = new Map<string, string>()
  for (const [name, field] of Object.entries(grammar.aliases ?? {})) {
    if (!toQuery.has(field)) toQuery.set(field, name)
    fromQuery.set(name, field)
  }
  const repeats = syntax === SortSyntax.comma || grammar.repeat === true
  return {
    encode(sort) {
      const tokens = sort.map((spec) => writeToken[syntax](toQuery.get(spec.field) ?? spec.field, spec.direction))
      if (repeats || tokens.length === 0) return tokens
      return [tokens.join(",")]
    },
    decode(values) {
      if (values.length === 0) return undefined
      const tokens = syntax === SortSyntax.comma ? values : values.flatMap((value) => value.split(","))
      return tokens.flatMap((token) => {
        const spec = readToken[syntax](token.trim())
        return spec ? [{ field: fromQuery.get(spec.field) ?? spec.field, direction: spec.direction }] : []
      })
    },
  }
}
