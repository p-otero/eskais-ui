import type { AnyAction } from "../action/action.ts"
import { JsonType } from "../core/constants.ts"
import { isRecord, isString } from "../core/guards.ts"
import { inputKeyOf, saidOf } from "../field/field-said.ts"
import type { AnyResource } from "../resource/resource.ts"
import { jsonSchemaOf, SchemaIo, type SchemaProperty } from "../resource/schema.ts"

export type JsonSchema = Record<string, unknown>

/** Where a document keeps shared schemas: `#/components/schemas/` (OpenAPI) or `#/$defs/` (a tool's input). */
export type SchemaDefs = { prefix: string; schemas: Map<string, JsonSchema> }

function propertySchema(property: SchemaProperty): JsonSchema {
  return {
    ...(property.type === undefined ? {} : { type: property.type }),
    ...(property.format === undefined ? {} : { format: property.format }),
    ...(property.enum === undefined ? {} : { enum: property.enum }),
    ...(property.title === undefined ? {} : { title: property.title }),
    ...(property.description === undefined ? {} : { description: property.description }),
    ...(property.readOnly ? { readOnly: true } : {}),
    ...(property.minLength === undefined ? {} : { minLength: property.minLength }),
    ...(property.maxLength === undefined ? {} : { maxLength: property.maxLength }),
    ...(property.minimum === undefined ? {} : { minimum: property.minimum }),
    ...(property.maximum === undefined ? {} : { maximum: property.maximum }),
    ...(property.multipleOf === undefined ? {} : { multipleOf: property.multipleOf }),
    ...(property.pattern === undefined ? {} : { pattern: property.pattern }),
    ...(property.items === undefined ? {} : { items: propertySchema(property.items) }),
    ...(property.properties === undefined ? {} : objectSchema(property.properties)),
  }
}

function objectSchema(properties: readonly SchemaProperty[]): JsonSchema {
  const required = properties.filter((property) => property.required).map((property) => property.key)
  return {
    type: JsonType.object,
    properties: Object.fromEntries(properties.map((property) => [property.key, propertySchema(property)])),
    ...(required.length === 0 ? {} : { required }),
  }
}

const ownDefs = "#/$defs/"

function rewriteRefs(node: unknown, to: string, self: string): unknown {
  if (Array.isArray(node)) return node.map((entry) => rewriteRefs(entry, to, self))
  if (!isRecord(node)) return node
  return Object.fromEntries(
    Object.entries(node).map(([key, value]): [string, unknown] => {
      if (key !== "$ref" || !isString(value)) return [key, rewriteRefs(value, to, self)]
      if (value === "#") return [key, self]
      return [key, value.startsWith(ownDefs) ? `${to}${value.slice(ownDefs.length)}` : value]
    }),
  )
}

function refersTo(node: unknown, target: string): boolean {
  if (Array.isArray(node)) return node.some((entry) => refersTo(entry, target))
  if (!isRecord(node)) return false
  return Object.entries(node).some(([key, value]) => (key === "$ref" ? value === target : refersTo(value, target)))
}

/**
 * `schema` ready to sit inside another document: without `$schema` and `$id`, its `$defs` moved into `defs` under
 * `name`'s prefix, every `$ref` pointed there, and a schema that refers to itself kept in `defs` as `name`.
 */
export function embedSchema(schema: JsonSchema, name: string, defs: SchemaDefs): JsonSchema {
  const { $schema: _schema, $id: _id, $defs: own, ...rest } = schema
  const to = `${defs.prefix}${name}.`
  const self = `${defs.prefix}${name}`
  if (isRecord(own))
    for (const [key, value] of Object.entries(own))
      if (isRecord(value)) defs.schemas.set(`${name}.${key}`, assumeSchema(rewriteRefs(value, to, self)))
  const body = assumeSchema(rewriteRefs(rest, to, self))
  if (!refersTo(body, self)) return body
  defs.schemas.set(name, body)
  return { $ref: self }
}

/** Adds `schema` to `defs` as `name`, its own `$defs` beside it. */
export function addComponent(defs: SchemaDefs, name: string, schema: JsonSchema): void {
  const embedded = embedSchema(schema, name, defs)
  if (!defs.schemas.has(name)) defs.schemas.set(name, embedded)
}

function assumeSchema(value: unknown): JsonSchema {
  return isRecord(value) ? value : {}
}

/** The schema as JSON Schema, else an object of `properties` (what `introspect` read), else any object. */
export function schemaOrProperties(
  schema: unknown,
  io: SchemaIo,
  properties: () => readonly SchemaProperty[],
): JsonSchema {
  let converted: unknown
  try {
    converted = jsonSchemaOf(schema, io)
  } catch {
    converted = undefined
  }
  if (isRecord(converted)) return converted
  const known = properties()
  return known.length > 0 ? objectSchema(known) : { type: JsonType.object }
}

/** A row of the resource, as its service answers it. */
export function rowSchema(resource: AnyResource): JsonSchema {
  return schemaOrProperties(resource.schema, SchemaIo.output, () => resource.properties())
}

/** What a create sends: the resource's `createSchema`, else its `schema`. */
export function createSchema(resource: AnyResource): JsonSchema {
  return schemaOrProperties(resource.options.createSchema ?? resource.schema, SchemaIo.input, () =>
    resource.properties(),
  )
}

/** What an update sends: the resource's `updateSchema`, else its `schema`; every key optional unless it `replaces`. */
export function updateSchema(resource: AnyResource, replaces: boolean): JsonSchema {
  const whole = schemaOrProperties(resource.options.updateSchema ?? resource.schema, SchemaIo.input, () =>
    resource.properties(),
  )
  const { required: _required, ...partial } = whole
  if (!replaces) return partial
  const sent = isRecord(whole.properties) ? whole.properties : {}
  const needed = Object.entries(resource.fields).flatMap(([key, field]) => {
    const name = inputKeyOf(key, field)
    return saidOf(field).required === true && name in sent ? [name] : []
  })
  return needed.length === 0 ? whole : { ...partial, required: needed }
}

/** The JSON Schema of an action's `input`; `undefined` for an action that takes none, `{}` for one it can't read. */
export function actionInputSchema(action: AnyAction): JsonSchema | undefined {
  const schema = action.options.input
  if (schema === undefined) return undefined
  return schemaOrProperties(schema, SchemaIo.input, () => [])
}
