import { isFunction, isString } from "../core/guards.ts"
import { localeOr } from "../i18n/current-locale.ts"
import { isMessageRef, lookup, messageText, type Locale } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { ActionConfirm, ActionConfirmDef, ActionText } from "./action-options.ts"

function worded(made: unknown, locale: Locale | undefined, values: Readonly<Record<string, unknown>>) {
  if (isMessageRef(made)) return messageText(made, localeOr(locale), values)
  return isString(made) ? made : undefined
}

export function textWith<T>(
  text: ActionText<T> | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
  row?: T,
) {
  return worded(isFunction(text) ? text(row, localeOr(locale)) : text, locale, values)
}

/** A row action's function texts wait for its row: asked with none, they leave the default in their place. */
export function confirmIn<T>(
  declared: ActionConfirmDef<T> | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
  { key, row, needsRow = false }: { key: CatalogPlace["key"]; row?: T | undefined; needsRow?: boolean },
): ActionConfirm | undefined {
  if (!declared) return undefined
  const text = (name: string, given: ActionText<T> | undefined) => {
    if (needsRow && row === undefined && isFunction(given)) return undefined
    const translated = isString(given) ? lookup(locale, key(`confirm.${name}`), values) : undefined
    return translated ?? textWith(given, locale, values, row)
  }
  const title = text("title", declared.title)
  const description = text("description", declared.description)
  const confirmLabel = text("confirmLabel", declared.confirmLabel)
  const cancelLabel = text("cancelLabel", declared.cancelLabel)
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(declared.tone === undefined ? {} : { tone: declared.tone }),
    ...(confirmLabel === undefined ? {} : { confirmLabel }),
    ...(cancelLabel === undefined ? {} : { cancelLabel }),
  }
}
