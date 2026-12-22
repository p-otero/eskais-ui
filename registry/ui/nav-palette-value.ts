import { PaletteEntryKind, paletteValue } from "@eskais/app-sdk/blocks"

const favoritePrefix = "nav:favorite:"
const recentPrefix = "nav:recent:"

/** The page a favourite's or a recent's value opens, as `paletteValue` names it; any other value as it is. */
function paletteValueOf(value: string) {
  for (const prefix of [favoritePrefix, recentPrefix])
    if (value.startsWith(prefix)) return paletteValue(PaletteEntryKind.page, value.slice(prefix.length))
  return value
}

export { favoritePrefix, paletteValueOf, recentPrefix }
