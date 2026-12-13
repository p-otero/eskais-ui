const AcceptRange = { any: "*" } as const

/** The best of `supported` for an `Accept-Language` header, by quality then order; `undefined` when none fits. */
export function negotiateLocale(acceptLanguage: string | null | undefined, supported: readonly string[]) {
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part, order) => {
      const [tag = "", ...params] = part.trim().split(";")
      const quality = params.map((param) => param.trim()).find((param) => param.startsWith("q="))
      return { tag: tag.trim().toLowerCase(), weight: quality === undefined ? 1 : Number(quality.slice(2)), order }
    })
    .filter(
      (entry) => entry.tag !== "" && entry.tag !== AcceptRange.any && entry.weight > 0 && !Number.isNaN(entry.weight),
    )
    .toSorted((a, b) => b.weight - a.weight || a.order - b.order)
  for (const { tag } of wanted) {
    const exact = supported.find((code) => code.toLowerCase() === tag)
    if (exact !== undefined) return exact
    const language = tag.split("-")[0]
    const near = supported.find((code) => code.toLowerCase().split("-")[0] === language)
    if (near !== undefined) return near
  }
  return undefined
}

export type PickLocaleOptions = {
  supported: readonly string[]
  /** When nothing else fits. */
  fallback: string
  /** The signed-in person's saved language; `undefined` before sign-in. */
  profile?: string | null | undefined
  /** A choice made in this browser before sign-in, as a cookie keeps it. */
  chosen?: string | null | undefined
  acceptLanguage?: string | null | undefined
}

/** The profile's language after sign-in; before, a choice this browser made, then `Accept-Language`, then `fallback`. */
export function pickLocale({ supported, fallback, profile, chosen, acceptLanguage }: PickLocaleOptions): string {
  for (const given of [profile, chosen]) {
    const found = given === undefined || given === null ? undefined : negotiateLocale(given, supported)
    if (found !== undefined) return found
  }
  return negotiateLocale(acceptLanguage, supported) ?? fallback
}
