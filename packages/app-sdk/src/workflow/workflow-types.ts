import { type Action, type AnyAction } from "../action/action.ts"
import type { ActionAsks, ActionConfirmDef, Hiding, InputFields, InputOf, RunScope } from "../action/action-options.ts"
import type { OutcomeReply } from "../action/action-outcome.ts"
import { type ActionRequest, type ActionRequestCall } from "../action/action-request.ts"
import { ActionScope, Idempotency } from "../core/constants.ts"
import type { CallContext, CheckContext } from "../core/contracts.ts"
import { type Decision } from "../core/decision.ts"
import { type Locale, type Text } from "../i18n/locale.ts"
import type { AnyResource, Resource, ToneName } from "../resource/resource-types.ts"
import type { CanAnswer, CanContext } from "../permissions/permissions.ts"
import type { Values } from "../values/values.ts"
import type { Shortcut } from "../navigation/shortcut-keys.ts"

/**
 * The backend's endpoint for a transition, `{ path: "{id}/approve" }`, as an action's `request`. Its `body` function
 * also gets the state it goes `to`.
 */
export type TransitionRequest<T, V extends string, I = unknown> = ActionRequest<
  T,
  I,
  unknown,
  ActionRequestCall<T> & { readonly to: V }
>

/** `In` is its `input`, field functions; `H` the fields its `hidden` rules may leave out, optional in `run`. */
export type TransitionDef<T, V extends string, In = void, H extends PropertyKey = never> = ActionAsks<
  T,
  In,
  typeof ActionScope.row,
  H
> & {
  from: readonly V[]
  to: V
  /** Default `resources.<key>.actions.<transition>` in the locale, else "Move to <state>". */
  label?: Text
  description?: Text
  /** After the state, as an action's `can`: `({ has }) => has(Permission.ordersApprove)` or `({ row }) => row?.can?.approve`. */
  can?: (context: CanContext & { readonly row: T }) => CanAnswer
  /** A `tone: "destructive"` confirmation makes the transition destructive: agents need a person's approval. */
  confirm?: boolean | ActionConfirmDef
  /** Default the service's update of the field to `to` and of the input's fields, with the row's version. */
  run?(row: T, input: InputOf<In, H>, context: CallContext): Promise<unknown>
  /** Its own endpoint, over the workflow's `request`; the body is the input. A `run` goes before either. */
  request?: TransitionRequest<T, V, InputOf<In, H>>
  /** Also on a selection, each row moving on its own: the selection bar offers it. */
  bulk?: boolean
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[])
  /** Its done notice's words, as an action's `success`. */
  success?: OutcomeReply<unknown, T, unknown, RunScope>
  shortcut?: Shortcut
  /** `Idempotency.idempotent` for the default `run`, which sets a value; none for your own. */
  idempotency?: Idempotency
}

/** Each transition's input by its name. */
export type TransitionInputs = Readonly<Record<string, unknown>>

/** What each transition declares, by its name: only whether it has a `hidden` is read. */
export type TransitionShapes = Readonly<Record<string, unknown>>

/**
 * The fields the transition `Name` may go without: `H`, those any transition's `hidden` names, where it has one.
 */
// Workaround: TypeScript infers a mapped entry's keys and not those of an object of functions inside it, so two
// transitions with a `hidden` each share their names: a type that asks, never one that says a hidden value is there.
export type HidesOf<Shapes, Name, H extends PropertyKey> = Name extends keyof Shapes
  ? "hidden" extends keyof Shapes[Name]
    ? H
    : never
  : never

/** The transitions by their name, each over its own input. */
export type Transitions<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  readonly [Name in keyof Inputs]: TransitionDef<T, V, Inputs[Name], HidesOf<Shapes, Name, H>>
}

/** Spec: what `Shapes` and `H` are read from; it says nothing of its own about a transition. */
export type ReadShapes<Shapes, H extends PropertyKey> = {
  readonly [Name in keyof Shapes]: { readonly [Key in keyof Shapes[Name]]: unknown }
} & Readonly<Record<string, Hiding<H> & { readonly [Key in keyof TransitionDef<unknown, string, unknown>]?: unknown }>>

export type WorkflowOptions<
  T,
  Id,
  F,
  V extends string,
  Inputs extends TransitionInputs,
  Field extends keyof T & string = keyof T & string,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  resource: Resource<T, Id, F>
  /** The resource's field that holds the state: a `choice`, whose values are the states. */
  field: Field
  /** Over the field's own values, for a field that isn't a `choice` of a `defineValues`. */
  states?: Values<V>
  /** Without it, every state goes to every other: one transition per state, named by its value. */
  transitions?: Transitions<T, NoInfer<V>, Inputs, Shapes, H>
  /** Nothing leaves them. */
  final?: readonly NoInfer<V>[]
  /**
   * One endpoint every transition goes to, `{ path: "{id}/move" }`: the body is the state by the `field`'s name, then
   * the input. A transition's own `request` or `run` goes before it.
   */
  request?: TransitionRequest<T, NoInfer<V>>
}

/** What `move` takes: the state to go to and the input of the transition that reaches it. */
export type MoveInput = { to: string } & Readonly<Record<string, unknown>>

export type WorkflowStep<T, V extends string = string, Name extends string = string> = {
  /** The transition's name. */
  readonly id: Name
  readonly action: Action<T, unknown, unknown>
  readonly to: V
  readonly label: string
  readonly toLabel: string
  readonly tone: ToneName | undefined
  readonly decision: Decision
  readonly reason: string | undefined
  readonly destructive: boolean
  /** It asks for input first. */
  readonly asks: boolean
}

export type Workflow<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  /** What `defineWorkflow` was given. */
  // oxlint-disable-next-line typescript/no-explicit-any -- the resource's id and filter types aren't part of the workflow's type; nothing reads them through it
  readonly options: WorkflowOptions<T, any, any, V, Inputs, keyof T & string, Shapes, H>
  readonly resource: AnyResource
  readonly field: string
  readonly states: Values<V>
  readonly final: readonly V[]
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Workflow<T, V, Inputs, Shapes, H>
  /** One `defineAction` per transition, `<resource>.<transition>`. */
  readonly actions: {
    readonly [Name in keyof Inputs]: Action<
      T,
      InputOf<Inputs[Name], HidesOf<Shapes, Name, H>>,
      unknown,
      never,
      InputFields<Inputs[Name]>
    >
  }
  /** `<resource>.set<Field>`: any transition by its target, `{ to, ...input }`; for agents and boards. */
  readonly move: Action<T, MoveInput, unknown>
  /** The transitions' actions, then `move`: for a resource's `actions`. */
  all(): readonly AnyAction[]
  stateOf(row: T): V | undefined
  is(row: T, state: V): boolean
  label(row: T): string
  tone(row: T): ToneName | undefined
  /** The transitions that leave the row's state, each allowed or with why not. */
  steps(row: T, context?: CheckContext): readonly WorkflowStep<T, V, keyof Inputs & string>[]
  /** The transition that takes the row to `to`: the first allowed, else the first, with why not. */
  stepTo(row: T, to: string, context?: CheckContext): WorkflowStep<T, V, keyof Inputs & string> | undefined
  /** Whether a transition takes the row to `to`: a board's `accepts`. */
  checkMove(row: T, to: string, context?: CheckContext): Decision
}
