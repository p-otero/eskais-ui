import { PageStyle } from "../codec/query-codec.ts"
import { ExportFormat, FilterKind, JsonType, PagePositionKind, RelationKind, SortDirection } from "../core/constants.ts"
import { isBoolean, isNumber, isRecord, isString, valuesOf } from "../core/guards.ts"
import { exportParams } from "../export/export-body.ts"
import { jsonOf } from "../field/field-json.ts"
import type { AnyField } from "../field/field.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { RestWire } from "../services/rest-wire.ts"
import { json, queryParam, ref, text } from "./builder.ts"
import type { JsonSchema } from "./json-schema.ts"
import { integer } from "./store-schemas.ts"
import { OpenApiParameterIn, type OpenApiParameter } from "./types.ts"

type FilterField = { key: string; sample: unknown; schema: JsonSchema }

const word = "value"

const samples: Readonly<Record<FilterKind, unknown>> = {
  [FilterKind.select]: word,
  [FilterKind.multiSelect]: [word],
  [FilterKind.resource]: word,
  [FilterKind.search]: word,
  [FilterKind.boolean]: true,
  [FilterKind.checkbox]: true,
  [FilterKind.dateRange]: { from: "2026-01-01", to: "2026-01-31" },
  [FilterKind.numberRange]: { min: 0, max: 1 },
}

function typeOfKey(resource: AnyResource, key: string): JsonSchema {
  const property = resource.properties().find((one) => one.key === key)
  // Spec: a value nothing describes is any value, never a text by default.
  if (property !== undefined && property.type === undefined) return {}
  const type =
    property?.type === JsonType.integer || property?.type === JsonType.number ? property.type : JsonType.string
  return { type }
}

function filterJson(filter: AnyField): JsonSchema {
  const { readOnly: _readOnly, ...schema } = jsonOf(filter, undefined)
  return schema
}

function filterFields(resource: AnyResource): FilterField[] {
  const declared = resource.filters().map((filter): FilterField => {
    const options = [...(filter.tokens ?? []), ...(filter.options ?? [])].map((option) => option.value)
    const one: JsonSchema = options.length === 0 ? typeOfKey(resource, filter.key) : { ...text, enum: options }
    const sample = samples[filter.kind]
    return { key: filter.key, sample, schema: Array.isArray(sample) ? { type: JsonType.array, items: one } : one }
  })
  const related = Object.values(resource.relations).flatMap((relation) =>
    relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany ? [relation.key] : [],
  )
  const apart = resource.filterFields
  const keys = [...related, ...Object.keys(apart), ...(resource.scope ? [resource.scope.key] : [])]
  return [
    ...declared,
    ...[...new Set(keys)]
      .filter((key) => !declared.some((field) => field.key === key))
      .map((key) => ({
        key,
        sample: word,
        schema: apart[key] === undefined ? typeOfKey(resource, key) : filterJson(apart[key]),
      })),
  ]
}

function schemaOfValue(value: unknown, field: FilterField): JsonSchema {
  if (value === field.sample) return isBoolean(value) ? { type: JsonType.boolean } : field.schema
  if (Array.isArray(value)) return { type: JsonType.array, items: text }
  if (isNumber(value)) return { type: JsonType.number }
  if (isBoolean(value)) return { type: JsonType.boolean }
  return text
}

const objectOf = (value: Record<string, unknown>): JsonSchema => ({
  type: JsonType.object,
  properties: Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, { type: isNumber(entry) ? JsonType.number : JsonType.string }]),
  ),
})

function writtenAs(field: FilterField, wire: RestWire | undefined): OpenApiParameter[] {
  const options = wire?.options
  const filter: unknown = { [field.key]: field.sample }
  let written: Record<string, unknown> = { [field.key]: field.sample }
  if (options?.filterParams) {
    try {
      written = options.filterParams(filter)
    } catch {
      return []
    }
  }
  const codec = options?.query
  return Object.entries(written).flatMap(([name, value]): OpenApiParameter[] => {
    if (value === undefined || value === null || value === "") return []
    if (codec) {
      const values = codec.encodeValue(name, value)
      const schema = values.length === 1 && isString(value) ? schemaOfValue(value, field) : text
      return [
        queryParam(
          codec.paramName(name),
          values.length > 1 ? { type: JsonType.array, items: text } : schema,
          isRecord(value) || Array.isArray(value) ? `As \`${values.join("&")}\`.` : undefined,
        ),
      ]
    }
    if (isRecord(value)) return [{ name, in: OpenApiParameterIn.query, content: json(objectOf(value)) }]
    return [queryParam(name, schemaOfValue(value, field))]
  })
}

/** The filters as the service writes them, and the search. */
export function filterParams(resource: AnyResource, wire: RestWire | undefined): OpenApiParameter[] {
  const search = wire?.options.query?.names.search ?? wire?.options.params?.search ?? "q"
  return [
    ...filterFields(resource).flatMap((field) => writtenAs(field, wire)),
    ...(resource.searchable ? [queryParam(search, text, "The text a person searches.")] : []),
  ]
}

function sortParams(wire: RestWire | undefined): OpenApiParameter[] {
  const options = wire?.options
  const codec = options?.query
  const two = [
    { field: "name", direction: SortDirection.asc },
    { field: "createdAt", direction: SortDirection.desc },
  ]
  if (codec) {
    const written = codec.encodeSortParams(two)
    return [...new Set(written.keys())].map((name) =>
      queryParam(name, text, `By name, then newest first: \`${decodeURIComponent(written.toString())}\`.`),
    )
  }
  const words = two.map((spec) => options?.sortStyle?.(spec.field, spec.direction) ?? `${spec.field},${spec.direction}`)
  return [
    queryParam(
      options?.params?.sort ?? "sort",
      { type: JsonType.array, items: text },
      `Once per field, in order: ${words.map((one) => `\`${one}\``).join(", then ")}.`,
    ),
  ]
}

function pageParams(wire: RestWire | undefined): OpenApiParameter[] {
  const options = wire?.options
  const names = options?.params
  const codec = options?.query
  const size = queryParam(
    codec?.names.size ?? names?.size ?? "size",
    { ...integer, minimum: 1, ...(options?.maxPageSize === undefined ? {} : { maximum: options.maxPageSize }) },
    "The most rows to answer.",
  )
  if (options?.position === PagePositionKind.cursor)
    return [
      queryParam(names?.cursor ?? "cursor", text, "The last page's `nextCursor`; none for the first page."),
      queryParam(names?.before ?? "before", text, "A page's `prevCursor`, to read back."),
      size,
    ]
  const offset = codec?.options.page?.style === PageStyle.offset
  const first = codec ? Number(codec.encodePage(1)) : (options?.pageBase ?? 1)
  const name = codec?.names.page ?? names?.page ?? "page"
  return [
    queryParam(
      name,
      { ...integer, minimum: first },
      offset ? "The rows to skip." : `The first page is ${String(first)}.`,
    ),
    size,
  ]
}

function includeParams(resource: AnyResource, wire: RestWire | undefined): OpenApiParameter[] {
  const relations = Object.entries(resource.relations)
    .filter(([, relation]) => relation.kind !== RelationKind.embeds)
    .map(([name]) => name)
  if (relations.length === 0 || wire?.options.includeParams === false) return []
  const write = wire?.options.includeParams
  const written = write ? write(relations) : { [wire?.options.params?.include ?? "include"]: relations.join(",") }
  return Object.entries(written).map(([name, value]) => ({
    ...queryParam(name, text, "The related records to embed, if the backend can; the client reads the rest by id."),
    example: value,
  }))
}

const exporting = [
  queryParam(
    exportParams.format,
    { ...text, enum: valuesOf(ExportFormat) },
    "Every row that matches, as a file, instead of a page. Only for `defineExport({ server: true })`.",
  ),
  queryParam(exportParams.columns, text, "The file's columns in their order, joined by commas."),
]

const aggregating: OpenApiParameter = {
  name: "aggregate",
  in: OpenApiParameterIn.query,
  description: "One figure over every row that matches, instead of a page.",
  content: json(ref("AggregateSpec")),
}

export function idsParam(wire: RestWire | undefined): OpenApiParameter {
  const batch = wire?.options.batch
  const size = isRecord(batch) ? batch.size : undefined
  return queryParam(
    isRecord(batch) ? (batch.param ?? "ids") : "ids",
    { type: JsonType.array, items: text, ...(size === undefined ? {} : { maxItems: size }) },
    "These records instead of a page, for a list's related records.",
  )
}

export function listParams(resource: AnyResource, wire: RestWire | undefined): OpenApiParameter[] {
  return [
    ...filterParams(resource, wire),
    ...sortParams(wire),
    ...pageParams(wire),
    ...includeParams(resource, wire),
    ...exporting,
    ...(wire?.options.aggregate === true ? [aggregating] : []),
  ]
}
