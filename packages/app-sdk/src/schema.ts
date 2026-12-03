import { JsonType } from "./constants.ts"
import { isFunction, isNumber, isRecord, isString, isText, valuesOf } from "./guards.ts"

/** Standard Schema v1, structurally (https://standardschema.dev): Zod 4, Valibot 1, ArkType 2, Effect Schema. */
export type StandardSchema<Input = unknown, Output = Input> = {
  readonly "~standard": {
    readonly version: 1
    readonly vendor: string
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>
    readonly types?: { readonly input: Input; readonly output: Output } | undefined
  }
}

export type StandardIssue = {
  readonly message: string
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined
}

export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] }

export type InferOutput<Schema> = Schema extends StandardSchema<unknown, infer Output> ? Output : never

/** One property of an object schema, read from its JSON Schema. */
export type SchemaProperty = {
  key: string
  type?: JsonType
  format?: string
  enum?: readonly string[]
  title?: string
  description?: string
  required: boolean
  readOnly: boolean
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  pattern?: string
  /** For an array: its items. */
  items?: SchemaProperty
  /** For an object: its properties. */
  properties?: readonly SchemaProperty[]
}

/** Reads an object schema's properties, or `undefined` when it can't. */
export type Introspect = (schema: unknown) => readonly SchemaProperty[] | undefined

const jsonTypes = valuesOf(JsonType)

function typeOf(node: Record<string, unknown>): JsonType | undefined {
  const raw = node.type
  const list = Array.isArray(raw) ? raw : [raw]
  return jsonTypes.find((type) => type !== JsonType.null && list.includes(type))
}

function unwrap(node: unknown): Record<string, unknown> | undefined {
  if (!isRecord(node)) return undefined
  for (const key of ["anyOf", "oneOf", "allOf"]) {
    const list = node[key]
    if (!Array.isArray(list)) continue
    const meaningful = list.filter((entry) => !(isRecord(entry) && entry.type === JsonType.null))
    if (meaningful.length === 1) return { ...unwrap(meaningful[0]), ...withoutCombinators(node) }
  }
  return node
}

function withoutCombinators(node: Record<string, unknown>) {
  const { anyOf: _anyOf, oneOf: _oneOf, allOf: _allOf, ...rest } = node
  return rest
}

function propertyOf(key: string, raw: unknown, required: boolean): SchemaProperty {
  const node = unwrap(raw) ?? {}
  const type = typeOf(node)
  const enumValues = Array.isArray(node.enum) ? node.enum.filter(isString) : undefined
  const items = node.items === undefined ? undefined : propertyOf("", node.items, true)
  const properties = type === JsonType.object ? propertiesOf(node) : undefined
  return {
    key,
    required,
    readOnly: node.readOnly === true,
    ...(type ? { type } : {}),
    ...(isText(node.format) ? { format: node.format } : {}),
    ...(enumValues && enumValues.length > 0 ? { enum: enumValues } : {}),
    ...(isText(node.title) ? { title: node.title } : {}),
    ...(isText(node.description) ? { description: node.description } : {}),
    ...(isNumber(node.minLength) ? { minLength: node.minLength } : {}),
    ...(isNumber(node.maxLength) ? { maxLength: node.maxLength } : {}),
    ...(isNumber(node.minimum) ? { minimum: node.minimum } : {}),
    ...(isNumber(node.maximum) ? { maximum: node.maximum } : {}),
    ...(isText(node.pattern) ? { pattern: node.pattern } : {}),
    ...(items ? { items } : {}),
    ...(properties ? { properties } : {}),
  }
}

function propertiesOf(node: Record<string, unknown>): SchemaProperty[] | undefined {
  if (!isRecord(node.properties)) return undefined
  const required = new Set(Array.isArray(node.required) ? node.required.filter(isString) : [])
  return Object.entries(node.properties).map(([key, value]) => propertyOf(key, value, required.has(key)))
}

/** An object JSON Schema's properties. */
export function jsonSchemaProperties(jsonSchema: unknown): SchemaProperty[] | undefined {
  const node = unwrap(jsonSchema)
  return node ? propertiesOf(node) : undefined
}

function zodJsonSchema(schema: unknown): unknown {
  if (!isRecord(schema)) return undefined
  const method = schema.toJSONSchema
  if (isFunction(method)) {
    const call: unknown = Reflect.apply(method, schema, [{ io: "input", unrepresentable: "any" }])
    return call
  }
  const standard = schema["~standard"]
  if (isRecord(standard) && isRecord(standard.jsonSchema) && isFunction(standard.jsonSchema.input)) {
    const call: unknown = Reflect.apply(standard.jsonSchema.input, standard.jsonSchema, [{ target: "draft-2020-12" }])
    return call
  }
  return undefined
}

/**
 * Reads a Zod 4 schema through its own JSON Schema (`schema.toJSONSchema()`), or any schema that implements Standard
 * JSON Schema. A schema it can't read still validates; only the deduced columns and fields need declaring by hand.
 */
export const zodIntrospect: Introspect = (schema) => {
  try {
    return jsonSchemaProperties(zodJsonSchema(schema))
  } catch {
    return undefined
  }
}

export function isStandardSchema(value: unknown): value is StandardSchema {
  return isRecord(value) && isRecord(value["~standard"]) && isFunction(value["~standard"].validate)
}

function pathKey(segment: PropertyKey | { readonly key: PropertyKey }) {
  return String(isRecord(segment) ? segment.key : segment)
}

/** An issue's path as a dotted string: `country.name`, `tags.0`. */
export function issuePath(issue: StandardIssue) {
  return (issue.path ?? []).map(pathKey).join(".")
}

/** Validates with any Standard Schema. */
export async function validate<Output>(
  schema: StandardSchema<unknown, Output>,
  value: unknown,
): Promise<StandardResult<Output>> {
  return schema["~standard"].validate(value)
}

export function isValidationFailure<Output>(
  result: StandardResult<Output>,
): result is { readonly issues: readonly StandardIssue[] } {
  return result.issues !== undefined
}
