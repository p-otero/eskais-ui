/** `hms` shows hours past sixty minutes (`1:02:30`); `ms` keeps counting minutes (`62:30`). */
export const DurationUnits = {
  hms: "hms",
  ms: "ms",
} as const
export type DurationUnits = (typeof DurationUnits)[keyof typeof DurationUnits]

/** What a number without separators means: digits filling the clock from the right, whole minutes or whole seconds. */
export const DurationBareNumber = {
  digits: "digits",
  minutes: "minutes",
  seconds: "seconds",
} as const
export type DurationBareNumber = (typeof DurationBareNumber)[keyof typeof DurationBareNumber]

type DurationTextOptions = { units?: DurationUnits; bareNumber?: DurationBareNumber }

/** `bare`: the text had no separators, so `seconds` is an interpretation of it. */
/** What a typed duration read as: nothing, not a duration, or a duration. */
export const ParsedDurationKind = {
  empty: "empty",
  invalid: "invalid",
  duration: "duration",
} as const
export type ParsedDurationKind = (typeof ParsedDurationKind)[keyof typeof ParsedDurationKind]

type ParsedDuration =
  | { kind: typeof ParsedDurationKind.empty }
  | { kind: typeof ParsedDurationKind.invalid }
  | { kind: typeof ParsedDurationKind.duration; seconds: number; bare: boolean }

const MAX_BARE_DIGITS = 9
const decimalZeros = [0x0660, 0x06f0]

function asciiDigits(text: string) {
  return text.normalize("NFKC").replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.codePointAt(0)!
    const zero = decimalZeros.find((candidate) => code >= candidate && code < candidate + 10)!
    return String(code - zero)
  })
}

const twoDigits = (value: number) => String(value).padStart(2, "0")

/** `m:ss`, or `h:mm:ss` past an hour with `hms`. */
function formatDuration(seconds: number, units: DurationUnits = "hms") {
  const whole = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(whole / 60)
  const rest = twoDigits(whole % 60)
  if (units === DurationUnits.ms || minutes < 60) return `${String(minutes)}:${rest}`
  return `${String(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}:${rest}`
}

function fromDigits(digits: string, units: DurationUnits) {
  const seconds = Number(digits.slice(-2))
  const above = digits.slice(0, -2)
  if (units === DurationUnits.ms) return Number(above) * 60 + seconds
  return Number(above.slice(0, -2)) * 3600 + Number(above.slice(-2)) * 60 + seconds
}

function fromBareNumber(digits: string, units: DurationUnits, meaning: DurationBareNumber) {
  if (meaning === DurationBareNumber.digits) return fromDigits(digits, units)
  return Number(digits) * (meaning === DurationBareNumber.minutes ? 60 : 1)
}

/**
 * Reads `1:02:30`, `62:30`, `90`, and the same with dots or spaces. With separators, every part after the first is
 * under sixty; without them, `bareNumber` says what the number means. Anything else is `invalid`.
 */
function parseDuration(
  text: string,
  { units = "hms", bareNumber = "digits" }: DurationTextOptions = {},
): ParsedDuration {
  const typed = asciiDigits(text).trim()
  if (typed === "") return { kind: ParsedDurationKind.empty }
  if (/^\d+$/.test(typed)) {
    if (typed.length > MAX_BARE_DIGITS) return { kind: ParsedDurationKind.invalid }
    return { kind: ParsedDurationKind.duration, seconds: fromBareNumber(typed, units, bareNumber), bare: true }
  }
  const parts = typed.split(/\s*[:.]\s*|\s+/)
  const [first = "", ...rest] = parts
  const fits = /^\d{1,6}$/.test(first) && rest.every((part) => /^\d{1,2}$/.test(part) && Number(part) < 60)
  if (!fits || parts.length > (units === DurationUnits.ms ? 2 : 3)) return { kind: ParsedDurationKind.invalid }
  return {
    kind: ParsedDurationKind.duration,
    seconds: parts.reduce((total, part) => total * 60 + Number(part), 0),
    bare: false,
  }
}

export { formatDuration, parseDuration }
export type { DurationTextOptions, ParsedDuration }
