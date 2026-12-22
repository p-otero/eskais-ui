import { plain, type Where } from "./format-value.ts"
import type { MessageValues } from "./format.ts"

type Formatter = (message: string, values: MessageValues, code: string, timeZone: string | undefined) => string

const argument = /\{([^\s{},']+)\}/gu
const english: Where = { code: "en", timeZone: undefined }
let icu: Formatter | undefined

/** Whether `message` has only `{name}` arguments, which word without ICU MessageFormat. */
export function isPlainMessage(message: string): boolean {
  return !/'[{}']/u.test(message) && !/[{}]/u.test(message.replace(argument, ""))
}

/** Installs the formatter for the package's English messages with plural, select or formatted arguments. */
export function formatEnglishWith(format: Formatter): void {
  icu ??= format
}

/**
 * One of the package's English messages. Perf: a plain one words without the ICU formatter, which only the parts of
 * the catalog that need it bring (`icuEnglish`).
 */
export function formatEnglish(message: string, values: MessageValues = {}): string {
  if (isPlainMessage(message)) return message.replace(argument, (_whole, name: string) => plain(values[name], english))
  if (icu === undefined)
    throw new Error(`The package's English "${message}" needs ICU MessageFormat: wrap its part in \`icuEnglish\`.`)
  return icu(message, values, english.code, english.timeZone)
}
