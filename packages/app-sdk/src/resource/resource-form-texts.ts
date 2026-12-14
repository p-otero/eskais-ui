import type { FormStage } from "../core/constants.ts"
import { isBoolean, isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { localeOr } from "../i18n/app-locale.ts"
import { isMessageRef, type MessageValues, type Text } from "../i18n/locale.ts"
import type { ResourceTexts } from "./resource-texts.ts"

/** A resource's own words around its form; the catalog's `resources.<key>.submit` and `.success` otherwise. */
export type ResourceFormTexts = {
  /** The submit button, by stage: "Create project", "Save changes". */
  submit?: Partial<Readonly<Record<FormStage, Text>>>
  /** The sentence after a save, by stage, with `{title}` and the record's plain fields: "Invite sent to {email}". */
  success?: Partial<Readonly<Record<FormStage, Text>>>
}

function plainValues(row: unknown): MessageValues {
  if (!isRecord(row)) return {}
  return Object.fromEntries(
    Object.entries(row).filter(([, value]) => isString(value) || isNumber(value) || isBoolean(value)),
  )
}

export function resourceFormTexts<T>(
  declared: ResourceFormTexts | undefined,
  texts: ResourceTexts,
  title: (row: T) => string,
  shown: (row: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>,
) {
  const worded = (text: Text | undefined, values: MessageValues) => {
    if (text === undefined || isString(text) || isFunction(text)) return texts.text(text)
    if (!isMessageRef(text)) return undefined
    return localeOr(texts.locale).t(text.key, { ...values, ...text.values })
  }
  return {
    submitLabel: (stage: FormStage) => texts.text(declared?.submit?.[stage]) ?? texts.own(`submit.${stage}`),
    successText(stage: FormStage, row: T) {
      const values = { ...plainValues(isRecord(row) ? shown(row) : row), title: title(row) }
      return worded(declared?.success?.[stage], values) ?? texts.own(`success.${stage}`, values)
    },
  }
}
