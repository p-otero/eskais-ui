import { isRecord, isString } from "../core/guards.ts"
import { documentBuilder, ref } from "./builder.ts"
import { contractRules } from "./contract-rules.ts"
import type { JsonSchema } from "./json-schema.ts"
import { errorBodies, resourcePaths, type DocumentContext } from "./resource-paths.ts"
import { requestPaths, servedByActions } from "./request-paths.ts"
import { actionPaths, historyPaths, storePaths, threadPaths } from "./store-paths.ts"
import { sharedSchemas } from "./store-schemas.ts"
import {
  endpointNames,
  openApiEndpointPaths,
  type OpenApiEndpoint,
  type OpenApiDocument,
  type OpenApiOptions,
  type OpenApiSource,
} from "./types.ts"

/** Where each endpoint is served; one that is off is left out. */
export function endpointsOf(
  source: OpenApiSource,
  options: Pick<OpenApiOptions, "endpoints"> = {},
): Partial<Record<OpenApiEndpoint, string>> {
  const chosen = {
    actions: source.actions?.some(servedByActions) === true,
    tenants: source.tenant !== undefined,
    me: Object.keys(source.permissions ?? {}).length > 0,
    ...source.endpoints,
    ...options.endpoints,
  }
  const served: Partial<Record<OpenApiEndpoint, string>> = {}
  for (const endpoint of endpointNames) {
    const given = chosen[endpoint]
    if (given === undefined || given === false) continue
    served[endpoint] = isString(given) ? given.replace(/\/+$/u, "") : openApiEndpointPaths[endpoint]
  }
  return served
}

const shared = new Map(Object.entries(sharedSchemas).map(([name, schema]) => [ref(name)["$ref"], { name, schema }]))

function sharedIn(node: unknown, found: Map<string, JsonSchema>) {
  if (Array.isArray(node)) {
    const entries: readonly unknown[] = node
    for (const entry of entries) sharedIn(entry, found)
    return
  }
  if (!isRecord(node)) return
  for (const [key, value] of Object.entries(node)) {
    const used = key === "$ref" ? shared.get(value) : undefined
    if (used === undefined) sharedIn(value, found)
    else if (!found.has(used.name)) {
      found.set(used.name, used.schema)
      sharedIn(used.schema, found)
    }
  }
}

/**
 * The backend's contract as an OpenAPI 3.1 document, from the app's definitions alone: what each resource's service
 * calls as it writes it, the actions, and the endpoints the app's stores use. Same definitions, same document.
 */
export function openApiDocument(source: OpenApiSource, options: OpenApiOptions = {}): OpenApiDocument {
  const builder = documentBuilder()
  const endpoints = endpointsOf(source, options)
  const context: DocumentContext = { builder, source }
  for (const resource of source.resources) resourcePaths(context, resource)
  requestPaths(context, source.actions ?? [])
  historyPaths(context)
  threadPaths(context, source.threads ?? [])
  for (const endpoint of endpointNames) {
    const path = endpoints[endpoint]
    if (path === undefined) continue
    if (endpoint === "actions") actionPaths(context, path, (source.actions ?? []).filter(servedByActions))
    else storePaths[endpoint](context, path)
  }
  const info = options.info ?? {}
  const rules = contractRules(context, { me: endpoints.me !== undefined, audit: endpoints.audit !== undefined })
  const used = new Map<string, JsonSchema>()
  sharedIn([builder.paths, [...builder.schemas.schemas.values()], ref("Problem")], used)
  return {
    openapi: "3.1.0",
    info: {
      title: info.title ?? "API",
      version: info.version ?? "1.0.0",
      description: info.description === undefined ? rules : `${info.description}\n\n${rules}`,
    },
    ...(options.servers ? { servers: options.servers } : {}),
    security: [{}, { bearer: [] }],
    paths: builder.paths,
    components: {
      schemas: {
        ...Object.fromEntries(builder.schemas.schemas),
        ...Object.fromEntries([...used].toSorted(([a], [b]) => a.localeCompare(b, "en"))),
      },
      responses: {
        Problem: {
          description:
            "It failed, and changed nothing. 401: nobody is signed in. 403: refused, with why in `detail`. 404: no such record, or one of another tenant. 409 or 412: it changed since it was read. 422: `errors` by field. 429: too many requests.",
          content: {
            "application/problem+json": { schema: ref("Problem") },
            ...errorBodies(source.resources),
          },
        },
      },
      securitySchemes: {
        bearer: {
          type: "http",
          scheme: "bearer",
          description: "The session's token; a cookie session sends none.",
        },
      },
    },
  }
}
