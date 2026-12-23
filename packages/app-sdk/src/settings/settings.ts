import { isString, keysOf } from "../core/guards.ts"
import { Stage } from "../field/field-constants.ts"
import { bodyOf } from "../field/body-of.ts"
import type { Fields } from "../field/field.ts"
import type { FieldsRow, FieldsWords, NeedsMatch } from "../field/field-types.ts"
import { sourceLabels } from "../field/source-labels.ts"
import { ruleIssue } from "../forms/field-checks.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import { resolveText, type Text } from "../i18n/locale.ts"
import type { StandardResult, StandardSchema } from "../resource/standard-schema.ts"
import { createSettings, type Settings, type SettingsOptions } from "./settings-core.ts"
import { settingsPlace } from "./settings-item.ts"
import { settingsKit } from "./settings-kit.ts"

export {
  SettingsScope,
  type Settings,
  type SettingsConflict,
  type SettingsOptions,
  type SettingsSnapshot,
  type SettingsWriteOptions,
} from "./settings-core.ts"

/** The values of settings, from their fields: each one always there, since it has a default. */
export type SettingsValues<Fs> = { [K in keyof FieldsRow<Fs>]: FieldsRow<Fs>[K] }

/** Settings from their fields: what each holds, its limits, its words and its control, said once. */
export type SettingsDeclaration<Fs extends Fields> = Omit<
  SettingsOptions<SettingsValues<Fs>>,
  "schema" | "inputFields"
> & {
  /** Field functions, in the order the screen shows them; each value is checked on a write and as it's read. */
  fields: Fs
  /** The rules that read several values; each answer shows beside the field it names. */
  check?: (values: SettingsValues<Fs>) => { readonly [K in keyof Fs]?: Text | undefined } | undefined
}

/** What `translate` words in another language: the settings' title and their fields' words. */
export type SettingsWorded<Fs> = {
  readonly "~words": { readonly title: string; readonly fields: FieldsWords<Fs> }
  readonly "~catalog": CatalogPlace
}

function checking<Values extends object>(
  schema: StandardSchema<unknown, Record<string, unknown>>,
  defaults: Values,
  check: ((values: Values) => Readonly<Record<string, Text | undefined>> | undefined) | undefined,
): StandardSchema<unknown, Values> {
  const settle = (result: StandardResult<Record<string, unknown>>): StandardResult<Values> => {
    if (result.issues !== undefined) return result
    // Spec: a store may keep more beside the values, as their version; the settings hold only their own.
    const { value: given } = result
    const value = Object.assign({ ...defaults }, Object.fromEntries(keysOf(defaults).map((key) => [key, given[key]])))
    const issues = Object.entries(check?.(value) ?? {}).flatMap(([key, text]) => {
      const message = resolveText(text)
      return message === undefined || message === "" ? [] : [ruleIssue([key], message)]
    })
    return issues.length === 0 ? { value } : { issues }
  }
  const { version, vendor, validate } = schema["~standard"]
  return {
    "~standard": {
      version,
      vendor,
      validate: (value) => {
        const result = validate(value)
        return result instanceof Promise ? result.then(settle) : settle(result)
      },
    },
  }
}

/**
 * The person's or the app's settings, from their fields:
 * `defineSettings({ id: "store", fields: { rows: number({ label: "Rows", min: 10 }) }, defaults: { rows: 25 } })`.
 */
export function defineSettings<const Fs extends Fields>(
  options: SettingsDeclaration<Fs> & NeedsMatch<Fs>,
): Settings<SettingsValues<Fs>> & SettingsWorded<Fs> {
  const given: SettingsDeclaration<Fs> = options
  const { fields, check, ...rest } = given
  const schema = bodyOf(fields, Stage.create)
  const { id, label } = options
  const settings = createSettings<SettingsValues<Fs>>(
    { ...rest, schema: checking(schema, options.defaults, check), inputFields: fields },
    settingsKit,
  )
  const worded: SettingsWorded<Fs> = {
    "~words": { title: isString(label) ? label : id, fields: sourceLabels<Fs>(fields) },
    "~catalog": settingsPlace(id),
  }
  return Object.assign(settings, worded)
}
