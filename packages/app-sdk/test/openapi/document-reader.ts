import { isRecord, isString } from "../../src/core/guards.ts"
import type { OpenApiDocument, OpenApiOperation, OpenApiParameter, OpenApiPathItem } from "../../src/openapi/index.ts"

export const methods = ["get", "post", "patch", "put", "delete"] as const
type Method = (typeof methods)[number]

export type Described = { path: string; method: Method; item: OpenApiPathItem; operation: OpenApiOperation }

export function operationsOf(document: OpenApiDocument): Described[] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    methods.flatMap((method) => {
      const operation = item[method]
      return operation ? [{ path, method, item, operation }] : []
    }),
  )
}

export const operationNamed = (document: OpenApiDocument, id: string) =>
  operationsOf(document).find(({ operation }) => operation.operationId === id)!

export const paramsOf = ({ item, operation }: Described): readonly OpenApiParameter[] => [
  ...(item.parameters ?? []),
  ...(operation.parameters ?? []),
]

export function refsOf(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(refsOf)
  if (!isRecord(node)) return []
  return Object.entries(node).flatMap(([key, value]) => (key === "$ref" && isString(value) ? [value] : refsOf(value)))
}

export function resolveRef(document: OpenApiDocument, ref: string): unknown {
  let node: unknown = document
  for (const raw of ref.replace(/^#\//u, "").split("/")) {
    const key = raw.replaceAll("~1", "/").replaceAll("~0", "~")
    node = isRecord(node) ? node[key] : undefined
  }
  return node
}

/** The operation that answers `method url`, a path without placeholders before one with them, as OpenAPI matches. */
export function operationFor(document: OpenApiDocument, method: string, url: string): Described | undefined {
  const { pathname } = new URL(url, "https://app.example.com")
  return operationsOf(document)
    .filter((one) => one.method === method.toLowerCase())
    .toSorted((a, b) => a.path.split("{").length - b.path.split("{").length)
    .find(({ path }) =>
      new RegExp(`^${path.replaceAll(".", "\\.").replaceAll(/\{[^}]+\}/gu, "[^/]+")}$`, "u").test(pathname),
    )
}

/** Every key a body may have at its top, over `$ref`, `allOf`, `anyOf` and `oneOf`. */
export function bodyKeys(document: OpenApiDocument, schema: unknown): string[] {
  if (!isRecord(schema)) return []
  if (isString(schema.$ref)) return bodyKeys(document, resolveRef(document, schema.$ref))
  const parts = [schema.allOf, schema.anyOf, schema.oneOf].flatMap((part): unknown[] =>
    Array.isArray(part) ? part : [],
  )
  const own = isRecord(schema.properties) ? Object.keys(schema.properties) : []
  return [...own, ...parts.flatMap((part) => bodyKeys(document, part))]
}
