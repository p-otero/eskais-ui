import { ResourceAction } from "../core/constants.ts"
import { isBoolean, isString } from "../core/guards.ts"
import { isRefusal, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import { refusalIn, type Locale, type TextRefusal } from "../i18n/locale.ts"
import type { PermissionSubject, Session } from "../session/session.ts"

/**
 * Augment it once per app to type every `requires` (actions, columns, fields) with your operations:
 * `declare module "@eskais/app-sdk" { interface Register { permissions: typeof permissions } }`.
 */
export interface Register {}

/** The operations of a `Register`-like type: its permissions' vocabulary, or any string before one is registered. */
export type OperationOf<Registered> = Registered extends { permissions: { readonly operations: infer Ops } }
  ? Ops[keyof Ops] & string
  : string

/** The operations `requires` accepts: the registered permissions' vocabulary, or any string. */
export type RegisteredOperation = OperationOf<Register>

/** An app's vocabulary of operations, as an `as const` object: `{ read: "read", write: "write" }`. */
export type Operations = Readonly<Record<string, string>>

type OperationIn<Ops extends Operations> = Ops[keyof Ops] & string

/** The key of a server's grants that holds what applies to every resource. */
export const GrantScope = { everyResource: "*" } as const
export type GrantScope = (typeof GrantScope)[keyof typeof GrantScope]

export type PermissionContext<Claims, Operation extends string> = {
  readonly claims: Claims
  readonly roles: readonly string[]
  readonly operation: Operation
  /** The resource asked about; `undefined` for a page or a global action. */
  readonly resource: string | undefined
  /** What was asked: a built-in use (`update`), an action's operation or a nav item's `can`. */
  readonly use: string
}

/** A rule's answer: a refusal's reason may be a message (`msg("orders.ownOnly")`), worded in the session's locale. */
export type PermissionAnswer = boolean | Refusal | TextRefusal

type RowRule<Claims, Operation extends string, Row> = {
  // Spec: method syntax checks parameters bivariantly, so a rule may name its resource's row: `(ctx, row?: Order)`.
  rule(context: PermissionContext<Claims, Operation>, row: Row | undefined): PermissionAnswer
}["rule"]

/**
 * `true` or `false`, or a function of the context and the row. Without a row it answers for the resource as a whole
 * (the New button, a column, a route); with one, for that record (its menu, its edit form, an action on it).
 */
export type PermissionRule<Claims, Operation extends string, Row = unknown> = boolean | RowRule<Claims, Operation, Row>

export type OperationRules<Claims, Operation extends string> = {
  // oxlint-disable-next-line typescript/no-explicit-any -- each resource's rules name their own row type
  readonly [Key in Operation]?: PermissionRule<Claims, Operation, any>
}

/**
 * `roles` grant operations everywhere, by role. `resources` narrow them for one resource: an operation a resource's
 * rule names needs both a role that grants it and the rule.
 */
export type PermissionRules<Claims, Operation extends string> = {
  readonly roles?: Readonly<Record<string, OperationRules<Claims, Operation>>>
  readonly resources?: Readonly<Record<string, OperationRules<Claims, Operation>>>
}

/** Which operation each use needs: the built-in ones (`create`, `list`…) and any action id or nav `can`. */
export type PermissionUses<Operation extends string> = Readonly<
  Partial<Record<ResourceAction | (string & {}), Operation>>
>

/** Operations a server granted, by resource key, `GrantScope.everyResource` for all of them: `{ orders: ["approve"] }`. */
export type Grants<Operation extends string> = Readonly<Record<string, readonly Operation[]>>

export type PermissionsOptions<Ops extends Operations, Claims> = {
  operations: Ops
  uses: PermissionUses<OperationIn<Ops>>
  /** The roles in the claims, for `rules.roles`. */
  roles?: (claims: Claims) => string | readonly string[] | undefined
  /** Operations the server granted in the claims, besides what the roles grant. */
  grants?: (claims: Claims) => Grants<OperationIn<Ops>> | undefined
  rules?: PermissionRules<Claims, OperationIn<Ops>>
}

/** What a check is about: a resource (its key or the resource) and, for a record, the row. */
export type PermissionTarget = { resource?: string | { readonly key: string } | undefined; row?: unknown }

/** The permissions of one set of claims. `can` is a `Session`'s; `check` asks for an operation by name. */
export type GrantedPermissions<Claims, Operation extends string> = {
  readonly claims: Claims
  check(operation: Operation, target?: PermissionTarget, notAllowed?: string): Allowed
  can(use: string, subject?: PermissionSubject): boolean | Refusal
}

/** What the browser needs to rebuild a session the server made: JSON, so a server component can pass it down. */
export type SessionPayload<User, Claims> = {
  user: User | null
  claims: Claims
  organization?: string | undefined
}

export type PermissionSessionOptions<User, Claims> = SessionPayload<User, Claims> & {
  token?: () => Promise<string | undefined>
  subscribe?: (listener: () => void) => () => void
  /** Words the rules' message refusals. */
  locale?: Locale | undefined
}

export type PermissionSession<User, Claims> = Session<User> & { readonly claims: Claims }

export type Permissions<Ops extends Operations, Claims> = {
  readonly operations: Ops
  readonly options: PermissionsOptions<Ops, Claims>
  /** The operation a use needs, or `undefined` when nothing maps it. */
  operationOf(use: string): OperationIn<Ops> | undefined
  check(
    operation: OperationIn<Ops>,
    target: PermissionTarget & { claims: Claims; locale?: Locale | undefined; notAllowed?: string },
  ): Allowed
  for(claims: Claims, locale?: Locale): GrantedPermissions<Claims, OperationIn<Ops>>
  /** A `Session` whose `can` answers from these permissions: on the server with the request's claims, or hydrated. */
  session<User>(options: PermissionSessionOptions<User, Claims>): PermissionSession<User, Claims>
}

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

/**
 * A role check for a rule: `approve: hasRole("manager")`. Any of the roles passes.
 */
export function hasRole(...roles: readonly string[]) {
  return (context: { readonly roles: readonly string[] }): boolean => context.roles.some((role) => roles.includes(role))
}

/**
 * An app's permissions over its own vocabulary of operations. `uses` says which operation each built-in use needs,
 * `rules` grant operations by role and narrow them by resource, per row when a rule is a function. Its `session`
 * answers every `can` the blocks, routes and agents ask.
 */
export function definePermissions<const Ops extends Operations, Claims = unknown>(
  options: PermissionsOptions<Ops, Claims>,
): Permissions<Ops, Claims> {
  type Operation = OperationIn<Ops>
  const declared = new Set<string>(Object.values(options.operations))
  const isOperation = (value: string): value is Operation => declared.has(value)
  const roleRules = options.rules?.roles
  const resourceRules = options.rules?.resources
  const byRole = roleRules !== undefined || options.grants !== undefined

  function operationOf(use: string): Operation | undefined {
    const mapped = options.uses[use]
    if (mapped !== undefined) return mapped
    if (isOperation(use)) return use
    const fallback = fallbackUse[use]
    return fallback === undefined ? undefined : options.uses[fallback]
  }

  function decide(
    claims: Claims,
    use: string,
    operation: Operation,
    resource: string | undefined,
    row: unknown,
    locale: Locale | undefined,
  ): boolean | Refusal {
    const roles = rolesOf(options.roles?.(claims))
    const context: PermissionContext<Claims, Operation> = { claims, roles, operation, resource, use }
    const answer = (rule: PermissionRule<Claims, Operation> | undefined) => {
      if (rule === undefined || isBoolean(rule)) return rule
      return refusalIn(rule(context, row), locale)
    }
    if (byRole) {
      const sent = options.grants?.(claims)
      const fromServer =
        sent !== undefined &&
        [resource ?? GrantScope.everyResource, GrantScope.everyResource].some(
          (scope) => sent[scope]?.includes(operation) === true,
        )
      if (!fromServer) {
        const answers = roles.map((role) => answer(roleRules?.[role]?.[operation]))
        if (!answers.includes(true)) return answers.find(isRefusal) ?? false
      }
    }
    const own = resource === undefined ? undefined : answer(resourceRules?.[resource]?.[operation])
    return own === undefined ? true : own
  }

  function granted(claims: Claims, locale?: Locale): GrantedPermissions<Claims, Operation> {
    return {
      claims,
      check: (operation, target = {}, notAllowed = "") =>
        toAllowed(decide(claims, operation, operation, keyOf(target.resource), target.row, locale), notAllowed),
      can(use, subject) {
        const operation = operationOf(use)
        if (operation === undefined) return false
        return decide(claims, use, operation, subject?.resource, subject?.row, locale)
      },
    }
  }

  return {
    operations: options.operations,
    options,
    operationOf,
    check: (operation, target) =>
      granted(target.claims, target.locale).check(operation, target, target.notAllowed ?? ""),
    for: granted,
    session<User>(given: PermissionSessionOptions<User, Claims>): PermissionSession<User, Claims> {
      const answers = granted(given.claims, given.locale)
      return {
        user: given.user,
        claims: given.claims,
        organization: given.organization,
        can: answers.can,
        ...(given.token ? { token: given.token } : {}),
        ...(given.subscribe ? { subscribe: given.subscribe } : {}),
      }
    },
  }
}

/** Whether `session` allows `operation` on the resource (and row): a column, a field or a button that `requires` it. */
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

/** The items whose `requires` the session allows on the resource: columns, fields, sections. */
export function permitted<Item extends { readonly requires?: string | undefined }>(
  items: readonly Item[],
  session: Session | undefined,
  resource: string | { readonly key: string },
): Item[] {
  return items.filter((item) => allows(session, item.requires, { resource }) === true)
}

/** The JSON a server component passes the browser for `permissions.session(payload)`. */
export function sessionPayload<User, Claims>(
  session: PermissionSession<User, Claims> | undefined,
): SessionPayload<User, Claims> | null {
  if (session === undefined) return null
  return {
    user: session.user,
    claims: session.claims,
    ...(session.organization === undefined ? {} : { organization: session.organization }),
  }
}
