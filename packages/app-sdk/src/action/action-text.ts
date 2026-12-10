import { isFunction, isString } from "../core/guards.ts"
import { localeOr } from "../i18n/app-locale.ts"
import { isMessageRef, type Locale } from "../i18n/locale.ts"
import type { ActionConfirm, ActionConfirmDef, ActionMessage, ActionText } from "./action.ts"

function worded(made: unknown, locale: Locale | undefined, values: Readonly<Record<string, unknown>>) {
  if (isMessageRef(made)) return localeOr(locale).t(made.key, { ...values, ...made.values })
  return isString(made) ? made : undefined
}

export function textWith<T>(
  text: ActionText<T> | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
  row?: T,
) {
  if (!isFunction(text)) return worded(text, locale, values)
  const words = localeOr(locale)
  try {
    return worded(Reflect.apply(text, undefined, [row, words]), locale, values)
  } catch (error) {
    // Workaround: a function of the row and a `Text` function look alike; a `Text` function calls its `t`, which a row isn't.
    if (!(error instanceof TypeError)) throw error
    return worded(Reflect.apply(text, undefined, [words.t, words]), locale, values)
  }
}

export function confirmIn<T>(
  declared: ActionConfirmDef<T> | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
  row?: T,
): ActionConfirm | undefined {
  if (!declared) return undefined
  const title = textWith(declared.title, locale, values, row)
  const description = textWith(declared.description, locale, values, row)
  const confirmLabel = textWith(declared.confirmLabel, locale, values, row)
  const cancelLabel = textWith(declared.cancelLabel, locale, values, row)
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(declared.tone === undefined ? {} : { tone: declared.tone }),
    ...(confirmLabel === undefined ? {} : { confirmLabel }),
    ...(cancelLabel === undefined ? {} : { cancelLabel }),
  }
}

export function textOf<Value extends unknown[]>(
  message: ActionMessage<Value> | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
  ...args: Value
): string | undefined {
  if (message === undefined || message === false) return undefined
  const made = isFunction(message) ? message(...args) : message
  if (isMessageRef(made)) return localeOr(locale).t(made.key, { ...values, ...made.values })
  return made
}
