import { isMessageRef, resolveText, type Locale } from "../i18n/locale.ts"

function worded(value: unknown, locale: Locale | undefined): unknown {
  if (isMessageRef(value)) return resolveText(value, locale)
  return Array.isArray(value) && value.some(isMessageRef) ? value.map((entry) => worded(entry, locale)) : value
}

/** A column's `cell` whose messages read in `locale`. */
export function wordedCell<Args extends readonly unknown[]>(
  cell: (...args: Args) => unknown,
  locale: Locale | undefined,
): (...args: Args) => unknown {
  return (...args) => worded(cell(...args), locale)
}
