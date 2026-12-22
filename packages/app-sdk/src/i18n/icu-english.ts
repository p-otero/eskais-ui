import type { Catalog } from "./define-locale.ts"
import { formatMessage } from "./format.ts"
import { formatEnglishWith } from "./plain-message.ts"

/**
 * A part of the package's English catalog with plural, select or formatted arguments: wording one of its messages
 * needs the ICU formatter, which comes with it. Each call carries a pure annotation, so a part nothing reads leaves
 * the formatter out.
 */
export function icuEnglish<Part extends Catalog>(part: Part): Part {
  formatEnglishWith(formatMessage)
  return part
}
