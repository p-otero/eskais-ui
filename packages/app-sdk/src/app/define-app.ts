import { actionsOf, type AnyAction } from "../action/action.ts"
import type { AnyService } from "../core/contracts.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { AppLocales } from "../i18n/define-locales.ts"
import type { Nav } from "../navigation/nav.ts"
import type { OpenApiEndpoints, OpenApiThread } from "../openapi/types.ts"
import type { AnyPermissions } from "../permissions/permissions.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { AnyTenant } from "../tenant/tenant.ts"

export type AppOptions<Route = unknown> = {
  /** Names the app in reports: `app` by default. */
  id?: string
  resources: readonly AnyResource[]
  /** Actions of no resource, and any other the app runs; each resource's own `actions` join them. */
  actions?: readonly AnyAction[]
  nav: Nav<Route>
  permissions: AnyPermissions
  /** The app's `defineTenant(…)`: every resource is the tenant's, unless `shared` lists it. */
  tenant?: AnyTenant
  /** Resources every tenant reads alike (countries, plans), whose requests carry no tenant. */
  shared?: readonly AnyResource[]
  i18n: AppLocales
  /** The server's services by resource key (a database instead of the browser's REST service); the resources' own otherwise. */
  services?: Readonly<Record<string, AnyService>>
  /** For `app-sdk openapi`: what the backend serves beside the resources, `{ views: true, approvals: "/v1/approvals" }`. */
  endpoints?: OpenApiEndpoints
  /** For `app-sdk openapi`: the app's `defineThread`s, whose messages the backend serves. */
  threads?: readonly OpenApiThread[]
}

/** One app's definitions together, for the Next.js helpers, the route handlers and `app-sdk check`. */
export type App<Route = unknown> = {
  readonly id: string
  readonly options: AppOptions<Route>
  readonly resources: readonly AnyResource[]
  /** `options.actions`, then each resource's, once each. */
  readonly actions: readonly AnyAction[]
  readonly nav: Nav<Route>
  readonly permissions: AnyPermissions
  readonly tenant: AnyTenant | undefined
  readonly i18n: AppLocales
  readonly services: Readonly<Record<string, AnyService>>
  readonly endpoints: OpenApiEndpoints
  readonly threads: readonly OpenApiThread[]
  resource(key: string): AnyResource | undefined
  /** The server's service for `resource`: `services[resource.key]`, else its own. */
  serviceOf(resource: { readonly key: string; readonly service: AnyService }): AnyService
  /** Whether requests for `resource` belong to the active tenant: with a `tenant`, unless `shared` lists it. */
  tenantScoped(resource: { readonly key: string }): boolean
}

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: an app of any route type; its nav builds routes nothing here reads.
export type AnyApp = App<any>

/** Purely declarative: every definition keeps working on its own, and the app only gathers them. */
export function defineApp<Route = unknown>(options: AppOptions<Route>): App<Route> {
  const byKey = new Map(options.resources.map((resource) => [resource.key, resource]))
  const shared = new Set((options.shared ?? []).map((resource) => resource.key))
  const services = options.services ?? {}
  const actions = [...new Set([...(options.actions ?? []), ...options.resources.flatMap(actionsOf)])]
  return {
    id: options.id ?? "app",
    options,
    resources: options.resources,
    actions,
    nav: options.nav,
    permissions: options.permissions,
    tenant: options.tenant,
    i18n: options.i18n,
    services,
    endpoints: options.endpoints ?? {},
    threads: options.threads ?? [],
    resource: (key) => byKey.get(key),
    serviceOf: (resource) => services[resource.key] ?? resource.service,
    tenantScoped: (resource) => options.tenant !== undefined && !shared.has(resource.key),
  }
}

export function isApp(value: unknown): value is AnyApp {
  return (
    isRecord(value) && Array.isArray(value.resources) && isFunction(value.serviceOf) && isFunction(value.tenantScoped)
  )
}
