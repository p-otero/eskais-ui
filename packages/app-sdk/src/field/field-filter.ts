import { FilterKind } from "../core/constants.ts"
import type { ResolvedFilter } from "../resource/resource-resolved.ts"
import { FieldType, Filter, FlagControl } from "./field-constants.ts"
import { moneyIn, visibleIn } from "./field-column.ts"
import { relationIn } from "./field-relations.ts"
import { filterOptions, inputKeyOf, isData, isRange, saidOf } from "./field-said.ts"
import { choicesOf, labelOf, wordsAt, type FieldTexts } from "./field-words.ts"
import { hasUi, type AnyField, type Fields, type FilterOptions } from "./field.ts"

function filterKindOf(field: AnyField, options: FilterOptions): FilterKind {
  if (isRange(field))
    return field.type === FieldType.number || field.type === FieldType.money
      ? FilterKind.numberRange
      : FilterKind.dateRange
  if (field.type === FieldType.relation) return FilterKind.resource
  if (field.type === FieldType.flag)
    return saidOf(field).control === FlagControl.checkbox ? FilterKind.checkbox : FilterKind.boolean
  if (field.type !== FieldType.choice) return FilterKind.search
  return options.by === Filter.multiple ? FilterKind.multiSelect : FilterKind.select
}

function resolvedFilter(
  key: string,
  field: AnyField,
  options: FilterOptions,
  { texts, beside }: { texts: FieldTexts; beside: Fields },
): ResolvedFilter {
  const choices = choicesOf(texts, key, field)
  const allLabel = wordsAt(texts, `allLabels.${key}`, options.allLabel)
  const { resource } = saidOf(field)
  const relation = relationIn(key, field, beside)
  return {
    key: inputKeyOf(key, field),
    label: labelOf(texts, key, field),
    kind: filterKindOf(field, options),
    ...(options.by === Filter.multiple ? { multiple: true } : {}),
    ...(choices === undefined ? {} : { options: choices }),
    ...(options.tokens === undefined
      ? {}
      : {
          tokens: options.tokens.map(({ value, label }) => ({
            value,
            label: wordsAt(texts, `tokens.${key}.${value}`, label) ?? value,
          })),
        }),
    ...(allLabel === undefined ? {} : { allLabel }),
    ...(resource === undefined ? {} : { resource }),
    ...(relation === undefined ? {} : { relation }),
    ...(options.initial === undefined ? {} : { default: options.initial }),
    ...visibleIn(field),
    ...moneyIn(field, texts.key(`fields.${key}`)),
    ...(hasUi(field.ui) ? { ui: field.ui } : {}),
  }
}

/** The filters a list offers: the fields that say `filter`, then those that aren't fields, but for `data`. */
export function resolvedFilters(fields: Fields, apart: Fields, texts: FieldTexts): ResolvedFilter[] {
  return [
    ...Object.entries(fields).flatMap(([key, field]) => {
      const options = filterOptions(saidOf(field))
      return options === undefined || isData(field)
        ? []
        : [resolvedFilter(key, field, options, { texts, beside: fields })]
    }),
    ...Object.entries(apart).flatMap(([key, field]) =>
      isData(field) ? [] : [resolvedFilter(key, field, filterOptions(saidOf(field)) ?? {}, { texts, beside: apart })],
    ),
  ]
}
