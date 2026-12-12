import { ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError } from "../core/errors.ts"
import { errorParserOf, readHttpFailure, type ErrorFormat, type ErrorParser } from "../errors/formats.ts"
import { packageText } from "../i18n/app-locale.ts"
import { tenantRoute } from "../services/tenant-transport.ts"
import type { AnyTenant } from "../tenant/tenant.ts"
import { isSavedView, type SavedView, type ViewStore } from "./saved-views.ts"

/** The tenant a stored view belongs to; `undefined` in an app without tenants. */
export type ViewStoreScope = { readonly tenant: string | undefined }

/**
 * Where a server keeps saved views, every person's and tenant's: `viewsHandler` reads and writes it after its own
 * checks, so a store holds no rule. `memoryViewStore` for tests and demos; a table of your database otherwise.
 */
export type SharedViewStore = {
  list(resource: string, scope: ViewStoreScope): Promise<readonly SavedView<unknown>[]>
  get(id: string, scope: ViewStoreScope): Promise<SavedView<unknown> | undefined>
  put(view: SavedView<unknown>, scope: ViewStoreScope): Promise<SavedView<unknown>>
  remove(id: string, scope: ViewStoreScope): Promise<void>
}

/** A `SharedViewStore` in memory, one shelf per tenant: a view saved in one tenant is never found in another. */
export function memoryViewStore(views: readonly (SavedView<unknown> & { tenant?: string })[] = []): SharedViewStore {
  const shelves = new Map<string, Map<string, SavedView<unknown>>>()
  const shelf = (scope: ViewStoreScope) => {
    const key = scope.tenant ?? ""
    let found = shelves.get(key)
    if (found === undefined) {
      found = new Map()
      shelves.set(key, found)
    }
    return found
  }
  for (const { tenant, ...view } of views) shelf({ tenant }).set(view.id, structuredClone(view))
  return {
    list: (resource, scope) =>
      Promise.resolve(
        [...shelf(scope).values()].filter((view) => view.resource === resource).map((view) => structuredClone(view)),
      ),
    get(id, scope) {
      const found = shelf(scope).get(id)
      return Promise.resolve(found === undefined ? undefined : structuredClone(found))
    },
    put(view, scope) {
      shelf(scope).set(view.id, structuredClone(view))
      return Promise.resolve(structuredClone(view))
    },
    remove(id, scope) {
      shelf(scope).delete(id)
      return Promise.resolve()
    },
  }
}

export type RestViewsOptions = {
  /** Where `viewsHandler` answers: `/api/views` by default. */
  base?: string | undefined
  /** The app's `defineTenant(…)`: each request carries the session's tenant as the tenant's `send` says. */
  tenant?: AnyTenant | undefined
  fetch?: ((input: string, init: RequestInit) => Promise<Response>) | undefined
  /** How the server words its errors. Default RFC 9457 problems, as `viewsHandler` answers. */
  errorFormat?: ErrorFormat | ErrorParser | undefined
}

function viewsOf(raw: unknown): SavedView<never>[] {
  return Array.isArray(raw) ? raw.filter(isSavedView) : []
}

function one<F>(raw: unknown): SavedView<F> {
  const [view] = viewsOf([raw])
  if (view === undefined) throw new ServiceFailure(serviceError(ServiceErrorKind.server, packageText("handler.failed")))
  return view
}

/**
 * A `ViewStore` over `viewsHandler`: the person's views and the ones shared with their role, team or tenant, kept on
 * the server, so they follow the person to another device and reach colleagues.
 */
export function restViews<F>(options: RestViewsOptions = {}): ViewStore<F> {
  const route = tenantRoute(options.tenant, options.base ?? "/api/views", {})
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const parse = errorParserOf(options.errorFormat)

  async function call(path: string, method: string, context: CallContext, body?: unknown): Promise<unknown> {
    const headers = new Headers({ accept: "application/json" })
    if (body !== undefined) headers.set("content-type", "application/json")
    const target = route.send(`${route.base}${path}`, headers, context)
    let response: Response
    try {
      response = await send(target, {
        method,
        headers,
        signal: context.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      throw new ServiceFailure(toServiceError(error))
    }
    if (!response.ok) throw new ServiceFailure(parse(await readHttpFailure(response)))
    const raw = await response.text()
    return raw === "" ? undefined : JSON.parse(raw)
  }

  return {
    list: async (resource, context) => viewsOf(await call(`?resource=${encodeURIComponent(resource)}`, "GET", context)),
    save: async (view, context) => one<F>(await call(`/${encodeURIComponent(view.id)}`, "PUT", context, view)),
    async remove(id, context) {
      await call(`/${encodeURIComponent(id)}`, "DELETE", context)
    },
  }
}
