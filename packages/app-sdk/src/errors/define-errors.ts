import { ErrorReason, Feedback, Idempotency, Operation } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isServiceError, reasonOf, ServiceFailure, toServiceError, type ServiceError } from "../core/errors.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import type { ErrorAdapter } from "./adapters.ts"
import { idempotencyKey } from "./idempotency.ts"

/** A `ServiceError` whose `reason` is known. */
export type AppError = ServiceError & { reason: ErrorReason }

/** What the app says about one reason: its message, where it shows, and whether a call retries on it. */
export type ReasonPolicy = { message?: Text; feedback?: Feedback; retry?: boolean }

/** What the app says about one of its backend's codes; `reason` classifies it (`card_declined` is `validation`). */
export type CodePolicy = { reason?: ErrorReason; message?: Text; feedback?: Feedback }

/**
 * Signs the person in again, from the error that asked for it: a re-login or MFA dialog. Resolves `true` once they
 * did, so the call that failed runs again; `false` (or a rejection) when they didn't.
 */
export type Reauthenticate = (error: AppError) => Promise<boolean> | boolean

export type RetryOptions = {
  /** Retries after the first try; 2 by default. */
  attempts?: number
  /** The wait before retry `attempt` (0 first), in ms; exponential from 300 ms with jitter, at most 5 s, by default. */
  delay?: (attempt: number, error: AppError) => number
}

export type ErrorsOptions = {
  /** Read a transport's own errors before `toServiceError`: `[firebaseErrors]`, or your own. */
  adapters?: readonly ErrorAdapter[]
  reasons?: Partial<Readonly<Record<ErrorReason, ReasonPolicy>>>
  codes?: Readonly<Record<string, CodePolicy>>
  /** Where a write's outcome shows when its action doesn't say: success as a toast and errors by reason by default. */
  mutations?: { success?: Feedback; error?: Feedback }
  retry?: RetryOptions
  reauthenticate?: Reauthenticate
}

export type CallOptions = {
  operation: Operation
  signal?: AbortSignal | undefined
  session?: Session | undefined
  /** A write retries only when it's `idempotent`, or with `key`, sending one key for every try. */
  idempotency?: Idempotency | undefined
  /** The submit's key, when it outlives this call (a dialog's next submit, a bulk retry of failed rows). */
  idempotencyKey?: string | undefined
}

export type FeedbackOptions = { operation?: Operation; feedback?: Feedback | undefined }

export type Errors = {
  /** Classifies anything a call threw: adapters first, then `toServiceError`, then `codes`. */
  classify(raw: unknown): AppError
  /**
   * The sentence a person reads: the code's message, the reason's, or `errors.<reason>` in the locale (or in
   * `fallback`, the `DataLayer`'s `labels.errors`). Never the transport's raw message.
   */
  text(error: AppError, locale?: Locale, fallback?: Readonly<Record<ErrorReason, string>>): string
  /** Where an error shows: the action's `feedback.error`, then the code's, the reason's and `mutations.error`. */
  feedback(error: AppError, options?: FeedbackOptions): Feedback
  /** Where a write's success shows: the action's `feedback.success`, then `mutations.success`. */
  successFeedback(feedback?: Feedback): Feedback
  /** Whether `error` asks to sign in again: `unauthorized` and `session-expired`, never a network error. */
  needsReauth(error: AppError): boolean
  /** Registers the handler a dialog provides, over `reauthenticate`; returns its removal. */
  onReauthenticate(handler: Reauthenticate): () => void
  /**
   * Runs `call`: a query retries with backoff on a retryable reason, a write only when it's idempotent or keyed; an
   * `unauthorized` or `session-expired` error waits for one shared re-authentication and runs again once. Every wait
   * stops when `signal` aborts. Rejects with a `ServiceFailure` whose error has its `reason`.
   */
  run<R>(call: (context: CallContext) => Promise<R>, options: CallOptions): Promise<R>
}

const defaultFeedback: Readonly<Record<ErrorReason, Feedback>> = {
  [ErrorReason.network]: Feedback.toast,
  [ErrorReason.timeout]: Feedback.toast,
  [ErrorReason.unauthorized]: Feedback.toast,
  [ErrorReason.sessionExpired]: Feedback.toast,
  [ErrorReason.forbidden]: Feedback.toast,
  [ErrorReason.notFound]: Feedback.toast,
  [ErrorReason.conflict]: Feedback.inline,
  [ErrorReason.editConflict]: Feedback.dialog,
  [ErrorReason.validation]: Feedback.inline,
  [ErrorReason.rateLimited]: Feedback.toast,
  [ErrorReason.server]: Feedback.toast,
  [ErrorReason.unknown]: Feedback.toast,
  [ErrorReason.aborted]: Feedback.silent,
}

const retriedByDefault = new Set<ErrorReason>([ErrorReason.network, ErrorReason.timeout, ErrorReason.rateLimited])

const reauthReasons = new Set<ErrorReason>([ErrorReason.unauthorized, ErrorReason.sessionExpired])

const needsReauth = (error: AppError) => reauthReasons.has(error.reason)

function backoff(attempt: number) {
  const base = Math.min(300 * 2 ** attempt, 5000)
  return base / 2 + Math.random() * (base / 2)
}

const neverAborts = new AbortController().signal

function abortFailure(signal: AbortSignal) {
  return new ServiceFailure(toServiceError(signal.reason ?? new DOMException("Aborted", "AbortError")))
}

function untilAborted<Value>(promise: Promise<Value>, signal: AbortSignal): Promise<Value> {
  if (signal === neverAborts) return promise
  return new Promise<Value>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortFailure(signal))
      return
    }
    const stop = () => reject(abortFailure(signal))
    signal.addEventListener("abort", stop, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop))
  })
}

function wait(ms: number, signal: AbortSignal) {
  return untilAborted(
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms)
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true })
    }),
    signal,
  )
}

/**
 * The app's error policy: how transport errors classify into reasons, how each reason is worded and shown, when calls
 * retry and how an expired session signs in again. Give it to `DataLayer` (`errors`) and every resource call and
 * action goes through it.
 */
export function defineErrors(options: ErrorsOptions = {}): Errors {
  const handlers: Reauthenticate[] = []
  const attempts = options.retry?.attempts ?? 2
  const delay = options.retry?.delay ?? backoff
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

  const codeOf = (error: AppError) => (error.code === undefined ? undefined : options.codes?.[error.code])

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
    return untilAborted(reauthenticating, signal)
  }

  async function run<R>(call: (context: CallContext) => Promise<R>, given: CallOptions): Promise<R> {
    const signal = given.signal ?? neverAborts
    const keyed = given.idempotencyKey ?? (given.idempotency === Idempotency.key ? idempotencyKey() : undefined)
    const idempotent = keyed !== undefined || given.idempotency === Idempotency.idempotent
    const context: CallContext = {
      signal,
      ...(given.session === undefined ? {} : { session: given.session }),
      ...(keyed === undefined ? {} : { idempotencyKey: keyed }),
    }
    const attempt = async (tries: number, reauthed: boolean): Promise<R> => {
      if (signal.aborted) throw abortFailure(signal)
      const startedAt = generation
      try {
        return await call(context)
      } catch (raw) {
        if (signal.aborted) throw abortFailure(signal)
        const error = classify(raw)
        if (error.reason === ErrorReason.aborted) throw new ServiceFailure(error)
        if (needsReauth(error) && !reauthed) {
          if (await reauthenticate(error, startedAt, signal)) return attempt(tries, true)
        } else if (tries < attempts && retries(error, given.operation, idempotent)) {
          await wait(delay(tries, error), signal)
          return attempt(tries + 1, reauthed)
        }
        throw new ServiceFailure(error)
      }
    }
    return attempt(0, false)
  }

  return {
    classify,
    text(error, locale, fallback) {
      const own = codeOf(error)?.message ?? options.reasons?.[error.reason]?.message
      if (own !== undefined) return resolveText(own, locale)
      const key = `errors.${error.reason}`
      return fallback?.[error.reason] ?? lookup(locale, key) ?? key
    },
    feedback(error, { operation = Operation.query, feedback } = {}) {
      return (
        feedback ??
        codeOf(error)?.feedback ??
        options.reasons?.[error.reason]?.feedback ??
        (operation === Operation.mutation && error.reason !== ErrorReason.aborted
          ? options.mutations?.error
          : undefined) ??
        defaultFeedback[error.reason]
      )
    },
    successFeedback: (feedback) => feedback ?? options.mutations?.success ?? Feedback.toast,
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
