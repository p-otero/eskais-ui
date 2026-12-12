import { headers } from "next/headers"

import { isString } from "../../core/guards.ts"
import { tenantOf } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { isTenantId, TenantLocation, withTenant, type AnyTenant } from "../../tenant/tenant.ts"
import type { RouteParams } from "../screen.ts"

export type RequestTenantOptions = {
  /** The route's params: with a path location the tenant is the `param` segment (`app/t/[tenant]/…`). */
  params?: RouteParams | undefined
  /** `tenant` by default. */
  param?: string | undefined
  /** A route handler's request; a server component reads the request's headers. */
  request?: Request | undefined
  /** With `TenantLocation.session`, the session whose tenant it is. */
  session?: Session | undefined
}

/**
 * The tenant a server render or route is for: the route's `[tenant]` param (or the URL's segment) with a path
 * location, the host's label with a subdomain one, and the session's (else the location's cookie or header) with
 * `TenantLocation.session`. `undefined` when it names none or an id that can't be one.
 */
export async function requestTenant(
  tenant: AnyTenant,
  options: RequestTenantOptions = {},
): Promise<string | undefined> {
  const location = tenant.location
  if (location.kind === TenantLocation.path) {
    const named = options.params?.[options.param ?? "tenant"]
    if (isString(named)) return isTenantId(named) ? named : undefined
    return options.request ? tenant.fromUrl(options.request.url) : undefined
  }
  if (location.kind === TenantLocation.session) {
    const own = tenantOf(options.session)
    if (own !== undefined) return own
  }
  const given = options.request ? { url: options.request.url, headers: options.request.headers } : await fromHeaders()
  return tenant.fromRequest(given)
}

async function fromHeaders() {
  const known = await headers()
  const host = known.get("x-forwarded-host") ?? known.get("host") ?? "app.invalid"
  return { url: `https://${host}/`, headers: new Headers(known) }
}

/**
 * `session` in tenant `id` once the tenant's `member` (else its `list`) says the session belongs to it; `null` when
 * it doesn't, which a page answers with `notFound()` and a route with a 404, so another tenant's existence stays
 * unknown. Without an id the session is returned as it is.
 */
export async function tenantSession<S extends Session>(
  tenant: AnyTenant,
  session: S | undefined,
  id: string | undefined,
  signal?: AbortSignal,
): Promise<S | undefined | null> {
  if (id === undefined) return session
  if (!(await tenant.isMember(id, { session, signal }))) return null
  return session === undefined ? undefined : withTenant(session, id)
}
