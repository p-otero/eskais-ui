import { isNumber, isString } from "../core/guards.ts"
import { JsonType } from "../core/constants.ts"
import { ownText } from "../i18n/current-locale.ts"
import { issuesEn } from "../i18n/catalog-en-parts.ts"
import { resolveText } from "../i18n/locale.ts"
import type { ResolvedField } from "../resource/resource-resolved.ts"
import { valueAt } from "../services/memory-query.ts"
import { FieldType, Stage } from "./field-constants.ts"
import { requiredText } from "./field-issues.ts"
import { fieldKindIn, moneyIn, visibleIn } from "./field-column.ts"
import { isIn } from "./field-json.ts"
import { trimmedText, trimOf } from "./field-trim.ts"
import { isWhole } from "./field-whole.ts"
import { relationIn } from "./field-relations.ts"
import { withChildRules } from "../resource/relation-support.ts"
import {
  choosesNumbers,
  formOptions,
  currencyPaths,
  holdsList,
  inputKeyOf,
  saidOf,
  valuesIn,
  type FieldSaid,
} from "./field-said.ts"
import { labelOf, offeredIn, wordsAt, type FieldTexts } from "./field-words.ts"
import { hasUi, type AnyField, type Fields } from "./field.ts"

const never = () => false

const english = { issues: issuesEn }

function formOnlyProblem(value: unknown, valueOf: (path: string) => unknown, said: FieldSaid, { locale }: FieldTexts) {
  const { transient, required, matches } = said
  if (transient === true && required === true && (value ?? "") === "") return requiredText(locale)
  if (matches === undefined) return undefined
  const { field, message } = isString(matches) ? { field: matches, message: undefined } : matches
  if ((value ?? "") === (valueOf(field) ?? "")) return undefined
  return resolveText(message, locale) ?? ownText(english, "issues.mismatch", undefined, locale)
}

const valueTypes: Partial<Record<FieldType, JsonType>> = {
  [FieldType.text]: JsonType.string,
  [FieldType.number]: JsonType.number,
  [FieldType.money]: JsonType.number,
  [FieldType.flag]: JsonType.boolean,
  [FieldType.group]: JsonType.object,
}

function valueTypeOf(field: AnyField): { valueType?: JsonType; itemType?: JsonType } {
  const own = isWhole(field)
    ? JsonType.integer
    : choosesNumbers(field)
      ? JsonType.number
      : (valueTypes[field.type] ?? (valuesIn(saidOf(field)) === undefined ? undefined : JsonType.string))
  if (holdsList(field)) return { valueType: JsonType.array, ...(own === undefined ? {} : { itemType: own }) }
  return own === undefined ? {} : { valueType: own }
}

/** A field as the form of `stage` shows it, under the key its body sends. */
export function resolvedField<T>(
  key: string,
  field: AnyField,
  stage: Stage,
  texts: FieldTexts,
  { path, beside }: { path: string; beside: Fields },
): ResolvedField<T> {
  const said = saidOf(field)
  const { min, max, step, validate, fields, resource, create, upload, altField, total, layout, series } = said
  const description = wordsAt(texts, `descriptions.${path}`, said.description)
  const placeholder = wordsAt(texts, `placeholders.${path}`, said.placeholder)
  const reads = currencyPaths(field)
  const options = offeredIn(texts, path, field)
  const relation = relationIn(key, field, beside)
  const own = inputKeyOf(key, field)
  const trim = trimOf(field, beside)
  const sent = (value: unknown) => (trim === true ? trimmedText(value) : value)
  return {
    key: own,
    ...(own === key ? {} : { field: key }),
    label: labelOf(texts, path, field),
    kind: fieldKindIn(field),
    // Spec: what the form marks and won't save empty; an empty list is a value until `min` asks for one.
    required: holdsList(field) ? isNumber(min) && min > 0 : said.required === true,
    ...(holdsList(field) && said.required === true ? { asked: true } : {}),
    multiple: holdsList(field),
    readOnly: never,
    hidden: never,
    colSpan: formOptions(said).colSpan ?? 1,
    ...(description === undefined ? {} : { description }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(options === undefined ? {} : { options }),
    ...(resource === undefined ? {} : { resource, create: create ?? true }),
    ...(relation === undefined ? {} : { relation }),
    ...(isNumber(min) && !holdsList(field) ? { min } : {}),
    ...(isNumber(max) && !holdsList(field) ? { max } : {}),
    ...(step === undefined ? {} : { multipleOf: step }),
    ...valueTypeOf(field),
    ...(trim === undefined ? {} : { trim }),
    ...(upload === undefined ? {} : { upload }),
    ...(altField === undefined ? {} : { altField }),
    ...(total === undefined ? {} : { total }),
    ...(layout === undefined ? {} : { layout }),
    ...(series === undefined ? {} : { series }),
    ...(said.transient === true ? { transient: true } : {}),
    ...(validate === undefined && said.transient !== true
      ? {}
      : {
          validate: (value, values) =>
            (value === undefined || value === null ? undefined : textOr(validate?.(sent(value)), texts)) ??
            formOnlyProblem(sent(value), (other) => sent(valueAt(values, other)), said, texts),
        }),
    ...(reads.length === 0 ? {} : { reads }),
    ...visibleIn(field),
    ...moneyIn(field, texts.key(`fields.${path}`)),
    ...(hasUi(field.ui) ? { ui: field.ui } : {}),
    ...(fields === undefined
      ? {}
      : { fields: withChildRules(resolvedFields(fields, Stage.create, texts, path), said) }),
  }
}

function textOr(found: Parameters<typeof resolveText>[0] | false, { locale }: FieldTexts): string | undefined {
  return found === undefined || found === false ? undefined : resolveText(found, locale)
}

/** Whether a form of `stage` shows the field: what the stage writes, but for `form: false`. */
export const isInForm = (field: AnyField, stage: Stage): boolean => isIn(field, stage) && saidOf(field).form !== false

/**
 * Fields as a form of `stage` shows them, in their order: a resource's, an action's input, settings, or a line's.
 * `under` is the field they're the children of.
 */
export function resolvedFields<T = Record<string, unknown>>(
  fields: Fields,
  stage: Stage,
  texts: FieldTexts,
  under?: string,
): ResolvedField<T>[] {
  return Object.entries(fields).flatMap(([key, field]) =>
    isInForm(field, stage)
      ? [
          resolvedField<T>(key, field, stage, texts, {
            path: under === undefined ? key : `${under}.${key}`,
            beside: fields,
          }),
        ]
      : [],
  )
}
