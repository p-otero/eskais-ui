import type { ActionScope, FeedbackPlace } from "../core/constants.ts"
import { inProduction } from "../core/development.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import type { AppError } from "../errors/define-errors.ts"
import { ActionRefusedError, tookTheCall } from "../core/decision.ts"
import { localeOr } from "../i18n/current-locale.ts"
import { isMessageRef, lookup, messageText, type Locale, type MessageRef, type Text } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { ActionOn } from "./action-on.ts"
import type { AnyAction } from "./action.ts"

/** A notice's words: a string, a message (`msg("orders.refunded")`), or `false` for no notice. */
export type OutcomeText = string | MessageRef | false

/** Runs another action from a `success` or `error`, through its own path: its `can`, form, confirmation and agent policy. */
export type OutcomeRun = (action: AnyAction, options?: { on?: ActionOn<unknown>; input?: unknown }) => void

type OutcomeRow<T, S> = [S] extends [typeof ActionScope.global]
  ? unknown
  : { readonly row: [S] extends [typeof ActionScope.row] ? T : T | undefined }

/**
 * What a `success` or `error` function gets beside the value: the row it ran on (none for a global action), its input,
 * and the screen's ways on, `navigate` through the app's router and `run` for another action.
 */
export type OutcomeContext<T, I, S> = OutcomeRow<T, S> & {
  readonly input: I
  readonly navigate: (to: string) => void
  readonly run: OutcomeRun
}

/** Words for a run's end: a text, `false` for none, or a function of the value and the context that returns one. */
export type OutcomeReply<V, T, I, S> = OutcomeText | ((value: V, context: OutcomeContext<T, I, S>) => OutcomeText)

/** A reply of any action, as the package keeps it. */
export type AnyOutcomeReply = OutcomeText | ((value: never, context: never) => OutcomeText)

type Characters<S extends string, Each = never> = S extends `${infer First}${infer Rest}`
  ? Characters<Rest, Each | First>
  : Each
type Letter = Characters<"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_">

// Spec: TypeScript infers no type argument once one is given, so a named key would vanish from `run`'s reasons.
type NameTheErrorKeys = "name the error keys as the fourth type argument, or leave the type arguments out"

/**
 * What an action says when it fails: one reply for every error, or one per HTTP status (`409`) or backend code
 * (`overTotal`), each a `reason` of `run`'s result. The code wins over the status.
 */
export type ActionErrorReplies<E extends string | number, T, I, S> =
  | OutcomeReply<AppError, T, I, S>
  | ([E] extends [never]
      ? { readonly [status: number]: OutcomeReply<AppError, T, I, S> } & {
          readonly [name: `${Letter}${string}`]: NameTheErrorKeys
        }
      : { readonly [K in E]: OutcomeReply<AppError, T, I, S> })

/** How a run's end shows when its action says nothing of its own: its words and where. */
export type FeedbackPolicy = { message?: Text; place?: FeedbackPlace }

/** `defineApp`'s `feedback`: the catalog's `done` and `failed` as toasts by default. */
export type AppFeedback = { success?: FeedbackPolicy; error?: FeedbackPolicy }

/** The screen's ways on from a reply: `navigate` through the app's router, `run` for another action. */
export type OutcomeWays = { readonly navigate: (to: string) => void; readonly run: OutcomeRun }

/** What the screen hands a reply: the row and input of the run, its ways on, and a message's `{count}`. */
export type OutcomeScreen = OutcomeWays & {
  readonly row: unknown
  readonly input: unknown
  readonly count?: number | undefined
}

/** Ways on for a part with no screen to go on from: each says so in development. */
export function noScreen(id: string): OutcomeWays {
  const say = (what: string) => () => {
    if (!inProduction())
      // oxlint-disable-next-line no-console -- Spec: a reply that goes on with no screen is the developer's to see
      console.warn(`${id}'s outcome ${what}, and nothing shows it here: render it under a DataLayer.`)
  }
  return { navigate: say("navigates"), run: say("runs another action") }
}

type OutcomePlace = { readonly locale: Locale | undefined; readonly id: string; readonly key: string }

/** Where a catalog keeps the reply for an error: `error.409`, or `error` for the one reply to any. */
export const errorPath = (key: string | number | undefined): string =>
  key === undefined ? "error" : `error.${String(key)}`

/** A reply's words in `locale`: `false` for no notice, `undefined` when it says nothing, so the app's shows. */
export function outcomeWords(
  reply: AnyOutcomeReply | undefined,
  value: unknown,
  screen: OutcomeScreen,
  { locale, id, key }: OutcomePlace,
): string | false | undefined {
  if (reply === undefined) return undefined
  let made: unknown
  try {
    made = isFunction(reply) ? Reflect.apply(reply, undefined, [value, screen]) : reply
  } catch (error) {
    // Spec: words that fail never turn a done run into a failed one, nor retry it: the app's words show instead.
    if (!inProduction())
      // oxlint-disable-next-line no-console -- Spec: a reply that throws is the developer's to see
      console.error(`${id}'s outcome words threw; the app's show instead.`, error)
    return undefined
  }
  if (made === false) return false
  const count = screen.count === undefined ? {} : { count: screen.count }
  if (isMessageRef(made)) return messageText(made, localeOr(locale), count)
  return (isString(reply) ? lookup(locale, key, count) : undefined) ?? (isString(made) ? made : undefined)
}

const isReply = (value: unknown): value is AnyOutcomeReply =>
  value === false || isString(value) || isMessageRef(value) || isFunction(value)

type Matched = { readonly key: string | number | undefined; readonly reply: AnyOutcomeReply | undefined }

/** The reply of `error` for this error: the one reply, else by its code, else its status, with its key (`run`'s `reason`). */
export function errorReplyOf(replies: unknown, error: AppError): Matched {
  if (isReply(replies)) return { key: undefined, reply: replies }
  if (!isRecord(replies)) return { key: undefined, reply: undefined }
  const status = error.status === undefined ? undefined : String(error.status)
  const key = [error.code, status].find((each) => each !== undefined && Object.hasOwn(replies, each))
  if (key === undefined) return { key: undefined, reply: undefined }
  const reply = replies[key]
  return { key: key === status ? Number(key) : key, reply: isReply(reply) ? reply : undefined }
}

/** `error` as the action's own `error` replies declare it: by its code, else its status; as it was when none is. */
export function declaredError(replies: unknown, error: AppError, place: CatalogPlace): AppError {
  if (error.cause instanceof ActionRefusedError || tookTheCall(error.cause)) return error
  const { key, reply } = errorReplyOf(replies, error)
  if (key === undefined) return error
  const message = isString(reply)
    ? (((_t, locale) => lookup(locale, place.key(errorPath(key))) ?? reply) satisfies Text)
    : isMessageRef(reply)
      ? reply
      : undefined
  return { ...error, declared: { key, ...(message === undefined ? {} : { message }) } }
}
