import { FormStage, type ResourceAction } from "../core/constants.ts"
import type { AnyService } from "../core/contracts.ts"
import { isFunction, isString } from "../core/guards.ts"
import { readable, singular } from "../core/readable.ts"
import { resolveText, type Text } from "../i18n/locale.ts"
import type { CanAnswer } from "../permissions/permissions.ts"
import type { DefineOptions } from "../resource/define-options.ts"
import type { HasMany } from "../resource/relations.ts"
import type { Defined } from "../resource/resource.ts"
import { resourcePlace } from "../resource/resource-place.ts"
import type { ResourceCanContext, ResourceOptions } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import { definedWords, type DefinedFields } from "./defined-words.ts"
import { columnKindIn } from "./field-column.ts"
import { FieldType, Stage } from "./field-constants.ts"
import { relationsOf } from "./field-relations.ts"
import { rulesOf } from "./field-rules.ts"
import { bodySchema, recordSchema, valueSchema } from "./field-schema.ts"
import { filterOptions, holdsList, isData, isListed, saidOf, valuesIn, type FieldSaid } from "./field-said.ts"
import { labelOf, wordsAt, type FieldTexts } from "./field-words.ts"
import type { Definition } from "./field-types.ts"
import type { AnyField, Fields } from "./field.ts"

type Row = Record<string, unknown>
type Given = Omit<
  DefineOptions<
    Fields,
    Fields,
    Row,
    unknown,
    Row,
    string,
    AnyService,
    Readonly<Row>,
    NonNullable<ResourceOptions<Row, unknown, Row>["actions"]>
  >,
  "computed"
> & {
  readonly computed?: Readonly<Record<string, ((row: Row) => unknown) | undefined>>
  readonly schema?: StandardSchema<unknown, Row>
  readonly id?: string | ((row: Row) => unknown)
}

function canOf(can: NonNullable<Given["can"]>) {
  const byVerb: Partial<Record<ResourceAction, CanAnswer | ((context: ResourceCanContext<Row>) => CanAnswer)>> = can
  return (context: ResourceCanContext<Row>): CanAnswer => {
    const answer = byVerb[context.verb]
    return isFunction(answer) ? answer(context) : answer
  }
}

function serverNameToSortBy(key: string, field: AnyField | undefined): string {
  const { sortable } = field === undefined ? {} : saidOf(field)
  return isString(sortable) ? sortable : key
}

function columnOptionForReadersByKey(
  key: string,
  field: AnyField,
  textsIn: (locale: FieldTexts["locale"]) => FieldTexts,
) {
  const values = valuesIn(saidOf(field))
  const def = {
    key,
    label: ((_t, locale) => labelOf(textsIn(locale), key, field)) satisfies Text,
    as: columnKindIn(field),
    ...(values === undefined ? {} : { values }),
  }
  const money = rulesOf(field.type)?.money
  return money === undefined ? def : money(def, saidOf(field), textsIn(undefined).key(`fields.${key}`))
}

const unshown = (field: AnyField, said: Pick<FieldSaid, "can"> = {}): AnyField => ({
  ...field,
  type: FieldType.data,
  // Spec: a filter by a list is by one of its entries, which the list's own check would refuse.
  options: {
    ...(holdsList(field) ? {} : { schema: valueSchema(field) }),
    readOnly: true,
    column: false,
    form: false,
    ...said,
  },
})

/**
 * Spec: a filter with no label is one an address or the app's code gives, never a person: `customer_id: number()`. A
 * relation is worded by its resource, and one that says how it filters has a control to say it of.
 */
function filterApart(field: AnyField): AnyField {
  const said = saidOf(field)
  const hasControl = said.label !== undefined || filterOptions(said) !== undefined || field.type === FieldType.relation
  return isData(field) || hasControl ? field : unshown(field, said.can === undefined ? {} : { can: said.can })
}

/**
 * Spec: the record's id (`id`, or the field `id: "code"` names) names it in its address and to an agent. Under that
 * key a field function is read and never written unless it says `readOnly: false`, and it's shown only where it says a
 * column or a label. One that says nothing else is `data` of its own type, as `data(z.number())` was; a filter or a
 * sort keeps it a field, which the record's page still leaves out.
 */
function idOf(fields: Fields, key: string): { fields: Fields; offRecord: readonly string[] } {
  const id = fields[key]
  if (id === undefined || isData(id)) return { fields, offRecord: [] }
  const { column, label, readOnly, filter, sortable } = saidOf(id)
  if (readOnly === false) return { fields, offRecord: [] }
  const isShown = column !== false && (column !== undefined || label !== undefined)
  if (!isShown && filter === undefined && sortable === undefined)
    return { fields: { ...fields, [key]: unshown(id) }, offRecord: [] }
  const read = { ...saidOf(id), readOnly: true, form: false, ...(isShown ? {} : { column: false }) }
  return { fields: { ...fields, [key]: { ...id, options: read } }, offRecord: isShown ? [] : [key] }
}

/** A definition's fields as the engine takes them: the options of its resource, and what resolves its words. */
export function declaredFrom(
  key: string,
  given: Given,
): { options: ResourceOptions<Row, unknown, Row>; definition: Definition; made: Defined<Row> } {
  const {
    one = singular(readable(key)),
    other = readable(key),
    fields: declared,
    computed = {},
    filters: declaredFilters = {},
    can,
    submit,
    related,
    hidden,
    locked,
    groups,
    detail,
    ...rest
  } = given
  const { fields, offRecord } = idOf(declared, isString(given.id) ? given.id : "id")
  const filters = Object.fromEntries(Object.entries(declaredFilters).map(([name, field]) => [name, filterApart(field)]))
  const place = resourcePlace(key)
  const textsIn = (locale: FieldTexts["locale"]): FieldTexts => ({ locale, ...place })
  const worded =
    (path: string, text: Text): Text =>
    (_t, locale) =>
      wordsAt(textsIn(locale), path, text) ?? key
  const defined: DefinedFields<Row> = {
    fields,
    offRecord,
    computed,
    filterFields: filters,
    hidden: hidden ?? {},
    locked: locked ?? {},
    groups: groups ?? [],
    relationSort: given.service.capabilities.relationSort === true,
    states: rest.states,
  }
  const inline = Object.fromEntries(
    Object.entries(related ?? {}).map(([name, relation]): [string, HasMany] => [
      name,
      relation.label === undefined ? relation : { ...relation, label: worded(`fields.${name}`, relation.label) },
    ]),
  )
  const options = {
    ...rest,
    key,
    label: { one: worded("one", one), other: worded("other", other) },
    ...(rest.defaultSort === undefined
      ? {}
      : {
          defaultSort: rest.defaultSort.map(({ field, direction }) => ({
            field: serverNameToSortBy(field, fields[field]),
            direction,
          })),
        }),
    schema: given.schema ?? recordSchema(fields),
    createSchema: bodySchema(fields, Stage.create, hidden),
    updateSchema: bodySchema(fields, Stage.update, hidden),
    columns: Object.entries(fields)
      .filter(([, field]) => isListed(field))
      .map(([name, field]) => columnOptionForReadersByKey(name, field, textsIn)),
    relations: { ...relationsOf(fields), ...inline },
    ...(can === undefined ? {} : { can: canOf(can) }),
    ...(detail === undefined
      ? {}
      : {
          detail: {
            ...detail,
            tabs: (detail.tabs ?? []).map((tab) =>
              tab.label === undefined ? tab : { ...tab, label: worded(`tabs.${tab.id}`, tab.label) },
            ),
            sections: (detail.sections ?? []).map((section) =>
              section.title === undefined
                ? section
                : { ...section, title: worded(`sections.${section.id}`, section.title) },
            ),
          },
        }),
    ...(submit === undefined
      ? {}
      : {
          form: {
            submit: {
              ...(submit.create === undefined ? {} : { [FormStage.create]: worded("submit.create", submit.create) }),
              ...(submit.update === undefined ? {} : { [FormStage.edit]: worded("submit.edit", submit.update) }),
            },
          },
        }),
  }
  const source = () => ({
    one: resolveText(one) ?? key,
    other: resolveText(other) ?? key,
    fields: Object.fromEntries(
      [...Object.entries(fields), ...Object.entries(filters)].flatMap(([name, field]) =>
        isData(field) ? [] : [[name, resolveText(saidOf(field).label) ?? name]],
      ),
    ),
  })
  return {
    options,
    definition: { fields, filterFields: filters },
    made: { words: (texts: FieldTexts) => definedWords(defined, texts), source, given },
  }
}

export type { Given as GivenDefinition }
