import type { AnyAction } from "../action/action.ts"
import { actionsOf } from "../action/is-action.ts"
import type { AppFeedback } from "../action/action-outcome.ts"
import type { Audit } from "../audit/audit.ts"
import type { AnyService } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { defineLocales, type AppLocales, type LocaleChoice } from "../i18n/define-locales.ts"
import type { Locale } from "../i18n/locale.ts"
import { setAppMoney, type AppMoney } from "../money/app-money.ts"
import type { OpenApiEndpoints, OpenApiThread } from "../openapi/types.ts"
import type { AnyResource } from "../resource/resource.ts"
import { userScope } from "../session/scope.ts"
import type { AnyTenant } from "../tenant/tenant.ts"
import { actorOf } from "./app-actor.ts"
import type { AppActor, AsOptions } from "./app-actor-types.ts"
import { operationsOf } from "./app-describe.ts"

export type AppOptions<User = unknown> = {
  /** Names the app in reports: `app` by default. */
  id?: string
  resources?: readonly AnyResource[]
  /** Actions of no resource, and any other the app runs; each resource's own `actions` join them. */
  actions?: readonly AnyAction[]
  /** The languages the app ships, the default first: a `Locale`, or a code the package's English words. */
  locales?: readonly (Locale | string)[]
  /** How a person's language is detected and kept: `Accept-Language`, a cookie or a store, and what a switch calls. */
  localeChoice?: LocaleChoice
  /**
   * The permission names the backend sends in `GET /me`, as an `as const` object: `{ ordersRefund: "orders.refund" }`.
   * `can: ({ has }) => has(Permission.ordersRefund)` reads them; register them (`Register`) and `has` takes no other.
   */
  permissions?: Readonly<Record<string, string>>
  /**
   * The currency its money is in and the units the backend keeps it in, both or neither:
   * `{ currency: "EUR", units: MoneyUnits.minor }`. A field says its own with `money({ currency, currencyField, units })`.
   */
  money?: AppMoney
  /**
   * The signed-in person, as `GET /me` answers: `({ token }) => api.me(token)`, with their `permissions: string[]`.
   * The `DataLayer` reads it when it isn't given a `user`; `token` is the app's.
   */
  me?: (context: MeContext) => Promise<User>
  /**
   * The browser's one place for the signed-in person's bearer token, read before each call: every REST service of the
   * app and `me` send it as `Authorization: Bearer …`. `() => auth.getToken()`. A server gives its request's to
   * `app.as(user, { token })`.
   */
  token?: (() => Promise<string | undefined>) | undefined
  /** `defineAudit(…)`: every run as someone is recorded in it. */
  audit?: Audit
  /** The app's `defineTenant(…)`: every resource is the tenant's, unless `shared` lists it. */
  tenant?: AnyTenant
  /** Resources every tenant reads alike (countries, plans), whose requests carry no tenant. */
  shared?: readonly AnyResource[]
  /** The server's services by resource key (a database instead of the browser's REST service); the resources' own otherwise. */
  services?: Readonly<Record<string, AnyService>>
  /** For `app-sdk openapi`: what the backend serves beside the resources, `{ views: true, audit: "/v1/audit" }`. */
  endpoints?: OpenApiEndpoints
  /** For `app-sdk openapi`: the app's `defineThread`s, whose messages the backend serves. */
  threads?: readonly OpenApiThread[]
  /**
   * How a run's end shows when its action says nothing of its own: `{ success: { message, place }, error: { … } }`.
   * The catalog's `done` and `failed` as toasts by default.
   */
  feedback?: AppFeedback
}

/** What `me` gets: the app's bearer token, read for this call. */
export type MeContext = { readonly token: string | undefined }

/** One app's definitions together: what the screens, the agents, the tests and the CLI read. Nothing in it is React. */
export type App<User = unknown> = {
  readonly id: string
  readonly options: AppOptions<User>
  readonly resources: readonly AnyResource[]
  /** `options.actions`, then each resource's, once each. */
  readonly actions: readonly AnyAction[]
  /** The languages, the default first; `undefined` when the app ships none (the package's English). */
  readonly locales: AppLocales | undefined
  /** The permission names it declares, by key. */
  readonly permissions: Readonly<Record<string, string>>
  /** Reads the signed-in person, when the app says how. */
  readonly me: ((context: MeContext) => Promise<User>) | undefined
  readonly audit: Audit | undefined
  readonly tenant: AnyTenant | undefined
  readonly services: Readonly<Record<string, AnyService>>
  readonly endpoints: OpenApiEndpoints
  readonly threads: readonly OpenApiThread[]
  readonly feedback: AppFeedback
  /**
   * `user` as the app acts for them: `null` is anonymous, decided like anyone else; `{ agent }` is the user's agent,
   * never allowed more than its person. The same user (by id, or the same object) and options give the same actor, so a
   * render can call it with a copy.
   */
  as(user: User | null, options?: AsOptions): AppActor<User>
  resource(key: string): AnyResource | undefined
  /** The server's service for `resource`: `services[resource.key]`, else its own. */
  serviceOf(resource: { readonly key: string; readonly service: AnyService }): AnyService
  /** Whether requests for `resource` belong to the active tenant: with a `tenant`, unless `shared` lists it. */
  tenantScoped(resource: { readonly key: string }): boolean
}

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: an app of any user type; what reads it never names the user.
export type AnyApp = App<any>

const anonymous = {}
const recentUsers = 256

function sameUser(known: unknown, user: unknown): boolean {
  if (known === user) return true
  if (!isRecord(known) || !isRecord(user)) return false
  const keys = Object.keys(user)
  return keys.length === Object.keys(known).length && keys.every((key) => Object.is(known[key], user[key]))
}

function localesOf(options: Pick<AppOptions, "locales" | "localeChoice">): AppLocales | undefined {
  const [first, ...rest] = options.locales ?? []
  if (first === undefined) return undefined
  const code = isString(first) ? first : first.code
  return defineLocales({ ...options.localeChoice, locales: [first, ...rest], default: code })
}

type Languages = readonly [Locale | string, ...(Locale | string)[]]

/** Every key is optional: an app adopting piece by piece defines what it has, and every definition keeps working alone. */
export function defineApp<User = unknown>(
  options: AppOptions<User> & { locales: Languages },
): App<User> & { readonly locales: AppLocales }
export function defineApp<User = unknown>(options?: AppOptions<User>): App<User>
export function defineApp<User = unknown>(options: AppOptions<User> = {}): App<User> {
  setAppMoney(options.money)
  const resources = options.resources ?? []
  const byKey = new Map(resources.map((resource) => [resource.key, resource]))
  const shared = new Set((options.shared ?? []).map((resource) => resource.key))
  const services = options.services ?? {}
  const actions = [...new Set([...(options.actions ?? []), ...resources.flatMap(actionsOf)])]
  const serviceOf = (resource: { readonly key: string; readonly service: AnyService }) =>
    services[resource.key] ?? resource.service
  const operations = operationsOf(resources, actions)
  const source = {
    audit: options.audit,
    token: options.token,
    operations,
    serviceOf,
    permissions: options.permissions ?? {},
  }
  const actors = new WeakMap<object, Map<string, AppActor<User>>>()
  const identified = new Map<string, Map<string, AppActor<User>>>()
  const byId = (id: string) => {
    const known = identified.get(id) ?? new Map<string, AppActor<User>>()
    identified.delete(id)
    identified.set(id, known)
    // Perf: a server acts for many people; the actors of the least recent ones go.
    if (identified.size > recentUsers) identified.delete(identified.keys().next().value ?? id)
    return known
  }
  return {
    id: options.id ?? "app",
    options,
    resources,
    actions,
    locales: localesOf(options),
    permissions: options.permissions ?? {},
    me: options.me,
    audit: options.audit,
    tenant: options.tenant,
    services,
    endpoints: options.endpoints ?? {},
    threads: options.threads ?? [],
    feedback: options.feedback ?? {},
    as(user, given = {}) {
      if (given.agent !== undefined || given.token !== undefined) return actorOf(source, user, given)
      const id = userScope({ user })
      const key = isRecord(user) || isFunction(user) ? user : anonymous
      const known = id === null ? (actors.get(key) ?? new Map<string, AppActor<User>>()) : byId(id)
      if (id === null) actors.set(key, known)
      const tenant = given.tenant ?? ""
      const found = known.get(tenant)
      if (found !== undefined && sameUser(found.user, user)) return found
      const actor = actorOf(source, user, given)
      known.set(tenant, actor)
      return actor
    },
    resource: (key) => byKey.get(key),
    serviceOf,
    tenantScoped: (resource) => options.tenant !== undefined && !shared.has(resource.key),
  }
}

export function isApp(value: unknown): value is AnyApp {
  return (
    isRecord(value) && Array.isArray(value.resources) && isFunction(value.serviceOf) && isFunction(value.tenantScoped)
  )
}
