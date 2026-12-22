import { isFunction, isRecord, isString } from "../core/guards.ts"
import type { Session } from "./session.ts"

export type BetterAuthSessionData<User = BetterAuthUser> = {
  user: User
  session: { activeOrganizationId?: string | null; token?: string; [key: string]: unknown }
} | null

export type BetterAuthUser = { id: string; role?: string | null; [key: string]: unknown }

export type BetterAuthPermissions = Record<string, string[]>

export type BetterAuthRoleLike = {
  authorize(request: BetterAuthPermissions): { success: boolean; error?: string | undefined }
}

export type BetterAuthServerLike<User = BetterAuthUser> = {
  api: { getSession(input: { headers: Headers }): Promise<BetterAuthSessionData<User> | undefined> }
}

export type BetterAuthSessionOptions<User = BetterAuthUser> = {
  /**
   * The admin plugin's `user.role` by default, comma-separated. With the organization plugin, pass the active
   * member's role, which the session doesn't carry.
   */
  role?:
    | string
    | readonly string[]
    | ((data: NonNullable<BetterAuthSessionData<User>>) => string | readonly string[] | undefined)
  roles?: Record<string, BetterAuthRoleLike>
  /** Used instead of `roles`. */
  checkRolePermission?: (input: { role: string; permissions: BetterAuthPermissions }) => boolean
  /** What a permission name asks the access control: `betterAuthPermissions` by default. */
  permissions?: (permission: string) => BetterAuthPermissions | undefined
  token?: () => Promise<string | undefined>
}

const roleSplit = /\s*,\s*/u

/** `customers.block` asks `{ customers: ["block"] }`; a name with no resource before its dot is `undefined`. */
export function betterAuthPermissions(permission: string): BetterAuthPermissions | undefined {
  const dot = permission.lastIndexOf(".")
  const verb = permission.slice(dot + 1)
  return dot <= 0 || verb === "" ? undefined : { [permission.slice(0, dot)]: [verb] }
}

function rolesOf<User>(data: NonNullable<BetterAuthSessionData<User>>, option: BetterAuthSessionOptions<User>["role"]) {
  const given = isFunction(option) ? option(data) : option
  const raw = given ?? (isRecord(data.user) && isString(data.user.role) ? data.user.role : undefined)
  const list: readonly string[] = raw === undefined ? [] : isString(raw) ? raw.split(roleSplit) : raw
  return list.filter((role) => role !== "")
}

function checkerOf<User>(
  data: BetterAuthSessionData<User> | undefined,
  options: BetterAuthSessionOptions<User>,
): (permission: string) => boolean {
  return (permission) => {
    if (data === undefined || data === null) return false
    const asked = (options.permissions ?? betterAuthPermissions)(permission)
    if (asked === undefined) return false
    return rolesOf(data, options.role).some(
      (role) =>
        options.checkRolePermission?.({ role, permissions: asked }) === true ||
        options.roles?.[role]?.authorize(asked).success === true,
    )
  }
}

function organizationOf<User>(data: BetterAuthSessionData<User> | undefined) {
  const id = data?.session.activeOrganizationId
  return isString(id) ? id : undefined
}

/** The tenant is the organization plugin's active organization. */
export function betterAuthSession<User = BetterAuthUser>(
  data: BetterAuthSessionData<User> | undefined,
  options: BetterAuthSessionOptions<User> = {},
): Session<User> {
  return {
    user: data?.user ?? null,
    tenant: organizationOf(data),
    has: checkerOf(data, options),
    ...(options.token ? { token: options.token } : {}),
  }
}

/**
 * The signed-in user with the names in `permissions` (the app's `Permission` object) their roles grant, for `DataLayer`'s `user`:
 * `betterAuthUser(data, Permission, { roles })`. `null` signed out.
 */
export function betterAuthUser<User = BetterAuthUser>(
  data: BetterAuthSessionData<User> | undefined,
  permissions: Readonly<Record<string, string>>,
  options: BetterAuthSessionOptions<User> = {},
): (User & { readonly permissions: readonly string[] }) | null {
  if (data === undefined || data === null) return null
  const has = checkerOf(data, options)
  return { ...data.user, permissions: Object.values(permissions).filter((name) => has(name)) }
}

export async function betterAuthServerSession<User = BetterAuthUser>(
  auth: BetterAuthServerLike<User>,
  headers: Headers,
  options: BetterAuthSessionOptions<User> = {},
): Promise<Session<User>> {
  return betterAuthSession(await auth.api.getSession({ headers }), options)
}
