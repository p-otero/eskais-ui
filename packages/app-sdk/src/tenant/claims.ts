import { assumeType } from "../core/assume.ts"
import type { Session } from "../session/session.ts"
import type { TenantOptions, TenantRecord } from "./tenant.ts"

function claimsOf(session: Session | undefined): unknown {
  return session !== undefined && "claims" in session ? session.claims : undefined
}

/**
 * Tenants from the session's claims (`permissions.session({ claims })`, a JWT's payload): `list` and `member` read
 * them, so a server checks membership without a request. Pair it with `definePermissions`' `roles(claims, tenant)`
 * for the roles each tenant gives.
 */
export function claimTenants<Claims, T extends TenantRecord = TenantRecord>(
  read: (claims: Claims) => readonly T[] | undefined,
): { list: TenantOptions<T>["list"]; member: NonNullable<TenantOptions<T>["member"]> } {
  const tenantsOf = (session: Session | undefined): readonly T[] => {
    const claims = claimsOf(session)
    // Workaround: a `PermissionSession` carries the app's `Claims`, which the `Session` it travels as can't name.
    return claims === undefined ? [] : (read(assumeType<Claims>(claims)) ?? [])
  }
  return {
    list: ({ session }) => Promise.resolve(tenantsOf(session)),
    member: (id, { session }) => tenantsOf(session).some((tenant) => tenant.id === id),
  }
}
