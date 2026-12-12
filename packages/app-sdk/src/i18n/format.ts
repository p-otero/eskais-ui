import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"

export type MessageValues = Readonly<Record<string, unknown>>

const PartKind = {
  argument: "argument",
  number: "number",
  date: "date",
  time: "time",
  plural: "plural",
  selectordinal: "selectordinal",
  select: "select",
  pound: "pound",
} as const
type PartKind = (typeof PartKind)[keyof typeof PartKind]

const Other = "other"
const Offset = "offset:"
const Exact = "="

type Branches = Readonly<Record<string, readonly Part[]>>

type Part =
  | string
  | { kind: typeof PartKind.pound }
  | { kind: typeof PartKind.argument; name: string }
  | { kind: typeof PartKind.number; name: string; style: string }
  | { kind: typeof PartKind.date; name: string; style: string }
  | { kind: typeof PartKind.time; name: string; style: string }
  | { kind: typeof PartKind.plural | typeof PartKind.selectordinal; name: string; offset: number; branches: Branches }
  | { kind: typeof PartKind.select; name: string; branches: Branches }

const formatKinds = new Map<string, PartKind>([
  [PartKind.number, PartKind.number],
  [PartKind.date, PartKind.date],
  [PartKind.time, PartKind.time],
  [PartKind.plural, PartKind.plural],
  [PartKind.selectordinal, PartKind.selectordinal],
  [PartKind.select, PartKind.select],
])

const Brace = { open: "{", close: "}" } as const
const Quote = "'"
const Pound = "#"
const Comma = ","

class Parser {
  at = 0
  constructor(readonly source: string) {}

  fail(what: string): never {
    throw new SyntaxError(`${what} at ${String(this.at)} in the message "${this.source}".`)
  }

  spaces() {
    while (/\s/u.test(this.source[this.at] ?? "")) this.at += 1
  }

  word() {
    this.spaces()
    const start = this.at
    while (this.at < this.source.length && !/[\s{},]/u.test(this.source[this.at]!)) this.at += 1
    if (start === this.at) this.fail("Expected a name")
    return this.source.slice(start, this.at)
  }

  expect(char: string) {
    this.spaces()
    if (this.source[this.at] !== char) this.fail(`Expected "${char}"`)
    this.at += 1
  }

  quoted(inPlural: boolean): string | undefined {
    const next = this.source[this.at + 1]
    if (next === Quote) {
      this.at += 2
      return Quote
    }
    const special = next === Brace.open || next === Brace.close || (inPlural && next === Pound)
    if (!special) return undefined
    const close = this.source.indexOf(Quote, this.at + 1)
    const end = close === -1 ? this.source.length : close
    const text = this.source.slice(this.at + 1, end)
    this.at = end + 1
    return text
  }

  message(inPlural: boolean, nested: boolean): Part[] {
    const parts: Part[] = []
    let text = ""
    const flush = () => {
      if (text !== "") parts.push(text)
      text = ""
    }
    while (this.at < this.source.length) {
      const char = this.source[this.at]!
      if (char === Brace.close) {
        if (nested) break
        this.fail("Unexpected }")
      }
      if (char === Brace.open) {
        flush()
        parts.push(this.argument(inPlural))
        continue
      }
      if (char === Pound && inPlural) {
        flush()
        parts.push({ kind: PartKind.pound })
        this.at += 1
        continue
      }
      if (char === Quote) {
        const literal = this.quoted(inPlural)
        if (literal !== undefined) {
          text += literal
          continue
        }
      }
      text += char
      this.at += 1
    }
    flush()
    return parts
  }

  branches(inPlural: boolean): Branches {
    const found: Record<string, readonly Part[]> = {}
    this.spaces()
    while (this.source[this.at] !== Brace.close) {
      const key = this.word()
      this.expect(Brace.open)
      found[key] = this.message(inPlural, true)
      this.expect(Brace.close)
      this.spaces()
      if (this.at >= this.source.length) this.fail("Expected }")
    }
    if (!(Other in found)) this.fail("Expected an other branch")
    return found
  }

  argument(inPlural: boolean): Part {
    this.expect(Brace.open)
    const name = this.word()
    this.spaces()
    if (this.source[this.at] === Brace.close) {
      this.at += 1
      return { kind: PartKind.argument, name }
    }
    this.expect(Comma)
    const type = this.word()
    const kind = formatKinds.get(type) ?? this.fail(`Unknown format "${type}"`)
    this.spaces()
    if (kind === PartKind.select || kind === PartKind.plural || kind === PartKind.selectordinal) {
      this.expect(Comma)
      this.spaces()
      let offset = 0
      if (this.source.startsWith(Offset, this.at)) {
        this.at += Offset.length
        offset = Number(this.word())
      }
      const branches = this.branches(kind === PartKind.select ? inPlural : true)
      this.expect(Brace.close)
      return kind === PartKind.select ? { kind, name, branches } : { kind, name, offset, branches }
    }
    if (kind !== PartKind.number && kind !== PartKind.date && kind !== PartKind.time) this.fail("Unexpected format")
    let style = ""
    if (this.source[this.at] === Comma) {
      this.at += 1
      style = this.word()
    }
    this.expect(Brace.close)
    return { kind, name, style }
  }
}

const parsed = new Map<string, readonly Part[]>()

function parse(source: string): readonly Part[] {
  const known = parsed.get(source)
  if (known) return known
  const parts =
    source.includes(Brace.open) || source.includes(Quote) ? new Parser(source).message(false, false) : [source]
  parsed.set(source, parts)
  return parts
}

const intl = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules>()

function cached<Format extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules>(
  key: string,
  make: () => Format,
  is: (value: unknown) => value is Format,
): Format {
  const known = intl.get(key)
  if (is(known)) return known
  const made = make()
  intl.set(key, made)
  return made
}

const isNumberFormat = (value: unknown): value is Intl.NumberFormat => value instanceof Intl.NumberFormat
const isDateFormat = (value: unknown): value is Intl.DateTimeFormat => value instanceof Intl.DateTimeFormat
const isPluralRules = (value: unknown): value is Intl.PluralRules => value instanceof Intl.PluralRules

const NumberStyle = { integer: "integer", percent: "percent" } as const
const DateStyle = { short: "short", medium: "medium", long: "long", full: "full" } as const
type DateStyle = (typeof DateStyle)[keyof typeof DateStyle]
const dateStyles = valuesOf(DateStyle)
const PluralType = { cardinal: "cardinal", ordinal: "ordinal" } as const

function numberFormat(code: string, style: string) {
  const options: Intl.NumberFormatOptions =
    style === NumberStyle.integer
      ? { maximumFractionDigits: 0 }
      : style === NumberStyle.percent
        ? { style: NumberStyle.percent }
        : {}
  return cached(`n|${code}|${style}`, () => new Intl.NumberFormat(code, options), isNumberFormat)
}

function dateFormat(
  code: string,
  kind: typeof PartKind.date | typeof PartKind.time,
  style: string,
  timeZone: string | undefined,
) {
  const chosen: DateStyle = isOneOf(dateStyles, style) ? style : DateStyle.medium
  const options: Intl.DateTimeFormatOptions = kind === PartKind.date ? { dateStyle: chosen } : { timeStyle: chosen }
  return cached(
    `${kind}|${code}|${chosen}|${timeZone ?? ""}`,
    () => new Intl.DateTimeFormat(code, timeZone === undefined ? options : { ...options, timeZone }),
    isDateFormat,
  )
}

function plurals(code: string, ordinal: boolean) {
  const type = ordinal ? PluralType.ordinal : PluralType.cardinal
  return cached(`p|${code}|${type}`, () => new Intl.PluralRules(code, { type }), isPluralRules)
}

function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value
  if (isNumber(value) || isString(value)) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? undefined : date
  }
  return undefined
}

type Where = { code: string; timeZone: string | undefined }

function plain(value: unknown, where: Where): string {
  const { code } = where
  if (isNumber(value)) return numberFormat(code, "").format(value)
  if (value instanceof Date) return dateFormat(code, PartKind.date, DateStyle.medium, where.timeZone).format(value)
  if (value === undefined || value === null) return ""
  if (isString(value)) return value
  if (isRecord(value) || Array.isArray(value)) return JSON.stringify(value)
  return String(value)
}

function render(parts: readonly Part[], values: MessageValues, where: Where, pound: number | undefined): string {
  const { code } = where
  let out = ""
  for (const part of parts) {
    if (isString(part)) {
      out += part
      continue
    }
    if (part.kind === PartKind.pound) {
      out += pound === undefined ? Pound : numberFormat(code, "").format(pound)
      continue
    }
    const value = values[part.name]
    if (part.kind === PartKind.argument) out += plain(value, where)
    else if (part.kind === PartKind.number || part.kind === PartKind.date || part.kind === PartKind.time) {
      const date = part.kind === PartKind.number ? undefined : toDate(value)
      if (part.kind === PartKind.number)
        out += isNumber(value) ? numberFormat(code, part.style).format(value) : plain(value, where)
      else out += date ? dateFormat(code, part.kind, part.style, where.timeZone).format(date) : plain(value, where)
    } else if (part.kind === PartKind.select) {
      const branch = part.branches[plain(value, where)] ?? part.branches[Other] ?? []
      out += render(branch, values, where, pound)
    } else {
      const count = Number(value)
      const exact = part.branches[`${Exact}${String(count)}`]
      const shifted = count - part.offset
      const branch =
        exact ??
        part.branches[plurals(code, part.kind === PartKind.selectordinal).select(shifted)] ??
        part.branches[Other] ??
        []
      out += render(branch, values, where, shifted)
    }
  }
  return out
}

/**
 * Supports arguments, `number` (`integer`, `percent`), `date` and `time`, `plural` (with `offset:`), `selectordinal`
 * and `select`, with ICU quoting. Dates show in `timeZone`, else the runtime's.
 */
export function formatMessage(message: string, values: MessageValues = {}, code = "en", timeZone?: string): string {
  return render(parse(message), values, { code, timeZone }, undefined)
}

/** Throws a `SyntaxError` that says where, when `message` isn't valid ICU MessageFormat. */
export function checkMessage(message: string): void {
  parse(message)
}

function collectArguments(parts: readonly Part[], into: Set<string>): Set<string> {
  for (const part of parts) {
    if (isString(part) || part.kind === PartKind.pound) continue
    into.add(part.name)
    if ("branches" in part) for (const branch of Object.values(part.branches)) collectArguments(branch, into)
  }
  return into
}

/** The names of `message`'s arguments, in plural and select branches too; throws like `checkMessage`. */
export function messageArguments(message: string): readonly string[] {
  return [...collectArguments(parse(message), new Set())].toSorted()
}
