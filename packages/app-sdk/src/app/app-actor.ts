import { assumeType } from "../core/assume.ts"
import { actorAttempt, actorOperations } from "../action/action-call.ts"
import { checkAction, type ActionTarget } from "../action/action.ts"
import type { ActionResult } from "../action/action-result.ts"
import { runGoverned } from "../action/governed.ts"
import type { Audit } from "../audit/audit.ts"
import { AgentPolicy, TargetKind, DecisionKind, ResourceAction } from "../core/constants.ts"
import type { AnyService } from "../core/contracts.ts"
import { ActionRefusedError, combine, type Decision } from "../core/decision.ts"
import { isNumber, isString } from "../core/guards.ts"
import { notAllowedIn, refuseForbidden } from "../core/server-refusal.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actAs, ActorKind } from "../session/actor.ts"
import { createSession, type Session } from "../session/session.ts"
import { withTenant } from "../tenant/tenant.ts"
import { writesOf } from "../core/service-writes.ts"
import {
  describedLimit,
  describeOperation,
  isVerb,
  matching,
  resourceOf,
  type AppDescription,
  type DescribeOptions,
  type Operation,
} from "./app-describe.ts"

import type { On, Checked, CheckOptions, ActorRunOptions, AsOptions, AppActor } from "./app-actor-types.ts"

export type ActorSource = {
  readonly audit: Audit | undefined
  readonly token: (() => Promise<string | undefined>) | undefined
  readonly operations: readonly Operation[]
  /** The permission names the app declares: the only ones a session holds. */
  readonly permissions: Readonly<Record<string, string>>
  serviceOf(resource: { readonly key: string; readonly service: AnyService }): AnyService
}

/** Whether `what` names a resource's verbs rather than an action. */
export const isChecked = (what: Checked): what is readonly [ResourceAction | readonly ResourceAction[], AnyResource] =>
  Array.isArray(what)

const isId = (value: unknown) => isString(value) || isNumber(value)

function verbsOf(given: ResourceAction | readonly ResourceAction[]): readonly ResourceAction[] {
  return isString(given) ? [given] : given
}

function targetOf(on: On): ActionTarget<unknown> {
  if (on === undefined || on === null) return { kind: TargetKind.none }
  if (Array.isArray(on)) return { kind: TargetKind.rows, rows: on }
  return { kind: TargetKind.row, row: on }
}

async function rowsFor(
  resource: AnyResource | undefined,
  service: AnyService | undefined,
  on: On,
  signal: AbortSignal,
): Promise<unknown> {
  if (resource === undefined || service === undefined) return on
  const read = async (value: unknown): Promise<unknown> => {
    if (!isId(value)) return value
    const row: unknown = await service.get(value, { signal })
    return row
  }
  if (Array.isArray(on)) return Promise.all(on.map(read))
  return on === undefined || on === null ? on : read(on)
}

function idsOf(resource: AnyResource, on: On): readonly unknown[] {
  const each = Array.isArray(on) ? on : on === undefined || on === null ? [] : [on]
  return each.map((value): unknown => (isId(value) ? value : resource.idOf(value)))
}

const behind = new WeakMap<object, Session>()
const governed = new WeakMap<object, { audit: Audit | undefined }>()

// Spec: one check per row a check names, so a `can` reads every row.
function rowsOrNone(on: On): readonly unknown[] {
  if (Array.isArray(on)) return on.length === 0 ? [undefined] : on
  return [on === null ? undefined : on]
}

/** Builds the actor `app.as(user, options)` returns. */
export function actorOf<User>(source: ActorSource, user: User | null, options: AsOptions = {}): AppActor<User> {
  const bearer = options.token ?? source.token
  const given = createSession<User>({ user, declared: source.permissions, tenant: options.tenant })
  if (bearer !== undefined) given.token = bearer
  const own = options.tenant === undefined ? given : withTenant(given, options.tenant)
  const agent = options.agent
  const session = agent === undefined ? own : actAs(own, agent, { permissions: agent.grant })
  // Spec: an action with `agent: AgentPolicy.never` isn't among an agent's tools at all.
  const offered =
    agent === undefined
      ? source.operations
      : source.operations.filter((operation) => isVerb(operation) || operation.agent !== AgentPolicy.never)
  const check = (what: Checked, { on }: CheckOptions = {}): Decision => {
    if (!isChecked(what)) return checkAction(what, targetOf(on), { session, notAllowed: notAllowedIn(what.locale) })
    const [verbs, resource] = what
    const context = { session, notAllowed: notAllowedIn(resource.locale) }
    return combine(...verbsOf(verbs).flatMap((verb) => rowsOrNone(on).map((row) => resource.check(verb, row, context))))
  }
  const read = (operation: Operation, on: On, signal: AbortSignal): Promise<On> => {
    const resource = resourceOf(operation)
    return rowsFor(resource, resource ? source.serviceOf(resource) : undefined, on, signal)
  }
  const describe = async (asked: DescribeOptions = {}): Promise<AppDescription> => {
    const found = matching(offered, asked)
    const signal = new AbortController().signal
    const reads = new Map<AnyResource | undefined, Promise<On>>()
    const rowsOn = (operation: Operation) => {
      const resource = resourceOf(operation)
      const known = reads.get(resource) ?? read(operation, asked.on, signal)
      reads.set(resource, known)
      return known
    }
    const operations = await Promise.all(
      found.slice(0, asked.limit ?? describedLimit).map(async (operation) => {
        const described = describeOperation(operation)
        if (asked.on === undefined) return described
        return { ...described, decision: check(operation, { on: await rowsOn(operation) }) }
      }),
    )
    return { operations, total: found.length }
  }
  const attempt = async (
    what: Checked,
    { on, input, signal = new AbortController().signal, check: checks, idempotencyKey }: ActorRunOptions = {},
  ): Promise<unknown> => {
    if (!isChecked(what)) {
      const resource = what.options.resource
      const rows = await rowsFor(resource, resource ? source.serviceOf(resource) : undefined, on, signal)
      const done: unknown = await runGoverned(what, targetOf(rows), input, {
        session,
        notAllowed: notAllowedIn(what.locale),
        signal,
        audit: source.audit,
        check: checks !== false,
        idempotencyKey,
      })
      return done
    }
    const [verbs, resource] = what
    const service = source.serviceOf(resource)
    const [verb = ResourceAction.get] = verbsOf(verbs)
    const rows = checks === false ? undefined : await rowsFor(resource, service, on, signal)
    const decision = rows === undefined ? undefined : check([verb, resource], { on: rows })
    if (decision !== undefined && decision.kind !== DecisionKind.allowed)
      throw new ActionRefusedError(`${resource.key}.${verb}`, decision)
    const context = { signal, session }
    const ids = idsOf(resource, on)
    const each = (write: (id: unknown) => Promise<unknown>) => Promise.all(ids.map(write))
    const call = (): Promise<unknown> => {
      if (verb === ResourceAction.create) return writesOf(service).create(input, context)
      if (verb === ResourceAction.update) return each((id) => writesOf(service).update(id, input, context))
      if (verb === ResourceAction.remove) return writesOf(service).remove({ kind: TargetKind.ids, ids }, context)
      return each((id) => service.get(id, context))
    }
    return call().catch(refuseForbidden(`${resource.key}.${verb}`, resource.locale))
  }
  const run = (what: Checked, runOptions?: ActorRunOptions): Promise<ActionResult<unknown, string>> =>
    attempt(what, runOptions).then(
      (value) => ({ ok: true, value }),
      // Perf: a failure loads its wording on demand, so an app that only runs ships none of it.
      (failure: unknown) =>
        import("./actor-failure.ts").then(({ actorFailure }) =>
          isChecked(what)
            ? actorFailure(failure, undefined, what[1].locale)
            : actorFailure(failure, (error) => what.failureOf(error), what.locale),
        ),
    )
  const { token, subscribe } = session
  const actor: AppActor<User> = {
    get user() {
      return session.user
    },
    get tenant() {
      return session.tenant
    },
    get actors() {
      return session.actors
    },
    get attenuation() {
      return session.attenuation
    },
    has: session.has,
    ...(token ? { token: () => token.call(session) } : {}),
    ...(subscribe ? { subscribe: (listener: () => void) => subscribe.call(session, listener) } : {}),
    actAs: (who, choices) => actAs(session, who, choices),
    kind: agent === undefined ? ActorKind.person : ActorKind.agent,
    check,
    describe,
    [actorOperations]: { operations: offered, read },
    // Workaround: one implementation answers for every action; each resolves with its own `run`'s result.
    run: assumeType<AppActor<User>["run"]>(run),
    // Workaround: the same, rejecting.
    [actorAttempt]: assumeType<AppActor<User>[typeof actorAttempt]>(attempt),
  }
  behind.set(actor, session)
  governed.set(actor, { audit: source.audit })
  return actor
}

/** The audit log an actor's app runs its actions with: none for a session that isn't an actor. */
export function governanceOf(actor: object): { audit: Audit | undefined } {
  return governed.get(actor) ?? { audit: undefined }
}

/**
 * The session an actor reads through: the one the app's `session` gave, the same object for every app that gives it.
 * A layer keys its cache scope and change subscription on it, so an app defined during render keeps both.
 */
export function sessionBehind(actor: Session): Session {
  return behind.get(actor) ?? actor
}
