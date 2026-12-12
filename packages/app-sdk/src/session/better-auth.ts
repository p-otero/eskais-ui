import { isFunction, isRecord, isString } from "../core/guards.ts"
import type { Refusal } from "../core/refusal.ts"
import type { PermissionSubject, Session } from "./session.ts"

export type BetterAuthSessionData<User = BetterAuthUser> = {
  user: User
  session: { activeOrganizationId?: string | null; token?: string; [key: string]: unknown }
} | null

export type BetterAuthUser = { id: string; role?: string | null; [key: string]: unknown }

export type BetterAuthPermissions = Record<string, string[]>

export type BetterAuthRoleLike = {
  authorize(request: BetterAuthPermissions): { success: boolean; error?: string | undefined }
}

export type BetterAuthStoreLike<User = BetterAuthUser> = {
  get(): { data: BetterAuthSessionData<User> | undefined; isPending?: boolean }
  listen?(listener: () => void): () => void
  subscribe?(listener: () => void): () => void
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
  /** `betterAuthPermissions` by default; `undefined` allows the action. */
  permissions?: (action: string, subject?: PermissionSubject) => BetterAuthPermissions | undefined
  /** The refusal's reason when nobody is signed in; a plain `false` without it. */
  signedOut?: string
  /** Unless the access control gave a reason. */
  denied?: string
  token?: () => Promise<string | undefined>
}

const roleSplit = /\s*,\s*/u

/**
 * `customers.block` asks `{ customers: ["block"] }`, `create` on customers `{ customers: ["create"] }`; an action
 * with no resource is `undefined`.
 */
export function betterAuthPermissions(action: string, subject?: PermissionSubject): BetterAuthPermissions | undefined {
  const dot = action.lastIndexOf(".")
  const resource = dot > 0 ? action.slice(0, dot) : subject?.resource
  const verb = dot > 0 ? action.slice(dot + 1) : action
  return resource === undefined || verb === "" ? undefined : { [resource]: [verb] }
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
): Session["can"] {
  return (action, subject) => {
    if (data === undefined || data === null)
      return options.signedOut === undefined ? false : { allowed: false, reason: options.signedOut }
    if (!options.roles && !options.checkRolePermission) return true
    const asked = (options.permissions ?? betterAuthPermissions)(action, subject)
    if (asked === undefined) return true
    let reason: string | undefined
    for (const role of rolesOf(data, options.role)) {
      if (options.checkRolePermission?.({ role, permissions: asked }) === true) return true
      const answer = options.roles?.[role]?.authorize(asked)
      if (answer?.success === true) return true
      reason ??= answer?.error
    }
    const why = options.denied ?? reason
    return why === undefined ? false : ({ allowed: false, reason: why } satisfies Refusal)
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
  const tenant = organizationOf(data)
  return {
    user: data?.user ?? null,
    tenant,
    organization: tenant,
    can: checkerOf(data, options),
    ...(options.token ? { token: options.token } : {}),
  }
}

/** `user`, `tenant` and `can` read the store's latest data. */
export function betterAuthStoreSession<User = BetterAuthUser>(
  store: BetterAuthStoreLike<User>,
  options: BetterAuthSessionOptions<User> = {},
): Session<User> {
  const data = () => store.get().data
  return {
    get user() {
      return data()?.user ?? null
    },
    get tenant() {
      return organizationOf(data())
    },
    get organization() {
      return organizationOf(data())
    },
    can: (action, subject) => checkerOf(data(), options)(action, subject),
    subscribe(listener) {
      if (store.listen) return store.listen(listener)
      let first = true
      return (
        store.subscribe?.(() => {
          if (first) first = false
          else listener()
        }) ?? (() => {})
      )
    },
    ...(options.token ? { token: options.token } : {}),
  }
}

export async function betterAuthServerSession<User = BetterAuthUser>(
  auth: BetterAuthServerLike<User>,
  headers: Headers,
  options: BetterAuthSessionOptions<User> = {},
): Promise<Session<User>> {
  return betterAuthSession(await auth.api.getSession({ headers }), options)
}
