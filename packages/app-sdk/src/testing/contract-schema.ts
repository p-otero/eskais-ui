import { JsonType } from "../core/constants.ts"
import { isRecord, isString } from "../core/guards.ts"
import type { JsonSchema } from "../openapi/json-schema.ts"
import type { OpenApiDocument } from "../openapi/types.ts"

type Operation = {
  readonly path: string
  readonly pattern: RegExp
  readonly method: string
  readonly responses: Readonly<Record<string, unknown>>
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")

function operationsOf(document: OpenApiDocument): readonly Operation[] {
  const found: Operation[] = []
  for (const [path, item] of Object.entries(document.paths)) {
    const pattern = new RegExp(
      `^${path
        .split(/\{[^}]+\}/u)
        .map(escaped)
        .join("[^/]+")}/?$`,
      "u",
    )
    for (const [method, operation] of Object.entries(item))
      if (isRecord(operation) && isRecord(operation.responses))
        found.push({ path, pattern, method: method.toUpperCase(), responses: operation.responses })
  }
  // Spec: a literal segment wins over a parameter, `/orders/count` over `/orders/{id}`.
  return found.toSorted((a, b) => a.path.split("{").length - b.path.split("{").length)
}

function resolved(schema: unknown, document: OpenApiDocument): JsonSchema | undefined {
  if (!isRecord(schema)) return undefined
  const target = schema.$ref
  if (!isString(target)) return schema
  const [, group, name] = /^#\/components\/(schemas|responses)\/(.+)$/u.exec(target) ?? []
  if (name === undefined) return undefined
  return resolved((group === "schemas" ? document.components.schemas : document.components.responses)[name], document)
}

const typeOf = (value: unknown) => (value === null ? "null" : Array.isArray(value) ? JsonType.array : typeof value)

function isType(value: unknown, type: unknown): boolean {
  if (type === JsonType.integer) return Number.isInteger(value)
  if (type === JsonType.object) return isRecord(value) && !Array.isArray(value)
  return typeOf(value) === type
}

// Spec: a member that's missing says no more than its object did: the body may have meant another option.
const depth = (problem: string | undefined) =>
  (/^(\S+)\.[^\s.]+ is missing$/u.exec(problem ?? "")?.[1] ?? problem?.split(" ")[0])?.length ?? 0

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/** Where `value` leaves the JSON schema, as a path and why; `undefined` where it holds. */
export function schemaProblem(
  value: unknown,
  schema: unknown,
  document: OpenApiDocument,
  path = "$",
): string | undefined {
  const at = resolved(schema, document)
  if (at === undefined) return undefined
  for (const each of listOf(at.allOf)) {
    const problem = schemaProblem(value, each, document, path)
    if (problem !== undefined) return problem
  }
  const options = [...listOf(at.anyOf), ...listOf(at.oneOf)].map((each) => schemaProblem(value, each, document, path))
  if (options.length > 0 && !options.includes(undefined)) {
    // Spec: the option that went deepest before it failed is the one the body meant.
    const deepest = options.toSorted((a, b) => depth(b) - depth(a))[0]
    return depth(deepest) <= path.length && isString(at.description)
      ? `${path} is none of what's read: ${at.description}`
      : deepest
  }
  if (at.enum !== undefined && !listOf(at.enum).includes(value))
    return `${path} is ${JSON.stringify(value)}, not one of ${JSON.stringify(at.enum)}`
  if (at.type !== undefined) {
    const types = [at.type].flat()
    if (!types.some((type) => isType(value, type))) return `${path} is ${typeOf(value)}, not ${types.join(" or ")}`
  }
  if (Array.isArray(value) && at.items !== undefined)
    for (const [index, item] of value.entries()) {
      const problem = schemaProblem(item, at.items, document, `${path}[${String(index)}]`)
      if (problem !== undefined) return problem
    }
  if (!isRecord(value) || Array.isArray(value)) return undefined
  for (const name of listOf(at.required)) if (isString(name) && !(name in value)) return `${path}.${name} is missing`
  const properties = isRecord(at.properties) ? at.properties : {}
  for (const [name, property] of Object.entries(properties)) {
    if (!(name in value)) continue
    const problem = schemaProblem(value[name], property, document, `${path}.${name}`)
    if (problem !== undefined) return problem
  }
  return undefined
}

/**
 * Checks each answer against the OpenAPI document: a success the operation doesn't declare, or a JSON body its schema
 * refuses, is a problem of the case that asked.
 */
export function answerChecker(document: OpenApiDocument) {
  const operations = operationsOf(document)
  return async (request: Request, response: Response): Promise<string | undefined> => {
    if (response.status < 200 || response.status > 299) return undefined
    const { pathname } = new URL(request.url)
    const operation = operations.find((each) => each.method === request.method && each.pattern.test(pathname))
    if (operation === undefined) return `${request.method} ${pathname} isn't in the OpenAPI document.`
    const status = String(response.status)
    const declared = resolved(operation.responses[status] ?? operation.responses["2XX"], document)
    if (declared === undefined)
      return `${request.method} ${operation.path} answered ${status}, which the OpenAPI document doesn't declare.`
    const content = isRecord(declared.content) ? declared.content["application/json"] : undefined
    const schema = isRecord(content) ? content.schema : undefined
    const type = response.headers.get("content-type") ?? ""
    if (schema === undefined || !type.includes("json")) return undefined
    const body: unknown = await response.clone().json()
    const problem = schemaProblem(body, schema, document)
    return problem === undefined ? undefined : `${request.method} ${operation.path} answered a body where ${problem}.`
  }
}
