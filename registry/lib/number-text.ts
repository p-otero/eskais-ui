import { parseNumber } from "@ui-sdk/core/number"

export const SeparatorKind = {
  dot: ".",
  comma: ",",
  space: "space",
  apostrophe: "apostrophe",
} as const
export type SeparatorKind = (typeof SeparatorKind)[keyof typeof SeparatorKind]

/** How a typed number read: nothing typed, a number, a text two locales read differently, or not a number. */
export const NumberTextStatus = {
  empty: "empty",
  number: "number",
  ambiguous: "ambiguous",
  invalid: "invalid",
} as const
export type NumberTextStatus = (typeof NumberTextStatus)[keyof typeof NumberTextStatus]

type NumberTextReading =
  | { status: typeof NumberTextStatus.empty }
  | { status: typeof NumberTextStatus.number; value: number; text: string }
  | { status: typeof NumberTextStatus.ambiguous }
  | { status: typeof NumberTextStatus.invalid }

type Convention = { decimal: SeparatorKind; group?: SeparatorKind }

type LocaleSeparators = { decimal: string; group: string | undefined; groupSizes: readonly number[] }

function kindOf(char: string): SeparatorKind | undefined {
  if (char === SeparatorKind.dot || char === SeparatorKind.comma) return char
  if (/^\s$/.test(char)) return "space"
  if (char === "'" || char === "’" || char === "ʼ") return "apostrophe"
  return undefined
}

const separatorsCache = new Map<string, LocaleSeparators>()

function localeSeparators(locale: string | undefined, format?: Intl.NumberFormatOptions): LocaleSeparators {
  const key = JSON.stringify([locale, format])
  const cached = separatorsCache.get(key)
  if (cached) return cached
  const parts = new Intl.NumberFormat(locale, {
    ...format,
    notation: "standard",
    useGrouping: true,
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).formatToParts(1234567.5)
  const integers = parts.filter((part) => part.type === "integer").map((part) => part.value.length)
  const separators = {
    decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
    group: parts.find((part) => part.type === "group")?.value,
    groupSizes: integers.length > 2 ? [integers.at(-1)!, integers.at(-2)!] : [3, 3],
  }
  separatorsCache.set(key, separators)
  return separators
}

const fullWidth = /[０-９，．]/g

function toAscii(text: string) {
  return text.replace(fullWidth, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
}

function asciiDigitsIn(
  runs: readonly string[],
  separators: readonly string[],
  convention: Convention,
  sizes: readonly number[],
) {
  let decimalAt = -1
  for (const [index, separator] of separators.entries()) {
    const kind = kindOf(separator)
    if (kind === convention.decimal && decimalAt === -1) decimalAt = index
    else if (kind === undefined || kind !== convention.group || decimalAt !== -1) return undefined
  }
  const integer = decimalAt === -1 ? runs : runs.slice(0, decimalAt + 1)
  const fraction = decimalAt === -1 ? "" : runs[decimalAt + 1]!
  if (integer.length > 1 && !groupedWell(integer, sizes)) return undefined
  return `${integer.join("") || "0"}${fraction ? `.${fraction}` : ""}`
}

function groupedWell(groups: readonly string[], [primary = 3, secondary = 3]: readonly number[]) {
  const [first = "", ...rest] = groups
  const middle = rest.slice(0, -1)
  if (first === "" || first.startsWith("0") || rest.at(-1)?.length !== primary) return false
  return [secondary, 3].some((size) => first.length <= size && middle.every((group) => group.length === size))
}

/**
 * Text valid in the locale reads as the locale reads it (`1.234` is 1234 in es-ES). Otherwise the other of `.` and `,`
 * is the decimal separator when exactly one number comes out of the readings that allow it (`6.2` is 6.2 in es-ES).
 * Readings that disagree make it ambiguous (`1.234` in fr-FR); none make it invalid (`12.34.5`).
 */
function readNumberText(text: string, locale?: string, format?: Intl.NumberFormatOptions): NumberTextReading {
  if (text.trim() === "") return { status: "empty" }
  const ascii = toAscii(text)
  const core = /[.,]?\d(?:[\d.,'’ʼ\s]*\d)?[.,]?/.exec(ascii)
  const { decimal, group, groupSizes } = localeSeparators(locale, format)
  const own = kindOf(decimal)
  if (!core || (own !== SeparatorKind.dot && own !== SeparatorKind.comma))
    return asNumber(parseNumber(ascii, locale, format), ascii)

  const runs = core[0].split(/\D/)
  const separators = core[0].match(/\D/g) ?? []
  const read = (convention: Convention) => asciiDigitsIn(runs, separators, convention, groupSizes)
  const groupKind = group === undefined ? undefined : kindOf(group)
  const local = read({ decimal: own, group: groupKind })

  const withDigits = (digits: string) => {
    const typed = `${ascii.slice(0, core.index)}${digits.replace(".", decimal)}${ascii.slice(core.index + core[0].length)}`
    return asNumber(parseNumber(typed, locale, format), typed)
  }
  if (local !== undefined) return withDigits(local)

  const other = own === SeparatorKind.dot ? "," : "."
  const conventions: Convention[] = [{ decimal: other }, { decimal: other, group: own }]
  if (groupKind !== other) conventions.push({ decimal: other, group: groupKind }, { decimal: own, group: other })
  const readings = [...new Set(conventions.map(read).filter((digits) => digits !== undefined))]
  if (readings.length === 1) return withDigits(readings[0]!)
  if (readings.length === 0) return { status: "invalid" }
  return { status: "ambiguous" }
}

/**
 * Whether text that isn't one number should stay as typed, flagged invalid, rather than go back to the value: it could be
 * two numbers, or a looser parser (UI SDK's `parseNumber`) would take a number from its misplaced separators.
 */
function keepsAsTyped(reading: NumberTextReading, text: string, locale?: string, format?: Intl.NumberFormatOptions) {
  if (reading.status === NumberTextStatus.ambiguous) return true
  return reading.status === NumberTextStatus.invalid && parseNumber(toAscii(text), locale, format) !== null
}

function asNumber(value: number | null, text: string): NumberTextReading {
  return value === null ? { status: "invalid" } : { status: "number", value, text }
}

export { keepsAsTyped, readNumberText }
export type { NumberTextReading }
