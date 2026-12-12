import { ResourceAction } from "../core/constants.ts"
import type { CheckContext } from "../core/contracts.ts"
import { isBoolean, isString } from "../core/guards.ts"
import { isRefusal, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import { refusalIn, type Locale, type TextRefusal } from "../i18n/locale.ts"
import { tenantOf } from "../session/scope.ts"
import { withActAs, type PermissionSubject, type Session } from "../session/session.ts"

/** Augment with `{ permissions: typeof permissions }` to type every `requires` with your operations. */
export interface Register {}

/** Any string until permissions are registered. */
export type OperationOf<Registered> = Registered extends { permissions: { readonly operations: infer Ops } }
  ? Ops[keyof Ops] & string
  : string

export type RegisteredOperation = OperationOf<Register>

export type Operations = Readonly<Record<string, string>>

type OperationIn<Ops extends Operations> = Ops[keyof Ops] & string

/** The grants key for every resource. */
export const GrantScope = { everyResource: "*" } as const
export type GrantScope = (typeof GrantScope)[keyof typeof GrantScope]

export type PermissionContext<Claims, Operation extends string> = {
  readonly claims: Claims
  readonly roles: readonly string[]
  /** The active tenant's id, `undefined` outside one: roles and rules may differ per tenant. */
  readonly tenant: string | undefined
  readonly operation: Operation
  /** `undefined` for a page or a global action. */
  readonly resource: string | undefined
  /** A built-in use, an action's operation or a nav item's `can`. */
  readonly use: string
}

/** A refusal's message reason is worded in the session's locale. */
export type PermissionAnswer = boolean | Refusal | TextRefusal

type RowRule<Claims, Operation extends string, Row> = {
  // Spec: method syntax checks parameters bivariantly, so a rule may name its resource's row: `(ctx, row?: Order)`.
  rule(context: PermissionContext<Claims, Operation>, row: Row | undefined): PermissionAnswer
}["rule"]

/** Without a row it answers for the resource as a whole; with one, for that record. */
export type PermissionRule<Claims, Operation extends string, Row = unknown> = boolean | RowRule<Claims, Operation, Row>

export type OperationRules<Claims, Operation extends string> = {
  // oxlint-disable-next-line typescript/no-explicit-any -- each resource's rules name their own row type
  readonly [Key in Operation]?: PermissionRule<Claims, Operation, any>
}

/** An operation a resource's rule names needs both a role that grants it and the rule. */
export type PermissionRules<Claims, Operation extends string> = {
  readonly roles?: Readonly<Record<string, OperationRules<Claims, Operation>>>
  /**
   * By role, what it answers for an operation its `roles` entry doesn't name, so one reason covers them all:
   * `{ viewer: readOnly }`. A role without one refuses such an operation with `notAllowed`.
   */
  readonly otherwise?: Readonly<Record<string, PermissionRule<Claims, Operation>>>
  readonly resources?: Readonly<Record<string, OperationRules<Claims, Operation>>>
}

export type PermissionUses<Operation extends string> = Readonly<
  Partial<Record<ResourceAction | (string & {}), Operation>>
>

/** By resource key; `GrantScope.everyResource` for all of them. */
export type Grants<Operation extends string> = Readonly<Record<string, readonly Operation[]>>

export type PermissionsOptions<Ops extends Operations, Claims> = {
  operations: Ops
  uses: PermissionUses<OperationIn<Ops>>
  /** `tenant` is the active one, so a person's roles can differ per tenant: `claims.tenants[tenant]?.roles`. */
  roles?: (claims: Claims, tenant: string | undefined) => string | readonly string[] | undefined
  /** Added to what the roles grant, in the active tenant. */
  grants?: (claims: Claims, tenant: string | undefined) => Grants<OperationIn<Ops>> | undefined
  rules?: PermissionRules<Claims, OperationIn<Ops>>
}

export type PermissionTarget = { resource?: string | { readonly key: string } | undefined; row?: unknown }

export type GrantedPermissions<Claims, Operation extends string> = {
  readonly claims: Claims
  /** @deprecated Pass `{ notAllowed }`. */
  check(operation: Operation, target: PermissionTarget | undefined, notAllowed: string): Allowed
  /** The claims are the subject, so the context holds only the refusal text. */
  check(operation: Operation, target?: PermissionTarget, context?: Pick<CheckContext, "notAllowed">): Allowed
  can(use: string, subject?: PermissionSubject): boolean | Refusal
}

/** JSON, so a server component can pass it down. */
export type SessionPayload<User, Claims> = {
  user: User | null
  claims: Claims
  tenant?: string | undefined
  /** @deprecated Pass `tenant`. */
  organization?: string | undefined
}

export type PermissionSessionOptions<User, Claims> = SessionPayload<User, Claims> & {
  token?: () => Promise<string | undefined>
  subscribe?: (listener: () => void) => () => void
  /** Default the app's language. */
  locale?: Locale | undefined
}

export type PermissionSession<User, Claims> = Session<User> & { readonly claims: Claims }

export type Permissions<Ops extends Operations, Claims> = {
  readonly operations: Ops
  readonly options: PermissionsOptions<Ops, Claims>
  /** `undefined` when nothing maps the use. */
  operationOf(use: string): OperationIn<Ops> | undefined
  check(
    operation: OperationIn<Ops>,
    target: PermissionTarget & {
      claims: Claims
      locale?: Locale | undefined
      notAllowed?: string
      tenant?: string | undefined
    },
  ): Allowed
  /** In the tenant `tenant`, whose roles `roles` reads. */
  for(claims: Claims, locale?: Locale, tenant?: string): GrantedPermissions<Claims, OperationIn<Ops>>
  session<User>(options: PermissionSessionOptions<User, Claims>): PermissionSession<User, Claims>
}

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: the permissions of any app, whatever its claims; `defineApp` only reads them.
export type AnyPermissions = Permissions<Operations, any>

const fallbackUse: Readonly<Partial<Record<string, ResourceAction>>> = {
  [ResourceAction.get]: ResourceAction.list,
  [ResourceAction.restore]: ResourceAction.remove,
  [ResourceAction.import]: ResourceAction.create,
}

function keyOf(resource: PermissionTarget["resource"]) {
  if (resource === undefined) return undefined
  return isString(resource) ? resource : resource.key
}

function rolesOf(given: string | readonly string[] | undefined): readonly string[] {
  if (given === undefined) return []
  return isString(given) ? [given] : given
}

/** Any of the roles passes. */
export function hasRole(...roles: readonly string[]) {
  return (context: { readonly roles: readonly string[] }): boolean => context.roles.some((role) => roles.includes(role))
}

export function definePermissions<const Ops extends Operations, Claims = unknown>(
  options: PermissionsOptions<Ops, Claims>,
): Permissions<Ops, Claims> {
  type Operation = OperationIn<Ops>
  const declared = new Set<string>(Object.values(options.operations))
  const isOperation = (value: string): value is Operation => declared.has(value)
  const roleRules = options.rules?.roles
  const otherwise = options.rules?.otherwise
  const resourceRules = options.rules?.resources
  const byRole = roleRules !== undefined || otherwise !== undefined || options.grants !== undefined

  function operationOf(use: string): Operation | undefined {
    const mapped = options.uses[use]
    if (mapped !== undefined) return mapped
    if (isOperation(use)) return use
    const fallback = fallbackUse[use]
    return fallback === undefined ? undefined : options.uses[fallback]
  }

  function decide(
    claims: Claims,
    tenant: string | undefined,
    use: string,
    operation: Operation,
    resource: string | undefined,
    row: unknown,
    locale: Locale | undefined,
  ): boolean | Refusal {
    const roles = rolesOf(options.roles?.(claims, tenant))
    const context: PermissionContext<Claims, Operation> = { claims, roles, tenant, operation, resource, use }
    const answer = (rule: PermissionRule<Claims, Operation> | undefined) => {
      if (rule === undefined || isBoolean(rule)) return rule
      return refusalIn(rule(context, row), locale)
    }
    if (byRole) {
      const sent = options.grants?.(claims, tenant)
      const fromServer =
        sent !== undefined &&
        [resource ?? GrantScope.everyResource, GrantScope.everyResource].some(
          (scope) => sent[scope]?.includes(operation) === true,
        )
      if (!fromServer) {
        const answers = roles.map((role) => answer(roleRules?.[role]?.[operation] ?? otherwise?.[role]))
        if (!answers.includes(true)) return answers.find(isRefusal) ?? false
      }
    }
    const own = resource === undefined ? undefined : answer(resourceRules?.[resource]?.[operation])
    return own === undefined ? true : own
  }

  function granted(claims: Claims, locale?: Locale, tenant?: string): GrantedPermissions<Claims, Operation> {
    return {
      claims,
      check: (
        operation: Operation,
        target: PermissionTarget = {},
        context?: string | Pick<CheckContext, "notAllowed">,
      ) =>
        toAllowed(
          decide(claims, tenant, operation, operation, keyOf(target.resource), target.row, locale),
          (isString(context) ? context : context?.notAllowed) ?? "",
        ),
      can(use, subject) {
        const operation = operationOf(use)
        if (operation === undefined) return false
        return decide(claims, tenant, use, operation, subject?.resource, subject?.row, locale)
      },
    }
  }

  return {
    operations: options.operations,
    options,
    operationOf,
    check: (operation, target) =>
      granted(target.claims, target.locale, target.tenant).check(operation, target, { notAllowed: target.notAllowed }),
    for: granted,
    session<User>(given: PermissionSessionOptions<User, Claims>): PermissionSession<User, Claims> {
      const tenant = given.tenant ?? given.organization
      const answers = granted(given.claims, given.locale, tenant)
      const session: PermissionSession<User, Claims> = {
        user: given.user,
        claims: given.claims,
        tenant,
        organization: tenant,
        can: answers.can,
        ...(given.token ? { token: given.token } : {}),
        ...(given.subscribe ? { subscribe: given.subscribe } : {}),
      }
      withActAs(session)
      return session
    },
  }
}

export function allows(
  session: Session | undefined,
  operation: string | undefined,
  target: PermissionTarget = {},
  notAllowed = "",
): Allowed {
  if (operation === undefined || session === undefined) return true
  const resource = keyOf(target.resource)
  const subject =
    resource === undefined ? undefined : { resource, ...(target.row === undefined ? {} : { row: target.row }) }
  return toAllowed(session.can(operation, subject), notAllowed)
}

export function permitted<Item extends { readonly requires?: string | undefined }>(
  items: readonly Item[],
  session: Session | undefined,
  resource: string | { readonly key: string },
): Item[] {
  return items.filter((item) => allows(session, item.requires, { resource }) === true)
}

export function sessionPayload<User, Claims>(
  session: PermissionSession<User, Claims> | undefined,
): SessionPayload<User, Claims> | null {
  if (session === undefined) return null
  const tenant = tenantOf(session)
  return {
    user: session.user,
    claims: session.claims,
    ...(tenant === undefined ? {} : { tenant, organization: tenant }),
  }
}
