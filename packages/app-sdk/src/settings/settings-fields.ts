import { Stage } from "../field/field-constants.ts"
import type { Fields } from "../field/field.ts"
import { resolvedFields } from "../field/field-form.ts"
import type { Locale } from "../i18n/locale.ts"
import { schemaFields } from "../resource/resource-schema.ts"
import type { ResolvedField } from "../resource/resource-types.ts"
import { settingsPlace } from "./settings-item.ts"

type Shown = {
  readonly id: string
  readonly options: { readonly schema: unknown; readonly inputFields?: Fields | undefined }
}

/** The fields of a settings' screen, worded by the catalog's `settings.<id>.fields` and then by their own labels. */
export function settingsFields(
  { id, options }: Shown,
  locale: Locale | undefined,
): ResolvedField<Record<string, unknown>>[] {
  // Spec: the package's own settings (appearance, notifications) come without fields, described by their JSON Schema.
  if (options.inputFields === undefined) return schemaFields(options.schema)
  return resolvedFields(options.inputFields, Stage.create, { locale, ...settingsPlace(id) })
}
