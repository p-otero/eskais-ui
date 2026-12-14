import { FieldKind, FormStage, RelationDenied, RelationKind } from "../core/constants.ts"
import { childField } from "./child-field.ts"
import { keyRelation, type Relation, type Relations } from "./relations.ts"
import {
  columnKindOf,
  fieldHidden,
  fieldReadOnly,
  fieldsOfProperties,
  isGroup,
  moneyKind,
  optionsOfEnum,
  propertyAt,
} from "./resource-schema.ts"
import { isFunction } from "../core/guards.ts"
import { resolveMoney } from "../money/amount.ts"
import { valueAt } from "../services/memory-query.ts"
import type { ColumnDef, FieldDef, FieldGroup, ResolvedField } from "./resource-types.ts"
import { isListSchema, zodIntrospect, type Introspect, type SchemaProperty } from "./schema.ts"
import type { AnyResource, ResolvedRelation } from "./resource-types.ts"
import { resourceTexts, type ResourceTexts } from "./resource-texts.ts"
import type { Text } from "../i18n/locale.ts"

export const defined = new Set<AnyResource>()

/** Changing one of `resource`'s records refreshes their lists. */
export function dependentsOf(resource: { key: string }): { resource: AnyResource; relation: string }[] {
  const found: { resource: AnyResource; relation: string }[] = []
  for (const candidate of defined) {
    for (const [name, relation] of Object.entries(candidate.relations)) {
      if (relation.kind !== RelationKind.belongsTo && relation.kind !== RelationKind.manyToMany) continue
      if (relation.target().key === resource.key) found.push({ resource: candidate, relation: name })
    }
  }
  return found
}

export function relationOf(name: string, relation: Relation): ResolvedRelation | undefined {
  if (relation.kind === RelationKind.embeds) return undefined
  if (relation.kind === RelationKind.hasMany)
    return {
      name,
      kind: relation.kind,
      key: relation.foreignKey,
      target: relation.target,
      denied: RelationDenied.showId,
    }
  return {
    name,
    kind: relation.kind,
    key: relation.key,
    target: relation.target,
    denied: relation.denied ?? RelationDenied.showId,
    ...(relation.kind === RelationKind.belongsTo && relation.snapshot ? { snapshot: relation.snapshot } : {}),
  }
}

type RelationToolsContext = {
  relations: Relations
  properties: () => readonly SchemaProperty[]
  introspect: Introspect | undefined
  texts: ResourceTexts
}

const isIn = (stage: FormStage, declared: FieldDef<Record<string, unknown>> | undefined) =>
  declared?.only === undefined || declared.only === stage

export function relationTools<T>({ relations, properties, introspect, texts }: RelationToolsContext) {
  const ownLabel = (field: FieldDef<T>) => texts.text(field.label) ?? texts.field(field.key)
  function relationAt(key: string): { relation: ResolvedRelation; rest?: string } | undefined {
    const [head = "", ...rest] = key.split(".")
    const named = relations[head]
    const byName = named ? relationOf(head, named) : undefined
    if (byName) return { relation: byName, ...(rest.length > 0 ? { rest: rest.join(".") } : {}) }
    const byKey = rest.length === 0 ? keyRelation(relations, key) : undefined
    return byKey ? { relation: relationOf(byKey[0], byKey[1])! } : undefined
  }

  function baseField(field: FieldDef<T>, group?: FieldGroup<T>): ResolvedField<T> {
    const property = propertyAt(properties(), field.key)
    const readOnly = field.readOnly
    const hidden = field.hidden
    const description = texts.text(field.description) ?? texts.own(`descriptions.${field.key}`)
    const placeholder = texts.text(field.placeholder)
    const groupLabel = group
      ? (texts.text(group.label) ?? texts.own(`groups.${group.group}`) ?? group.group)
      : undefined
    const groupDescription = texts.text(group?.description)
    return {
      key: field.key,
      label: ownLabel(field) ?? texts.fallback(field.key, property?.title),
      kind: FieldKind.text,
      required: property?.required ?? false,
      multiple: false,
      readOnly: fieldReadOnly(readOnly, property?.readOnly === true),
      hidden: fieldHidden(hidden),
      colSpan: field.colSpan ?? 1,
      ...(field.total ? { total: field.total } : {}),
      ...(field.layout ? { layout: field.layout } : {}),
      ...(property?.type === undefined ? {} : { valueType: property.type }),
      ...(description === undefined ? {} : { description }),
      ...(placeholder === undefined ? {} : { placeholder }),
      ...(groupLabel === undefined
        ? {}
        : { group: groupLabel, ...(groupDescription === undefined ? {} : { groupDescription }) }),
    }
  }

  const declaredOf = (field: FieldDef<T>, key: string) => field.fields?.find((entry) => entry.key === key)

  function relationField(field: FieldDef<T>, stage: FormStage, group?: FieldGroup<T>): ResolvedField<T> | undefined {
    const named = relations[field.key]
    if (named?.kind === RelationKind.embeds) {
      const own = (introspect ?? zodIntrospect)(named.schema) ?? []
      const children = fieldsOfProperties(own).flatMap((child) => {
        const declared = declaredOf(field, child.key)
        if (!isIn(stage, declared)) return []
        const label = texts.fallback(child.key, propertyAt(own, child.key)?.title)
        const column = named.columns?.find((entry) => entry.key === child.key)
        return [childField({ child: { ...child, label }, declared, column, path: `${field.key}.${child.key}`, texts })]
      })
      const list = isListSchema(named.schema)
      return {
        ...baseField(field, group),
        kind: list ? FieldKind.rows : FieldKind.object,
        multiple: list,
        fields: children,
      }
    }
    const reached = relationAt(field.key)
    if (!reached || reached.rest !== undefined) return undefined
    const { relation } = reached
    const target = texts.related(relation.target())
    if (relation.kind === RelationKind.hasMany) {
      const childKeys = new Set(field.fields?.map((child) => child.key))
      const children = target
        .fields(FormStage.create)
        .filter((child) => child.key !== relation.key && (childKeys.size === 0 || childKeys.has(child.key)))
        .flatMap((child) => {
          const declared = declaredOf(field, child.key)
          return isIn(stage, declared)
            ? [childField({ child, declared, path: `${field.key}.${child.key}`, texts })]
            : []
        })
      return {
        ...baseField(field, group),
        label: ownLabel(field) ?? target.label(2),
        kind: FieldKind.rows,
        multiple: true,
        relation,
        fields: children,
      }
    }
    const declared = named?.kind === RelationKind.belongsTo ? named.create : undefined
    return {
      ...baseField({ ...field, key: relation.key }, group),
      label:
        ownLabel(field) ??
        texts.field(relation.key) ??
        propertyAt(properties(), relation.key)?.title ??
        target.label(relation.kind === RelationKind.manyToMany ? 2 : 1),
      kind: FieldKind.resource,
      multiple: relation.kind === RelationKind.manyToMany,
      resource: relation.target,
      relation,
      create: field.create ?? declared ?? true,
    }
  }

  return { relationAt, relationField }
}

/** What a resource declares about the money under `key`, its column's first. */
export function declaredMoney(
  options: {
    columns?: readonly ColumnDef<never, string>[] | undefined
    fields?: readonly (FieldDef<never> | FieldGroup<never>)[] | undefined
  },
  key: string,
) {
  const fields = (options.fields ?? []).flatMap((entry) => (isGroup(entry) ? entry.fields : [entry]))
  return [options.columns?.find((entry) => entry.key === key), fields.find((entry) => entry.key === key)]
}

function moneyThrough(related: AnyResource | undefined, name: string, rest: string | undefined) {
  if (!related || rest === undefined) return undefined
  const declared = declaredMoney(related.options, rest)
  const as = moneyKind(declared)
  if (as === undefined) return undefined
  const { currency, minorUnits } = resolveMoney(declared, undefined)
  return {
    as,
    ...(currency === undefined
      ? {}
      : { currency: isFunction(currency) ? (row: unknown) => currency(valueAt(row, name)) : currency }),
    ...(minorUnits === undefined ? {} : { minorUnits }),
  }
}

export function inheritedColumn(related: AnyResource | undefined, name: string, rest: string | undefined) {
  const declared = rest === undefined ? undefined : related?.options.columns?.find((entry) => entry.key === rest)
  const property = rest === undefined ? undefined : propertyAt(related?.properties() ?? [], rest)
  const labels = related && rest !== undefined ? valueLabelsIn(related.options, rest) : undefined
  const labelOf =
    related && rest !== undefined ? resourceTexts(related.key, related.locale).valueLabel(rest, labels) : undefined
  return {
    tones: declared?.tones,
    align: declared?.align,
    money: moneyThrough(related, name, rest),
    options: optionsOfEnum(property, labelOf),
    kind: (toned: boolean) => declared?.as ?? (property ? columnKindOf(property, toned) : undefined),
  }
}

export function valueLabelsIn(
  options: {
    fields?: readonly (FieldDef<never> | FieldGroup<never>)[]
    columns?: readonly { key: string; valueLabels?: Readonly<Record<string, Text>> }[]
  },
  key: string,
) {
  const declared = (options.fields ?? []).flatMap((entry) => (isGroup(entry) ? entry.fields : [entry]))
  return (
    declared.find((entry) => entry.key === key)?.valueLabels ??
    options.columns?.find((entry) => entry.key === key)?.valueLabels
  )
}
