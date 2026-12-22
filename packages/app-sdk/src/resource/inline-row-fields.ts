import { FieldKind, FormStage, RelationDenied, RelationKind, RowsMode } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import { Stage } from "../field/field-constants.ts"
import { assertCurrencyPaths } from "../field/currency-paths.ts"
import { withChildRules } from "../field/field-child-rules.ts"
import { resolvedFields } from "../field/field-form.ts"
import type { Fields } from "../field/field.ts"
import type { FieldTexts } from "../field/field-words.ts"
import type { HasMany, Relations } from "./relations.ts"
import type { ResourceTexts } from "./resource-texts.ts"
import type { ResolvedField } from "./resource-types.ts"

type Child = ResolvedField<Record<string, unknown>>

const never = () => false

function withParentsWords(child: Child, path: string, texts: ResourceTexts): Child {
  const { options } = child
  const description = texts.own(`descriptions.${path}`)
  const labelOf = texts.valueLabel(path)
  return {
    ...child,
    label: texts.field(path) ?? child.label,
    ...(description === undefined ? {} : { description }),
    ...(options === undefined || isFunction(options)
      ? {}
      : { options: options.map(({ value, label }) => ({ value, label: labelOf(value) ?? label })) }),
  }
}

function rowFields(key: string, relation: HasMany, target: ReturnType<HasMany["target"]>, words: InlineWords): Child[] {
  const { texts, fieldTexts } = words
  if (relation.fields !== undefined) return resolvedFields(relation.fields, Stage.create, fieldTexts, key)
  return target
    .formFields(FormStage.create)
    .filter((child) => child.key !== relation.foreignKey)
    .map((child) => withParentsWords(child, `${key}.${child.key}`, texts))
}

/** The words of the record's form, and its own fields, whose currency a row's amount can take. */
export type InlineWords = { texts: ResourceTexts; fieldTexts: FieldTexts; fields: Fields }

/** The records of each inline `hasMany`, as fields of the form that edits them. */
export function inlineRows<T>(relations: Relations, words: InlineWords): ResolvedField<T>[] {
  const { texts } = words
  return Object.entries(relations).flatMap(([key, relation]): ResolvedField<T>[] => {
    if (relation.kind !== RelationKind.hasMany || relation.mode !== RowsMode.inline) return []
    if (relation.fields !== undefined) assertCurrencyPaths(key, relation.fields, relation.target().fields, words.fields)
    const target = texts.related(relation.target())
    const description = texts.own(`descriptions.${key}`)
    return [
      {
        key,
        label: texts.field(key) ?? texts.text(relation.label) ?? target.label(2),
        kind: FieldKind.rows,
        required: false,
        multiple: true,
        readOnly: never,
        hidden: never,
        colSpan: 1,
        relation: {
          name: key,
          kind: relation.kind,
          key: relation.foreignKey,
          target: relation.target,
          denied: RelationDenied.showId,
        },
        ...(description === undefined ? {} : { description }),
        fields: withChildRules(rowFields(key, relation, target, words), relation),
      },
    ]
  })
}
