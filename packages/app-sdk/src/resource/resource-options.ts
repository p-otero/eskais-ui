import { readable } from "../core/readable.ts"
import { resolveText, type Text } from "../i18n/locale.ts"
import type { AnyValues } from "../values/values.ts"
import type { ResourceTexts } from "./resource-texts.ts"
import type { Option, OptionDef } from "./resource-types.ts"

export function optionsOfDefs(options: readonly OptionDef[], { locale }: ResourceTexts): Option[] {
  return options.map((option) => ({ value: option.value, label: resolveText(option.label, locale) }))
}

/** `path` is the value's key in the catalog: `status`, or `lines.status` for a relation's child. */
export function optionsOfValues(
  values: AnyValues,
  path: string,
  labels: Readonly<Record<string, Text>> | undefined,
  texts: ResourceTexts,
): Option[] {
  const local = values.in(texts.locale)
  const catalogLabel = texts.valueLabel(path, undefined)
  return local.list.map((value: string) => ({
    value,
    label: texts.text(labels?.[value]) ?? local.ownLabel(value) ?? catalogLabel(value) ?? readable(value),
  }))
}
