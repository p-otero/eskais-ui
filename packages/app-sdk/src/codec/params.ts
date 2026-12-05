export type ParamCodec<V = unknown> = {
  /** The param's name in the query. Default the key. */
  name?: string
  /** `undefined` leaves the param out; a list writes it once per entry. */
  encode?(value: V): string | readonly string[] | undefined
  /** Every value the param has, in order; `undefined` reads as if it were absent. */
  decode?(values: readonly string[]): V | undefined
  /** The value when the param is absent. */
  default?: V
  /** Leave the param out when it holds its default. Default true. */
  omitDefault?: boolean
}

export type ParamCodecs<Values> = { readonly [Key in keyof Values]?: ParamCodec<Values[Key]> }

export type FlagParamOptions = {
  /** What `true` writes. Default `1`. */
  on?: string
  /** What `false` writes; by default `false` leaves the param out. */
  off?: string
}

/** `true` as `1` and back (`true` reads too), `false` left out unless `off` names it. */
export function flagParam(options: FlagParamOptions = {}): ParamCodec<boolean> {
  const on = options.on ?? "1"
  const { off } = options
  return {
    encode: (value) => (value ? on : off),
    decode(values) {
      const value = values[0]
      if (value === on || value === "true") return true
      if (value === off || value === "false" || value === "0") return false
      return undefined
    },
  }
}

export type ListParamOptions = {
  /** One param joined by this (`status=a,b`) instead of one param per value. */
  join?: string
}

/** A list of strings, as repeated params or joined in one; reading accepts both. */
export function listParam(options: ListParamOptions = {}): ParamCodec<readonly string[]> {
  const { join } = options
  return {
    encode: (values) => (join === undefined ? values : values.length === 0 ? undefined : values.join(join)),
    decode(values) {
      const items = join === undefined ? values : values.flatMap((value) => value.split(join))
      const kept = items.map((item) => item.trim()).filter((item) => item !== "")
      return kept.length === 0 ? undefined : kept
    },
  }
}

/** Maps app values to the query's tokens and back: `{ unassigned: "none" }` writes `none`. Others pass through. */
export function tokenParam(tokens: Readonly<Record<string, string>>): ParamCodec<string> {
  const toToken = new Map(Object.entries(tokens))
  const fromToken = new Map(Object.entries(tokens).map(([value, token]) => [token, value]))
  return {
    encode: (value) => toToken.get(value) ?? value,
    decode(values) {
      const token = values[0]
      if (token === undefined || token === "") return undefined
      return fromToken.get(token) ?? token
    },
  }
}
