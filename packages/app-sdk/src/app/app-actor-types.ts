import { actionCall, actorAttempt, actorOperations } from "../action/action-call.ts"
import type { Action, AnyAction } from "../action/action.ts"
import type { ActionResult } from "../action/action-result.ts"
import type { ResourceAction } from "../core/constants.ts"
import type { Decision } from "../core/decision.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { RowOf } from "../resource/resource-types.ts"
import type { ActorKind, AgentIdentity, AgentPermissions } from "../session/actor.ts"
import type { Session } from "../session/session.ts"
import type { AppDescription, DescribeOptions, Operation } from "./app-describe.ts"

declare const inputRequired: unique symbol

// Spec: an action without input, or one whose input is any (a workflow step's), runs without `input`.
type InputOptional<I> = [I] extends [void | undefined]
  ? unknown
  : unknown extends I
    ? unknown
    : { readonly [inputRequired]: true }

/** A row, its id, rows or ids for a bulk run, or nothing for a global action or a header button. */
export type On = unknown

/** An action, or a resource's verbs: `refund`, `["update", orders]`, `[["update", "remove"], orders]`. */
export type Checked = AnyAction | Verbs

/** A resource's verbs: `["update", orders]`, `[["update", "remove"], orders]`. */
export type Verbs = readonly [ResourceAction | readonly ResourceAction[], AnyResource]

type VerbValue<Verb, Row> = Verb extends typeof ResourceAction.create
  ? Row
  : Verb extends typeof ResourceAction.remove
    ? unknown
    : Verb extends ResourceAction
      ? Row[]
      : unknown

/** What a run gives: the action's result, or what the resource's service answered (each row for `update`). */
export type RunValue<What> = What extends { readonly [actionCall]: (...args: never[]) => Promise<infer R> }
  ? R
  : What extends readonly [infer Verb, infer Owner]
    ? VerbValue<Verb, RowOf<Owner>>
    : unknown

/** The keys of `what`'s own `errors`: none for a resource's verbs. */
// oxlint-disable-next-line typescript/no-explicit-any -- Spec: an action of any target, input and result declares its errors alike.
export type ErrorsOf<What> = What extends Action<any, any, any, infer E> ? E : never

/** What `on` takes for `what`: its row, the row's id, rows or ids. */
export type OnFor<What> =
  // oxlint-disable-next-line typescript/no-explicit-any -- Spec: the row is the target, whatever the input, result and errors.
  What extends Action<infer T, any, any, any>
    ? TargetOf<T>
    : What extends readonly [unknown, infer Owner]
      ? TargetOf<RowOf<Owner>>
      : On

/** What `input` takes for `what`: the action's input, nothing for one without; a resource's verbs take any. */
export type InputFor<What> =
  // oxlint-disable-next-line typescript/no-explicit-any -- Spec: the input is the action's, whatever the target, result and errors.
  What extends Action<any, infer I, any, any> ? ([I] extends [void] ? undefined : I) : unknown

/** `check`'s options for `what`, its `on` typed by it. */
export type CheckOptionsFor<What> = { on?: OnFor<What> }

/** Ids for `on`: `run` reads their rows first. */
export type Ids = string | number | readonly (string | number)[]

/** `check`'s options for `what`: the rows it already has, or nothing. */
export type CheckRowsFor<What> = { on?: Exclude<OnFor<What>, Ids> }

/** What `run` resolves with, never rejecting: `{ ok: true, value }`, or why not with its sentence. */
export type RunResult<What> = ActionResult<RunValue<What>, ErrorsOf<What>>

export type CheckOptions = {
  /** The row, its id, rows or ids; nothing for a global action. */
  on?: On
}

/** A row of `T`, its id, rows or ids. */
export type TargetOf<T> = T | string | number | readonly (T | string | number)[]

type RunOptionsBase = Omit<ActorRunOptions, keyof CheckOptions>

/** `run`'s options for an action of rows `T` and input `I`: the input required unless the action takes none. */
export type ActionRunOptions<T, I> = RunOptionsBase &
  ([I] extends [void] ? { on?: TargetOf<T>; input?: undefined } : { on?: TargetOf<T>; input: I })

export type ActorRunOptions = CheckOptions & {
  /** What the action runs with, parsed by its schema. */
  input?: unknown
  signal?: AbortSignal | undefined
  /**
   * `false` runs it without the checks: a script or a seed. The input is still parsed, and the audit records the run
   * as unchecked.
   */
  check?: false | undefined
  /** The same on every retry of one run, for an `Idempotency.key` action: a new one per run by default. */
  idempotencyKey?: string | undefined
}

/** The agent that acts for the person: never more than its person, `grant` narrowing it further. */
export type AppAgent = AgentIdentity & { grant?: AgentPermissions | undefined }

export type AsOptions = {
  agent?: AppAgent | undefined
  /** The active tenant's id: every request and cached read is scoped to it. */
  tenant?: string | undefined
  /** This person's bearer token, over the app's `token`: a server's, from the request it answers. */
  token?: (() => Promise<string | undefined>) | undefined
}

/** Someone the app acts as: the session, with the verbs that decide and run as them. */
export type AppActor<User = unknown> = Session<User> & {
  readonly kind: ActorKind
  /**
   * What `can` answers for `what` on the rows in `on`: a `Decision`, never a throw. It decides on the rows it's given:
   * advisory, for the screen, since the server decides every call again.
   */
  check<What extends Checked>(what: What, options?: CheckRowsFor<What>): Decision
  /**
   * The one way an action runs: input parsed (a field error sends nothing), checks, concurrency, the call, a 403 as the
   * server's decision, a 202 as pending, the audit entry. `what` is an action or a resource's `create`, `update` or
   * `remove`; ids in `on` are read first. Never rejects: `{ ok: true, value }`, or `{ ok: false, reason, message }`.
   */
  run<T, I, R, E extends string | number>(
    what: Action<T, I, R, E> & InputOptional<I>,
    options?: RunOptionsBase & { on?: TargetOf<NoInfer<T>>; input?: undefined },
  ): Promise<ActionResult<R, E>>
  run<T, I, R, E extends string | number>(
    what: Action<T, I, R, E>,
    options: RunOptionsBase & { on?: TargetOf<NoInfer<T>>; input: NoInfer<I> },
  ): Promise<ActionResult<R, E>>
  run<What extends Verbs>(
    what: What,
    options?: Omit<ActorRunOptions, "on"> & { on?: OnFor<What> },
  ): Promise<RunResult<What>>
  /** `run` that rejects with the failure, for App SDK's own parts. */
  readonly [actorAttempt]: {
    <T, I, R, E extends string | number>(what: Action<T, I, R, E>, options?: ActorRunOptions): Promise<R>
    <What extends Checked>(what: What, options?: ActorRunOptions): Promise<RunValue<What>>
  }
  /** What the app offers, as an agent reads it: the first 100, `text` finds the rest; with `on`, each one's decision. */
  describe(options?: DescribeOptions): Promise<AppDescription>
  readonly [actorOperations]: {
    readonly operations: readonly Operation[]
    read(operation: Operation, on: On, signal: AbortSignal): Promise<On>
  }
}
