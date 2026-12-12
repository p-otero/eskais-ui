import { JsonType } from "../core/constants.ts"
import type { HttpMethod } from "../services/rest-service.ts"
import { addComponent, type JsonSchema, type SchemaDefs } from "./json-schema.ts"
import { placeOf } from "./place.ts"
import { OpenApiParameterIn, type OpenApiOperation, type OpenApiParameter, type OpenApiPathItem } from "./types.ts"

const schemaPrefix = "#/components/schemas/"

export const ref = (name: string): JsonSchema => ({ $ref: `${schemaPrefix}${name}` })
export const json = (schema: JsonSchema): JsonSchema => ({ "application/json": { schema } })
export const answer = (description: string, schema?: JsonSchema): JsonSchema => ({
  description,
  ...(schema === undefined ? {} : { content: json(schema) }),
})
export const listOf = (items: JsonSchema): JsonSchema => ({ type: JsonType.array, items })
export const text: JsonSchema = { type: JsonType.string }

export const queryParam = (name: string, schema: JsonSchema, description?: string): OpenApiParameter => ({
  name,
  in: OpenApiParameterIn.query,
  ...(description === undefined ? {} : { description }),
  schema,
  ...(schema.type === JsonType.array ? { explode: true } : {}),
})

export const headerParam = (name: string, description: string, required = false): OpenApiParameter => ({
  name,
  in: OpenApiParameterIn.header,
  ...(required ? { required } : {}),
  description,
  schema: text,
})

/** A component's or an operation's name: letters, digits, `_` and `-`. */
export function operationName(given: string): string {
  return given.replaceAll(/[^A-Za-z0-9_-]/gu, "_")
}

type Method = Lowercase<HttpMethod>

type Described = Omit<OpenApiOperation, "parameters"> & { parameters?: readonly OpenApiParameter[] | undefined }

const sameParam = (a: OpenApiParameter) => (b: OpenApiParameter) => a.name === b.name && a.in === b.in

function joined(first: readonly OpenApiParameter[], then: readonly OpenApiParameter[]) {
  return [...first, ...then.filter((param) => !first.some(sameParam(param)))]
}

/** Collects a document's paths and components; two definitions served at one path and method share its operation. */
export function documentBuilder() {
  const paths: Record<string, OpenApiPathItem> = {}
  const schemas: SchemaDefs = { prefix: schemaPrefix, schemas: new Map() }
  const owners = new Map<string, string>()

  return {
    paths,
    schemas,
    component: (name: string, schema: JsonSchema) => {
      addComponent(schemas, name, schema)
      return ref(name)
    },
    /** Reserves an operation id for `owner`; a second owner throws a `TypeError`. */
    claim(id: string, owner: string): string {
      const taken = owners.get(id)
      if (taken !== undefined && taken !== owner)
        throw new TypeError(`"${owner}" and "${taken}" would both be described as ${id}.`)
      owners.set(id, owner)
      return id
    },
    add(template: string, method: Method, operation: Described, params: Readonly<Record<string, JsonSchema>> = {}) {
      const place = placeOf(template)
      const item = paths[place.path] ?? {}
      const own = place.params.map((name): OpenApiParameter => ({
        name,
        in: OpenApiParameterIn.path,
        required: true,
        schema: params[name] ?? text,
      }))
      const parameters = (operation.parameters ?? []).filter((param) => !place.params.includes(param.name))
      const before = item[method]
      const merged = joined(before?.parameters ?? [], parameters)
      const { parameters: _given, ...rest } = before ?? operation
      paths[place.path] = {
        ...item,
        ...(own.length === 0 ? {} : { parameters: own }),
        ...(place.origin === undefined ? {} : { servers: [{ url: place.origin }] }),
        [method]: { ...rest, ...(merged.length === 0 ? {} : { parameters: merged }) },
      }
    },
  }
}

export type DocumentBuilder = ReturnType<typeof documentBuilder>
