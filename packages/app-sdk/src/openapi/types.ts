import { keysOf } from "../core/guards.ts"
import type { AnyAction } from "../action/action.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { AnyTenant } from "../tenant/tenant.ts"
import type { ThreadSource } from "../thread/thread.ts"
import type { JsonSchema } from "./json-schema.ts"

/** Where an OpenAPI parameter is read from. */
export const OpenApiParameterIn = { path: "path", query: "query", header: "header" } as const
export type OpenApiParameterIn = (typeof OpenApiParameterIn)[keyof typeof OpenApiParameterIn]

/**
 * What a backend may serve beside the resources, and where each is by default: `POST /api/actions/<id>` for a server's
 * actions without a `request` of their own, and the paths `restApprovals`, `restAuditSink`, `restViews`, `restNotifications`, `defineTenant`'s `list`
 * and `backendSession` call.
 */
export const openApiEndpointPaths = {
  actions: "/api/actions",
  approvals: "/api/approvals",
  audit: "/api/audit",
  views: "/api/views",
  notifications: "/api/notifications",
  tenants: "/api/tenants",
  session: "/api/session",
} as const
export type OpenApiEndpoint = keyof typeof openApiEndpointPaths

/** Their names, in the document's order. */
export const endpointNames = keysOf(openApiEndpointPaths)

/**
 * Which of them the backend serves: `true` at its default path (`/api/views`), or the path the store was given.
 * `actions` is on for an app with actions and `tenants` for one with a tenant; the others are off until named.
 */
export type OpenApiEndpoints = Partial<Readonly<Record<OpenApiEndpoint, boolean | string>>>

/** A `defineThread`, as far as the document reads it. */
export type OpenApiThread = {
  readonly id: string
  readonly resource: AnyResource
  // oxlint-disable-next-line typescript/no-explicit-any -- Spec: a conversation under the records of any resource.
  readonly options: { readonly source: ThreadSource<any, any> }
}

/** The definitions the document is made from: a `defineApp(…)`, or its parts. */
export type OpenApiSource = {
  readonly resources: readonly AnyResource[]
  readonly actions?: readonly AnyAction[] | undefined
  readonly tenant?: AnyTenant | undefined
  /** Whether requests for `resource` belong to the tenant: every one's by default. */
  tenantScoped?: ((resource: { readonly key: string }) => boolean) | undefined
  readonly endpoints?: OpenApiEndpoints | undefined
  readonly threads?: readonly OpenApiThread[] | undefined
}

export type OpenApiInfo = {
  title?: string | undefined
  version?: string | undefined
  /** Before the contract's own rules: who checks permissions, tenants and approvals, and when. */
  description?: string | undefined
}

export type OpenApiServer = { url: string; description?: string | undefined }

export type OpenApiOptions = {
  /** `title` "API" and `version` "1.0.0" by default. */
  info?: OpenApiInfo | undefined
  servers?: readonly OpenApiServer[] | undefined
  /** Over the app's own `endpoints`, one by one. */
  endpoints?: OpenApiEndpoints | undefined
}

export type OpenApiParameter = {
  name: string
  in: OpenApiParameterIn
  required?: boolean
  description?: string
  schema?: JsonSchema
  content?: JsonSchema
  explode?: boolean
  example?: unknown
}

export type OpenApiOperation = {
  operationId: string
  summary?: string
  description?: string
  tags?: readonly string[]
  parameters?: readonly OpenApiParameter[]
  requestBody?: JsonSchema
  responses: Record<string, JsonSchema>
  /** What the app asks the session about before it calls: `session.can(use, { resource, row })`. */
  /** Several uses at an endpoint that several actions share: the one the body is for. */
  "x-permission"?: { use: string | readonly string[]; resource?: string }
}

/** A path's operations by method, with the path's own parameters, and its server when a service calls another origin. */
export type OpenApiPathItem = {
  parameters?: readonly OpenApiParameter[]
  servers?: readonly OpenApiServer[]
  get?: OpenApiOperation
  post?: OpenApiOperation
  put?: OpenApiOperation
  patch?: OpenApiOperation
  delete?: OpenApiOperation
}

export type OpenApiDocument = {
  openapi: "3.1.0"
  info: { title: string; version: string; description: string }
  servers?: readonly OpenApiServer[]
  security: readonly Record<string, readonly string[]>[]
  paths: Record<string, OpenApiPathItem>
  components: {
    schemas: Record<string, JsonSchema>
    responses: Record<string, JsonSchema>
    securitySchemes: Record<string, JsonSchema>
  }
}
