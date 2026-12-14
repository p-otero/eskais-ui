import { JsonType } from "../core/constants.ts"
import { isFunction, isNumber, isObject, isRecord, isString, isText, valuesOf } from "../core/guards.ts"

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
  multipleOf?: number
  pattern?: string
  items?: SchemaProperty
  properties?: readonly SchemaProperty[]
}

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
    ...(isNumber(node.multipleOf) ? { multipleOf: node.multipleOf } : {}),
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

export function jsonSchemaProperties(jsonSchema: unknown): SchemaProperty[] | undefined {
  const node = unwrap(jsonSchema)
  if (node && typeOf(node) === JsonType.array) {
    const items = unwrap(node.items)
    return items ? propertiesOf(items) : undefined
  }
  return node ? propertiesOf(node) : undefined
}

export function isListSchema(schema: unknown): boolean {
  try {
    const node = unwrap(jsonSchemaOf(schema))
    return node !== undefined && typeOf(node) === JsonType.array
  } catch {
    return false
  }
}

function memberOf(value: unknown, key: string): unknown {
  if (!isObject(value) && !isFunction(value)) return undefined
  const member: unknown = Reflect.get(value, key)
  return member
}

export const SchemaIo = { input: "input", output: "output" } as const
export type SchemaIo = (typeof SchemaIo)[keyof typeof SchemaIo]

/**
 * The schema as JSON Schema (draft 2020-12): Zod 4's `toJSONSchema()`, else Standard JSON Schema's
 * `~standard.jsonSchema` (Valibot, ArkType, Effect Schema…). `undefined` for a schema that offers neither; it throws
 * what the library throws for a type JSON Schema can't hold.
 */
export function jsonSchemaOf(schema: unknown, io: SchemaIo = SchemaIo.input): unknown {
  const method = memberOf(schema, "toJSONSchema")
  if (isFunction(method)) {
    const call: unknown = Reflect.apply(method, schema, [{ io, unrepresentable: "any" }])
    return call
  }
  const json = memberOf(memberOf(schema, "~standard"), "jsonSchema")
  const converter = memberOf(json, io)
  if (isFunction(converter)) {
    const call: unknown = Reflect.apply(converter, json, [{ target: "draft-2020-12" }])
    return call
  }
  return undefined
}

/**
 * Through `schema.toJSONSchema()`, or Standard JSON Schema. A schema it can't read still validates; only deduced
 * columns and fields need declaring.
 */
export const zodIntrospect: Introspect = (schema) => {
  try {
    return jsonSchemaProperties(jsonSchemaOf(schema))
  } catch {
    return undefined
  }
}

export function isStandardSchema(value: unknown): value is StandardSchema {
  return isFunction(memberOf(memberOf(value, "~standard"), "validate"))
}

function pathKey(segment: PropertyKey | { readonly key: PropertyKey }) {
  return String(isRecord(segment) ? segment.key : segment)
}

export function issuePath(issue: StandardIssue) {
  return (issue.path ?? []).map(pathKey).join(".")
}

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
