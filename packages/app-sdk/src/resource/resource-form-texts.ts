import { isRecord } from "../core/guards.ts"
import type { FormStage } from "../core/constants.ts"
import type { Text } from "../i18n/locale.ts"
import { plainValues, type ResourceTexts } from "./resource-texts.ts"

/** A resource's own words around its form; the catalog's `resources.<key>.submit` and `.success` otherwise. */
export type ResourceFormTexts = {
  /** The submit button, by stage: "Create project", "Save changes". */
  submit?: Partial<Readonly<Record<FormStage, Text>>>
  /** The sentence after a save, by stage, with `{title}` and the record's plain fields: "Invite sent to {email}". */
  success?: Partial<Readonly<Record<FormStage, Text>>>
}

export function resourceFormTexts<T>(
  declared: ResourceFormTexts | undefined,
  texts: ResourceTexts,
  title: (row: T) => string,
  shown: (row: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>,
) {
  return {
    submitLabel: (stage: FormStage) => texts.text(declared?.submit?.[stage]) ?? texts.own(`submit.${stage}`),
    successText(stage: FormStage, row: T) {
      const values = { ...plainValues(isRecord(row) ? shown(row) : row), title: title(row) }
      return texts.filled(declared?.success?.[stage], values) ?? texts.own(`success.${stage}`, values)
    },
  }
}
