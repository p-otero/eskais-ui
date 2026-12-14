import { ColumnKind, FieldKind, FilterKind, FormStage, JsonType, RelationKind, RowsMode } from "../core/constants.ts"
import { readable } from "../core/readable.ts"
import { isFunction, isString } from "../core/guards.ts"
import { isAction } from "../action/action.ts"
import { localeOr } from "../i18n/app-locale.ts"
import {
  columnKindOf,
  columnKindOfField,
  fieldHidden,
  fieldKindOf,
  fieldReadOnly,
  isGroup,
  kindOfValues,
  moneyKind,
  numberLimits,
  optionsOfEnum,
  propertyAt,
} from "./resource-schema.ts"
import { shownRecord } from "./amounts.ts"
import { declaredMoney, inheritedColumn, relationTools, valueLabelsIn } from "./resource-relations.ts"
import { declaresMoney, resolveMoney } from "../money/amount.ts"
import type { EmbeddedColumn, Relations } from "./relations.ts"
import { resolveDetail } from "./resolve-detail.ts"
import { resourceFormTexts } from "./resource-form-texts.ts"
import { optionsOfDefs, optionsOfValues } from "./resource-options.ts"
import type { ResourceTexts } from "./resource-texts.ts"
import type {
  ColumnDef,
  FieldDef,
  FieldGroup,
  ResolvedColumn,
  ResolvedField,
  ResolvedFilter,
  ResourceOptions,
} from "./resource-types.ts"
import { zodIntrospect, type SchemaProperty } from "./schema.ts"
import type { AnyValues } from "../values/values.ts"

type WordsContext<T, Id, F, Key extends string> = {
  options: ResourceOptions<T, Id, F, Key>
  properties: () => readonly SchemaProperty[]
  relations: Relations
  auditKeys: ReadonlySet<string>
  numericIds: SchemaProperty | undefined
  title: (row: T) => string
}

export function resourceWords<T, Id, F, Key extends string>({
  options,
  properties,
  relations,
  auditKeys,
  numericIds,
  title,
}: WordsContext<T, Id, F, Key>) {
  const declaredField = (key: string) =>
    (options.fields ?? [])
      .flatMap((entry) => (isGroup(entry) ? entry.fields : [entry]))
      .find((entry) => entry.key === key)

  function declaredKind(key: string) {
    const field = declaredField(key)
    if (field?.as !== undefined) return field.as
    const property = propertyAt(properties(), key)
    return property ? fieldKindOf(property) : undefined
  }

  const valueLabelsOf = (key: string) => valueLabelsIn(options, key)

  const declaredValues = (key: string): AnyValues | undefined =>
    options.columns?.find((entry) => entry.key === key)?.values ?? declaredField(key)?.values

  return function words(texts: ResourceTexts) {
    const { relationAt, relationField } = relationTools<T>({
      relations,
      properties,
      introspect: options.introspect,
      texts,
    })
    const declaredLabel = options.label
    const gender = isFunction(declaredLabel) ? texts.own("gender") : (declaredLabel?.gender ?? texts.own("gender"))
    const label = (count = 1) => {
      if (isFunction(declaredLabel)) return declaredLabel(count, localeOr(texts.locale).t)
      const own = count === 1 ? texts.text(declaredLabel?.one) : texts.text(declaredLabel?.other)
      return own ?? texts.own(count === 1 ? "one" : "other") ?? options.key
    }
    const createLabel = isFunction(declaredLabel)
      ? texts.own("create")
      : (texts.text(declaredLabel?.create) ?? texts.own("create"))
    const valueLabel = (key: string, labels = valueLabelsOf(key)) => texts.valueLabel(key, labels)
    const valueOptions = (key: string, values: AnyValues, labels = valueLabelsOf(key)) =>
      optionsOfValues(values, key, labels, texts)

    function columns(chosen?: readonly (string | ColumnDef<T>)[]): ResolvedColumn<T>[] {
      const declared: readonly ColumnDef<T>[] =
        options.columns ??
        properties()
          .filter(
            (property) =>
              property.type !== JsonType.object &&
              !(property.type === JsonType.array && property.items?.type === JsonType.object),
          )
          .filter((property) => property.key !== "id" || !numericIds)
          .map((property) => ({ key: property.key, ...(auditKeys.has(property.key) ? { hidden: true } : {}) }))
      const defs = chosen?.map((entry): ColumnDef<T> => {
        const given = isString(entry) ? { key: entry } : entry
        return { ...declared.find((column) => column.key === given.key), ...given }
      })
      return (defs ?? declared).map((column) => {
        const property = propertyAt(properties(), column.key)
        const sortField =
          column.sortable === true ? column.key : isString(column.sortable) ? column.sortable : undefined
        const values = column.values ?? declaredValues(column.key)
        const labels = column.valueLabels ?? valueLabelsOf(column.key)
        const enumOptions = values
          ? valueOptions(column.key, values, labels)
          : optionsOfEnum(property, valueLabel(column.key, labels))
        const field = declaredKind(column.key)
        const reached = relationAt(column.key)
        const target = reached?.relation.target()
        const related = target ? texts.related(target) : undefined
        const relatedLabel = reached
          ? reached.rest === undefined
            ? related?.label(reached.relation.kind === RelationKind.belongsTo ? 1 : 2)
            : `${related?.label(1) ?? reached.relation.name} · ${
                propertyAt(related?.properties() ?? [], reached.rest)?.title ?? readable(reached.rest)
              }`
          : undefined
        const sortable =
          reached === undefined || (reached.rest !== undefined && options.service.capabilities.relationSort === true)
        const inherited = inheritedColumn(related, reached?.relation.name ?? "", reached?.rest)
        const tones = column.tones ?? values?.tones ?? inherited.tones
        const empty = texts.text(column.empty)
        const inheritedKind = inherited.kind(tones !== undefined)
        const align = column.align ?? inherited.align
        const relatedOptions = inherited.options
        const moneySources = [column, ...declaredMoney(options, column.key), inherited.money]
        const ownLabel = texts.text(column.label) ?? texts.field(column.key) ?? relatedLabel
        return {
          key: column.key,
          label: ownLabel ?? texts.fallback(column.key, property?.title),
          kind:
            column.as ??
            moneyKind(moneySources) ??
            (reached
              ? (inheritedKind ?? ColumnKind.text)
              : values
                ? tones
                  ? ColumnKind.status
                  : ColumnKind.badge
                : property
                  ? columnKindOf(property, column.tones !== undefined)
                  : ColumnKind.text),
          hidden: column.hidden ?? false,
          ...(tones ? { tones } : {}),
          ...(empty === undefined ? {} : { empty }),
          ...(relatedOptions && !enumOptions ? { options: relatedOptions } : {}),
          ...(column.cell ? { cell: column.cell } : {}),
          ...(sortField === undefined || !sortable ? {} : { sortField }),
          ...(reached
            ? { relation: reached.relation, ...(reached.rest === undefined ? {} : { relationPath: reached.rest }) }
            : {}),
          ...(column.width === undefined ? {} : { width: column.width }),
          ...(align === undefined ? {} : { align }),
          ...(column.mobile === undefined ? {} : { mobile: column.mobile }),
          ...(enumOptions ? { options: enumOptions } : {}),
          ...(field === undefined ? {} : { field }),
          ...(column.requires === undefined ? {} : { requires: column.requires }),
          ...(column.link === true ? { link: true } : {}),
          ...(column.editable === true ? { editable: true } : {}),
          ...resolveMoney(moneySources, texts.locale?.currency),
        }
      })
    }

    function embeddedColumns(name: string): ResolvedColumn<unknown>[] {
      const relation = relations[name]
      if (relation?.kind !== RelationKind.embeds) return []
      const own = (options.introspect ?? zodIntrospect)(relation.schema) ?? []
      const declared = declaredField(name)?.fields
      const defs: readonly EmbeddedColumn[] =
        relation.columns ?? own.filter((property) => property.type !== JsonType.object).map(({ key }) => ({ key }))
      return defs.map((column) => {
        const path = `${name}.${column.key}`
        const property = propertyAt(own, column.key)
        const child = declared?.find((entry) => entry.key === column.key)
        const fieldKind = child?.as ?? (property ? fieldKindOf(property) : undefined)
        const values = column.values ?? child?.values
        const labels = column.valueLabels ?? child?.valueLabels
        const enumOptions = values
          ? valueOptions(path, values, labels)
          : optionsOfEnum(property, valueLabel(path, labels))
        const tones = column.tones ?? values?.tones
        const empty = texts.text(column.empty)
        const typed = property ? columnKindOf(property, tones !== undefined) : ColumnKind.text
        const ownLabel = texts.text(column.label) ?? texts.text(child?.label) ?? texts.field(path)
        return {
          key: column.key,
          label: ownLabel ?? texts.fallback(column.key, property?.title),
          kind:
            column.as ??
            columnKindOfField(child?.as) ??
            moneyKind([column, child]) ??
            (values ? (tones ? ColumnKind.status : ColumnKind.badge) : typed),
          hidden: column.hidden ?? false,
          ...(tones ? { tones } : {}),
          ...(empty === undefined ? {} : { empty }),
          ...(column.cell ? { cell: column.cell } : {}),
          ...(column.align === undefined ? {} : { align: column.align }),
          ...(enumOptions ? { options: enumOptions } : {}),
          ...(fieldKind === undefined ? {} : { field: fieldKind }),
          ...resolveMoney([column, child], texts.locale?.currency),
        }
      })
    }

    function resolveField(field: FieldDef<T>, stage: FormStage, group?: FieldGroup<T>): ResolvedField<T> {
      if (field.as === undefined || field.as === FieldKind.resource || field.as === FieldKind.rows) {
        const related = relationField(field, stage, group)
        if (related) return related
      }
      const property = propertyAt(properties(), field.key)
      const readOnly = field.readOnly
      const hidden = field.hidden
      const values = field.values ?? declaredValues(field.key)
      const labels = field.valueLabels ?? valueLabelsOf(field.key)
      const fieldOptions = isFunction(field.options)
        ? field.options
        : field.options
          ? optionsOfDefs(field.options, texts)
          : values
            ? valueOptions(field.key, values, labels)
            : (optionsOfEnum(property, valueLabel(field.key, labels)) ??
              optionsOfEnum(property?.items, valueLabel(field.key, labels)))
      const description =
        texts.text(field.description) ?? texts.own(`descriptions.${field.key}`) ?? property?.description
      const placeholder = texts.text(field.placeholder)
      const column = options.columns?.find((entry) => entry.key === field.key)
      const money = resolveMoney([field, column], texts.locale?.currency)
      const ownKind = field.as ?? (column?.as === ColumnKind.currency ? FieldKind.currency : moneyKind([field, column]))
      const isMoney = ownKind === FieldKind.currency || money.minorUnits === true
      const groupLabel = group
        ? (texts.text(group.label) ?? texts.own(`groups.${group.group}`) ?? group.group)
        : undefined
      const groupDescription = texts.text(group?.description)
      return {
        key: field.key,
        label: texts.text(field.label) ?? texts.field(field.key) ?? texts.fallback(field.key, property?.title),
        kind:
          ownKind ??
          (field.resource
            ? FieldKind.resource
            : field.upload
              ? FieldKind.file
              : values
                ? kindOfValues(values)
                : fieldKindOf(property)),
        required: property?.required ?? false,
        multiple: field.multiple ?? property?.type === JsonType.array,
        ...(field.upload ? { upload: field.upload } : {}),
        ...(field.altField === undefined ? {} : { altField: field.altField }),
        readOnly: fieldReadOnly(readOnly, property?.readOnly === true),
        hidden: fieldHidden(hidden),
        colSpan: field.colSpan ?? 1,
        ...(description === undefined ? {} : { description }),
        ...(placeholder === undefined ? {} : { placeholder }),
        ...(field.resource ? { resource: field.resource } : {}),
        ...(field.create === undefined ? {} : { create: field.create }),
        ...(isMoney ? money : {}),
        ...(fieldOptions ? { options: fieldOptions } : {}),
        ...(field.render ? { render: field.render } : {}),
        ...(field.total ? { total: field.total } : {}),
        ...(field.layout ? { layout: field.layout } : {}),
        ...(field.transient === true ? { transient: true } : {}),
        ...(field.validate ? { validate: field.validate } : {}),
        ...(field.series ? { series: field.series } : {}),
        ...numberLimits(property),
        ...(property?.type === undefined ? {} : { valueType: property.type }),
        ...(property?.items?.type === undefined ? {} : { itemType: property.items.type }),
        ...(groupLabel === undefined
          ? {}
          : { group: groupLabel, ...(groupDescription === undefined ? {} : { groupDescription }) }),
      }
    }

    function fields(stage: FormStage): ResolvedField<T>[] {
      const declared: readonly (FieldDef<T> | FieldGroup<T>)[] =
        options.fields ??
        properties()
          .filter(
            (property) =>
              property.key !== "id" &&
              !auditKeys.has(property.key) &&
              property.type !== JsonType.object &&
              !(property.type === JsonType.array && property.items?.type === JsonType.object),
          )
          .map((property): FieldDef<T> => ({ key: property.key }))
          .concat(
            Object.entries(relations).flatMap(([name, relation]): FieldDef<T>[] =>
              relation.kind === RelationKind.embeds ||
              (relation.kind === RelationKind.hasMany && relation.mode === RowsMode.inline)
                ? [{ key: name }]
                : [],
            ),
          )
      const required = (field: FieldDef<T>, resolved: ResolvedField<T>): ResolvedField<T> =>
        field.requires === undefined ? resolved : { ...resolved, requires: field.requires }
      const flat = declared.flatMap((entry) =>
        isGroup(entry)
          ? entry.fields.map((field) => required(field, resolveField(field, stage, entry)))
          : [required(entry, resolveField(entry, stage))],
      )
      const only = new Map<string, FormStage | undefined>(
        declared.flatMap((entry) => (isGroup(entry) ? entry.fields : [entry])).map((field) => [field.key, field.only]),
      )
      return flat.filter((field) => {
        const wanted = only.get(field.key)
        if (wanted !== undefined && wanted !== stage) return false
        return !(stage === FormStage.create && propertyAt(properties(), field.key)?.readOnly === true)
      })
    }

    function filters(): ResolvedFilter[] {
      return (options.filters ?? []).map((filter): ResolvedFilter => {
        const reached = relationAt(filter.key)
        const ownLabel = texts.text(filter.label) ?? texts.field(filter.key)
        const allLabel = texts.text(filter.allLabel)
        const choices = {
          ...(filter.tokens
            ? {
                tokens: optionsOfDefs(filter.tokens, texts),
              }
            : {}),
          ...(allLabel === undefined ? {} : { allLabel }),
        }
        if (reached && reached.rest === undefined && reached.relation.kind !== RelationKind.hasMany) {
          const target = texts.related(reached.relation.target())
          return {
            key: reached.relation.key,
            label: ownLabel ?? target.label(1),
            kind: FilterKind.resource,
            resource: reached.relation.target,
            ...choices,
            ...(filter.default === undefined ? {} : { default: filter.default }),
          }
        }
        const property = propertyAt(properties(), filter.key)
        const moneySources = [filter, ...declaredMoney(options, filter.key)]
        const money = moneySources.some(declaresMoney) ? resolveMoney(moneySources, texts.locale?.currency) : {}
        const values = filter.values ?? declaredValues(filter.key)
        const kind =
          filter.as ??
          (filter.resource
            ? FilterKind.resource
            : money.minorUnits
              ? FilterKind.numberRange
              : property?.enum || values
                ? FilterKind.select
                : property?.type === JsonType.boolean
                  ? FilterKind.boolean
                  : FilterKind.search)
        const filterOptions = filter.options
          ? optionsOfDefs(filter.options, texts)
          : values
            ? valueOptions(filter.key, values)
            : optionsOfEnum(property, valueLabel(filter.key))
        return {
          key: filter.key,
          label: ownLabel ?? texts.fallback(filter.key, property?.title),
          kind,
          ...(filterOptions ? { options: filterOptions } : {}),
          ...(filter.resource ? { resource: filter.resource } : {}),
          ...choices,
          ...(filter.default === undefined ? {} : { default: filter.default }),
          ...money,
        }
      })
    }

    const actions = () => {
      const declared = isFunction(options.actions) ? options.actions() : (options.actions ?? [])
      return declared.map((entry) => (isAction(entry) ? entry.in(texts.locale) : entry))
    }

    const fieldLabel = (path: string) => texts.field(path) ?? texts.shared(path, propertyAt(properties(), path)?.title)

    const amounts = { fields, columns, embeddedColumns, relations }
    const { submitLabel, successText } = resourceFormTexts(options.form, texts, title, (row) =>
      shownRecord(amounts, row),
    )

    return {
      gender,
      label,
      createLabel,
      submitLabel,
      successText,
      columns,
      embeddedColumns,
      fields,
      filters,
      detail: resolveDetail(options.detail ?? {}, texts),
      actions,
      fieldLabel,
    }
  }
}
