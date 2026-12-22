import { abortedFailure, backoffDelay, sleep, untilAborted } from "../async/wait.ts"
import { ErrorReason, FeedbackPlace, Idempotency, Operation } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import {
  isServiceError,
  reasonOf,
  ServiceFailure,
  toServiceError,
  type ServiceError,
  type ServiceFieldError,
} from "../core/errors.ts"
import { isFunction } from "../core/guards.ts"
import { ActionRefusedError, PendingError, refusalText, tookTheCall, UnreadableAnswerError } from "../core/decision.ts"
import { errorsEn, issuesEn } from "../i18n/catalog-en-parts.ts"
import { ownLookup } from "../i18n/current-locale.ts"
import { fieldErrorKey } from "../i18n/field-error-key.ts"
import { lookup, resolveText, type Locale, type MessageValues, type Text } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { untilKnown } from "../session/until-known.ts"
import type { ErrorAdapter } from "./adapters.ts"
import { formPath } from "./formats.ts"
import { idempotencyKey } from "./idempotency.ts"

const english = { errors: errorsEn, issues: issuesEn }

function errorCodeKey(code: string): string {
  return `errors.codes.${code}`
}

/** A field's label for `{field}` in a code's message; the path when it gives none. */
export type FieldLabel = (path: string) => string | undefined

const issueText = (code: string | undefined, locale: Locale | undefined, values: MessageValues) =>
  code === undefined ? undefined : ownLookup(english, locale, `issues.${code}`, values)

export type FieldTextOptions = {
  /** A resource's key: its `resources.<key>.errors.<path>.<code>` words the code for that field first. */
  resource?: string | undefined
  /** Values the server doesn't send, from the screen: a setting's maximum. Over the field error's `params`. */
  values?: MessageValues | ((path: string, code: string) => MessageValues | undefined) | undefined
}

export type AppError = ServiceError & {
  reason: ErrorReason
  /** The key of the action's own `error` it matched, `run`'s `reason`, with its words when they're a text. */
  declared?: DeclaredError | undefined
}

/**
 * Whose words `errors.text` shows. `catalog` (the default) shows the app's: the code's, the reason's, the locale's.
 * `server` shows the backend's `serverMessage` when the error carries one (a body's `detail`, `message` or
 * `error.message`), and the catalog's otherwise: for a backend that writes its business errors for people.
 */
export const ErrorMessage = { catalog: "catalog", server: "server" } as const
export type ErrorMessage = (typeof ErrorMessage)[keyof typeof ErrorMessage]

export type ReasonPolicy = {
  message?: Text
  place?: FeedbackPlace
  retry?: boolean
  /** Over `messageSource` in the options, under a code's. */
  messageSource?: ErrorMessage
}

export type CodePolicy = {
  reason?: ErrorReason
  message?: Text
  place?: FeedbackPlace
  /** Over the reason's `messageSource` and the options'. */
  messageSource?: ErrorMessage
}

/** The key of an action's own `error` that matched, `run`'s `reason`, and its words when they're a text. */
export type DeclaredError = { readonly key: string | number; readonly message?: Text | undefined }

/** `true` runs the failed call again; `false` or a rejection gives up. */
export type Reauthenticate = (error: AppError) => Promise<boolean> | boolean

export type RetryOptions = {
  /** Retries after the first try. */
  attempts?: number | undefined
  /** The wait before retry `attempt` (0 first), in ms. */
  delay?: ((attempt: number, error: AppError) => number) | undefined
}

export type ErrorsOptions = {
  /** Run in order before `toServiceError`. */
  adapters?: readonly ErrorAdapter[]
  reasons?: Partial<Readonly<Record<ErrorReason, ReasonPolicy>>>
  codes?: Readonly<Record<string, CodePolicy>>
  /**
   * 2 retries by default, each waiting exponentially from 300 ms with jitter, at most 5 s. A `Retry-After` (`retryAt`)
   * waits at least that long, and one further than 5 s isn't retried: the caller (a poll) asks again later.
   */
  retry?: RetryOptions
  reauthenticate?: Reauthenticate
  /**
   * Whose words `text` shows, unless a code or reason says otherwise. By default the app's own words for the code or
   * reason, then the server's sentence wherever it gives one, then the catalog's; `server` puts the server's first and
   * `catalog` never shows it.
   */
  messageSource?: ErrorMessage
}

export type CallOptions = {
  operation: Operation
  signal?: AbortSignal | undefined
  session?: Session | undefined
  /** A write retries only when `idempotent`, or with `key`, which sends one key for every try. */
  idempotency?: Idempotency | undefined
  /** A key that outlives this call, over the one `key` would make. */
  idempotencyKey?: string | undefined
  /** This call's tries over the policy's `retry`; `false` for none. Re-authentication still runs once. */
  retry?: RetryOptions | false | undefined
  router?: RouterAdapter | undefined
}

/** A write's `place` is the app's `feedback.error.place`, under the code's and the reason's. */
export type PlaceOptions = { operation?: Operation; place?: FeedbackPlace | undefined }

export type Errors = {
  /** What `defineErrors` was given. */
  readonly options: ErrorsOptions
  /** Adapters first, then `toServiceError`, then `codes`. */
  classify(raw: unknown): AppError
  /**
   * The code's message, `errors.codes.<code>` in the locale, the reason's, or `errors.<reason>` in the locale (or in
   * `fallback`); never the transport's raw message. The server's `serverMessage` comes before the catalog's words by
   * default and first of all where `messageSource` is `server`; a refusal says its own reason. The locale is the app's unless given one.
   */
  text(error: AppError, locale?: Locale, fallback?: Readonly<Record<ErrorReason, string>>): string
  /** The code's own message, else `errors.codes.<code>` in the locale; `undefined` when neither words it. */
  codeText(code: string | undefined, locale?: Locale, values?: MessageValues): string | undefined
  /**
   * The code's message for the field (`resources.<resource>.errors.<path>.<code>`), the code's own or
   * `errors.codes.<code>` in the locale, else the server's own message; the server's first where `messageSource` is
   * `server`. A code sent alone reads as the form's own issue of that name (`required`). Each gets `{field}`, the
   * error's `params` and `values`.
   */
  fieldText(field: ServiceFieldError, locale?: Locale, label?: FieldLabel, options?: FieldTextOptions): string
  /** Each field error's `fieldText` by its form path: `lines[2].quantity` is `lines.2.quantity`. */
  fieldTexts(
    error: ServiceError,
    locale?: Locale,
    label?: FieldLabel,
    options?: FieldTextOptions,
  ): Record<string, string>
  /** Where `error` shows: the code's `place`, the reason's, then a write's `place` (a toast by default). */
  place(error: AppError, options?: PlaceOptions): FeedbackPlace
  /** `unauthorized` and `session-expired`, never a network error. */
  needsReauth(error: AppError): boolean
  /** Takes over from `reauthenticate` until removed. */
  onReauthenticate(handler: Reauthenticate): () => void
  /**
   * A query retries with backoff on a retryable reason, a write only when idempotent or keyed; `unauthorized` and
   * `session-expired` wait for one shared re-authentication and run again once. Every wait stops when `signal`
   * aborts. Rejects with a `ServiceFailure` whose error has its `reason`.
   */
  run<R>(call: (context: CallContext) => Promise<R>, options: CallOptions): Promise<R>
}

const defaultFeedback: Readonly<Record<ErrorReason, FeedbackPlace>> = {
  [ErrorReason.network]: FeedbackPlace.toast,
  [ErrorReason.timeout]: FeedbackPlace.toast,
  [ErrorReason.unauthorized]: FeedbackPlace.toast,
  [ErrorReason.sessionExpired]: FeedbackPlace.toast,
  [ErrorReason.forbidden]: FeedbackPlace.toast,
  [ErrorReason.notFound]: FeedbackPlace.toast,
  [ErrorReason.conflict]: FeedbackPlace.inline,
  [ErrorReason.editConflict]: FeedbackPlace.dialog,
  [ErrorReason.validation]: FeedbackPlace.inline,
  [ErrorReason.rateLimited]: FeedbackPlace.toast,
  [ErrorReason.server]: FeedbackPlace.toast,
  [ErrorReason.unknown]: FeedbackPlace.toast,
  [ErrorReason.aborted]: FeedbackPlace.silent,
}

const mutationFeedback: Partial<Record<ErrorReason, FeedbackPlace>> = {
  [ErrorReason.editConflict]: FeedbackPlace.dialog,
}

const retriedByDefault = new Set<ErrorReason>([ErrorReason.network, ErrorReason.timeout, ErrorReason.rateLimited])

const reauthReasons = new Set<ErrorReason>([ErrorReason.unauthorized, ErrorReason.sessionExpired])

const needsReauth = (error: AppError) => reauthReasons.has(error.reason)

const neverAborts = new AbortController().signal

const retryBackoff = (attempt: number) => backoffDelay(attempt, 300, 5000)

const longestRetryAfter = 5000

const retryAfterWait = (error: AppError) => (error.retryAt === undefined ? 0 : Math.max(0, error.retryAt - Date.now()))

export function defineErrors(options: ErrorsOptions = {}): Errors {
  const handlers: Reauthenticate[] = []
  const attempts = options.retry?.attempts ?? 2
  const delay = options.retry?.delay ?? retryBackoff
  let generation = 0
  let reauthenticating: Promise<boolean> | undefined

  function classify(raw: unknown): AppError {
    const adapted = isServiceError(raw) || raw instanceof ServiceFailure ? undefined : adapt(raw)
    const error = adapted ?? toServiceError(raw)
    const coded = error.code === undefined ? undefined : options.codes?.[error.code]
    return { ...error, reason: coded?.reason ?? reasonOf(error) }
  }

  function adapt(raw: unknown) {
    for (const adapter of options.adapters ?? []) {
      const error = adapter(raw)
      if (error) return error
    }
    return undefined
  }

  const codeOf = (error: AppError): CodePolicy | undefined =>
    error.code === undefined ? undefined : options.codes?.[error.code]

  const messageSourceOf = (error: AppError) =>
    codeOf(error)?.messageSource ?? options.reasons?.[error.reason]?.messageSource ?? options.messageSource

  function retries(error: AppError, operation: Operation, idempotent: boolean) {
    if (operation === Operation.mutation && !idempotent) return false
    const said = options.reasons?.[error.reason]?.retry
    if (said !== undefined) return said
    if (error.reason === ErrorReason.server) return error.retryable
    return retriedByDefault.has(error.reason)
  }

  function reauthenticate(error: AppError, startedAt: number, signal: AbortSignal): Promise<boolean> {
    if (generation !== startedAt) return Promise.resolve(true)
    const handler = handlers.at(-1) ?? options.reauthenticate
    if (!handler) return Promise.resolve(false)
    reauthenticating ??= Promise.resolve()
      .then(() => handler(error))
      .then(
        (done) => {
          if (done) generation += 1
          return done
        },
        () => false,
      )
      .finally(() => {
        reauthenticating = undefined
      })
    return signal === neverAborts ? reauthenticating : untilAborted(reauthenticating, signal)
  }

  async function run<R>(call: (context: CallContext) => Promise<R>, given: CallOptions): Promise<R> {
    const signal = given.signal ?? neverAborts
    const tries = given.retry === false ? 0 : (given.retry?.attempts ?? attempts)
    const wait = (given.retry === false ? undefined : given.retry?.delay) ?? delay
    const keyed = given.idempotencyKey ?? (given.idempotency === Idempotency.key ? idempotencyKey() : undefined)
    const idempotent = keyed !== undefined || given.idempotency === Idempotency.idempotent
    const context: CallContext = {
      signal,
      ...(given.session === undefined ? {} : { session: given.session }),
      ...(keyed === undefined ? {} : { idempotencyKey: keyed }),
      ...(given.router === undefined ? {} : { router: given.router }),
    }
    if (given.operation === Operation.query) await untilKnown(given.session, signal)
    const attempt = async (tried: number, reauthed: boolean): Promise<R> => {
      if (signal.aborted) throw abortedFailure(signal)
      const startedAt = generation
      try {
        return await call(context)
      } catch (raw) {
        if (signal.aborted) throw abortedFailure(signal)
        if (tookTheCall(raw)) throw raw
        const error = classify(raw)
        if (error.reason === ErrorReason.aborted) throw new ServiceFailure(error)
        if (needsReauth(error) && !reauthed) {
          if (await reauthenticate(error, startedAt, signal)) return attempt(tried, true)
        } else if (
          tried < tries &&
          retries(error, given.operation, idempotent) &&
          retryAfterWait(error) <= longestRetryAfter
        ) {
          await sleep(Math.max(wait(tried, error), retryAfterWait(error)), signal)
          return attempt(tried + 1, reauthed)
        }
        throw new ServiceFailure(error)
      }
    }
    return attempt(0, false)
  }

  const codeText = (code: string | undefined, locale?: Locale, values?: MessageValues) => {
    if (code === undefined) return undefined
    const own = options.codes?.[code]?.message
    return own === undefined ? lookup(locale, errorCodeKey(code), values) : resolveText(own, locale)
  }

  const fromServer = (code: string | undefined) =>
    ((code === undefined ? undefined : options.codes?.[code]?.messageSource) ??
      options.reasons?.[ErrorReason.validation]?.messageSource ??
      options.messageSource) === ErrorMessage.server

  function fieldText(field: ServiceFieldError, locale?: Locale, label?: FieldLabel, given: FieldTextOptions = {}) {
    const path = formPath(field.path)
    const code = field.code
    const written = field.message === "" || field.message === code ? undefined : field.message
    if (written !== undefined && fromServer(code)) return written
    const extra = isFunction(given.values) ? (code === undefined ? undefined : given.values(path, code)) : given.values
    const values = { ...field.params, ...extra, field: label?.(path) ?? field.path }
    const forField =
      code === undefined || given.resource === undefined
        ? undefined
        : lookup(locale, fieldErrorKey(given.resource, path, code), values)
    return forField ?? codeText(code, locale, values) ?? written ?? issueText(code, locale, values) ?? field.message
  }

  return {
    options,
    classify,
    text(error, locale, fallback) {
      if (error.cause instanceof ActionRefusedError) return error.cause.decision.reason || refusalText(error.cause)
      if (error.cause instanceof PendingError && error.cause.message !== "") return error.cause.message
      if (error.cause instanceof UnreadableAnswerError)
        return ownLookup(english, locale, "errors.unreadable-answer", { fields: error.cause.paths.join(", ") }) ?? ""
      const source = messageSourceOf(error)
      if (error.serverMessage !== undefined && source === ErrorMessage.server) return error.serverMessage
      const declared = error.declared?.message
      if (declared !== undefined) return resolveText(declared, locale)
      const coded = codeText(error.code, locale)
      if (coded !== undefined) return coded
      const own = options.reasons?.[error.reason]?.message
      if (own !== undefined) return resolveText(own, locale)
      if (error.serverMessage !== undefined && source === undefined) return error.serverMessage
      const key = `errors.${error.reason}`
      return fallback?.[error.reason] ?? ownLookup(english, locale, key) ?? key
    },
    codeText,
    fieldText,
    fieldTexts(error, locale, label, given) {
      const texts: Record<string, string> = {}
      for (const field of error.fields ?? []) texts[formPath(field.path)] ??= fieldText(field, locale, label, given)
      return texts
    },
    place(error, { operation = Operation.query, place } = {}) {
      return (
        codeOf(error)?.place ??
        options.reasons?.[error.reason]?.place ??
        (operation === Operation.mutation && error.reason !== ErrorReason.aborted
          ? (mutationFeedback[error.reason] ?? place ?? FeedbackPlace.toast)
          : undefined) ??
        defaultFeedback[error.reason]
      )
    },
    needsReauth,
    onReauthenticate(handler) {
      handlers.push(handler)
      return () => {
        const index = handlers.lastIndexOf(handler)
        if (index !== -1) handlers.splice(index, 1)
      }
    },
    run,
  }
}
