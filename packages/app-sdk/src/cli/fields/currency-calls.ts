import type { Edit } from "../migrate-source.ts"
import type { Module } from "./project.ts"
import { callsFrom, closingAt, membersOf, textOf, type Call, type Span } from "./syntax.ts"
import { reviewMark } from "./writer.ts"

const unreadFormatter =
  "if this is App SDK's formatter, it reads the amount in the app's units now, and an `undefined` currency as one the record doesn't say: `currency(value)`, or `currency(value, { minorUnits: false })` where it's in whole units and the app keeps cents."

const currencyCall = /\??\.currency(?=\s*\()/gu
const inHundredths = /^([\w$.?!]+(?:\([^()]*\))?|\([^()]*\))\s*\/\s*100$/u

const plainCents = /^\{\s*minorUnits:\s*true\s*,?\s*\}$/u

const escaped = (name: string) => name.replaceAll("$", "\\$")
const sdkNames = (module: Module, exported: string) =>
  [...module.imports]
    .filter(([, { imported, from }]) => imported === exported && from.startsWith("@eskais/app-sdk"))
    .map(([name]) => escaped(name))

type Found = { readonly call: Call; readonly isFormatter: boolean }

function currencyCalls(module: Module): Found[] {
  const { code } = module
  const makers = [...sdkNames(module, "useFormat"), ...sdkNames(module, "format")]
  const types = sdkNames(module, "Formatter")
  const made = (name: string) =>
    (makers.length > 0 &&
      new RegExp(`(?<![\\w$.])${name}\\s*=\\s*(?:useMemo\\(\\(\\)\\s*=>\\s*)?(?:${makers.join("|")})\\s*\\(`, "u").test(
        code,
      )) ||
    (types.length > 0 && new RegExp(`(?<![\\w$.])${name}\\??\\s*:\\s*(?:${types.join("|")})\\b`, "u").test(code))
  const ofCalls = makers.flatMap((maker) =>
    [...code.matchAll(new RegExp(`(?<![\\w$.])${maker}(?=\\s*\\()`, "gu"))].map(
      ({ index }) => callsFrom(module, index).end,
    ),
  )
  const taken = makers.flatMap((maker) =>
    [...code.matchAll(new RegExp(`\\{([^{}]*)\\}\\s*=\\s*${maker}\\s*\\(`, "gu"))].flatMap(([, names = ""]) => {
      const own = /(?<![\w$])currency(?:\s*:\s*([\w$]+))?(?![\w$])/u.exec(names)
      return own === null ? [] : [own[1] ?? "currency"]
    }),
  )
  const read = (start: number, isFormatter: boolean): Found[] => {
    const call = callsFrom(module, start).calls[0]
    return call === undefined ? [] : [{ call, isFormatter }]
  }
  return [
    ...[...code.matchAll(currencyCall)].flatMap(({ index, 0: dot }) => {
      const owner = /(?<![\w$.])[\w$]+$/u.exec(code.slice(0, index))?.[0]
      const isFormatter = owner === undefined ? ofCalls.includes(index) : made(escaped(owner))
      return read(index + dot.length - "currency".length, isFormatter)
    }),
    ...[...new Set(taken)].flatMap((name) =>
      [...code.matchAll(new RegExp(`(?<![\\w$.])${escaped(name)}(?=\\s*\\()`, "gu"))].flatMap(({ index }) =>
        read(index, true),
      ),
    ),
  ]
}

const saysUnits = (module: Module, options: Span | undefined) =>
  options !== undefined && /\bminorUnits\b/u.test(textOf(module, options))

const wholeUnits = "minorUnits: false"

function wholeOptions(module: Module, options: Span | undefined): string {
  if (options === undefined) return `{ ${wholeUnits} }`
  const members = membersOf(module, options)
  if (members === undefined) return `{ ${wholeUnits}, ...${textOf(module, options)} }`
  const inside = members.map((member) => textOf(module, member))
  return `{ ${[wholeUnits, ...inside].join(", ")} }`
}

/**
 * Spec: 0.12's `currency(value)` took whole units whatever the app kept, and 0.13's takes what it keeps. In an app that
 * keeps cents (`inCents`) each call that didn't say so says it now, or gives the cents where it divided them by 100 for
 * it (`givesCents`, once the app says its money). A call on a formatter given from elsewhere is marked to look at. An
 * `undefined` written for the currency to reach the options goes: it's a record's that says none now, never the app's.
 */
export function wholeAmounts(
  module: Module,
  { inCents, givesCents }: { inCents: boolean; givesCents: boolean },
): Edit[] {
  return currencyCalls(module).flatMap(({ call, isFormatter }): Edit[] => {
    const [value, currency, options] = call.args
    const close = closingAt(module.code, call.start)
    if (value === undefined || close === -1) return []
    const isLeftOut = currency === undefined || /^undefined$/u.test(textOf(module, currency))
    const isAsked = inCents && !saysUnits(module, options)
    if (!isFormatter) {
      const before = { start: call.start + 1, end: value.start }
      return (!isAsked && !(isLeftOut && currency !== undefined)) || textOf(module, before).includes(reviewMark)
        ? []
        : [{ start: before.start, end: before.start, text: `/* ${reviewMark} ${unreadFormatter} */ ` }]
    }
    const cents = isAsked ? inHundredths.exec(textOf(module, value))?.[1] : undefined
    const gives = givesCents && cents !== undefined && options === undefined
    const isPlainCents = givesCents && isLeftOut && options !== undefined && plainCents.test(textOf(module, options))
    const said =
      gives || isPlainCents ? undefined : isAsked ? wholeOptions(module, options) : options && textOf(module, options)
    const args = [
      gives ? cents : textOf(module, value),
      ...(isLeftOut ? [] : [textOf(module, currency)]),
      ...(said === undefined ? [] : [said]),
    ]
    const text = args.join(", ")
    const span = { start: value.start, end: (options ?? currency ?? value).end }
    return text === textOf(module, span) ? [] : [{ ...span, text }]
  })
}
