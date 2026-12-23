import type { CallContext } from "../core/contracts.ts"
import { isString } from "../core/guards.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { ownText } from "../i18n/current-locale.ts"
import { requestTenantEn } from "../i18n/catalog-en-parts.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { isTenantId, TenantTransport, type AnyTenant } from "../tenant/tenant.ts"
import { pathSegment } from "./path-template.ts"

const english = { tenant: requestTenantEn }

// Spec: a mark `fillPath` doesn't read as a placeholder, swapped for the session's tenant when the request goes.
const tenantMark = "\u0000tenant\u0000"

type TenantSending = Pick<AnyTenant, "send">

function marked<Value>(path: Value, token: string): Value
function marked(path: unknown, token: string): unknown {
  return isString(path) ? path.replaceAll(token, tenantMark) : path
}

/** The session's tenant for a request; a forbidden failure, before anything leaves, when none is active. */
export function requestTenantId(session: Session | undefined): string {
  const id = tenantOf(session)
  if (id === undefined || !isTenantId(id))
    throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, ownText(english, "tenant.none")))
  return id
}

/**
 * A service's base and paths with the tenant's `{tenant}` placeholder kept out of `fillPath`'s way, and how each
 * request carries the session's tenant: a header, the placeholder's segment or a query parameter.
 */
export function tenantRoute<Paths extends object>(tenant: TenantSending | undefined, base: string, paths: Paths) {
  const token = tenant?.send.transport === TenantTransport.path ? `{${tenant.send.placeholder ?? "tenant"}}` : undefined
  const markedPaths = { ...paths }
  if (token !== undefined) for (const name in markedPaths) markedPaths[name] = marked(markedPaths[name], token)
  return {
    base: token === undefined ? base : marked(base, token),
    paths: markedPaths,
    path: (path: string): string => (token === undefined ? path : marked(path, token)),
    send(path: string, headers: Headers, context: CallContext): string {
      if (!tenant) return path
      const id = requestTenantId(context.session)
      const way = tenant.send
      if (way.transport === TenantTransport.header) {
        const name = way.name ?? "X-Tenant-Id"
        if (!headers.has(name)) headers.set(name, id)
        return path
      }
      if (way.transport === TenantTransport.query) {
        const joiner = path.includes("?") ? "&" : "?"
        return `${path}${joiner}${encodeURIComponent(way.name ?? "tenant")}=${encodeURIComponent(id)}`
      }
      const segment = pathSegment(id, "tenant")
      return path.replaceAll(tenantMark, segment).replaceAll(token ?? tenantMark, segment)
    },
  }
}
