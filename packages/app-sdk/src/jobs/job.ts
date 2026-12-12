import { pollUntil, type PollOptions } from "../async/poll.ts"
import { sessionPreferences } from "../preferences/stores.ts"
import { abortedFailure, isAbortFailure } from "../async/wait.ts"
import { ErrorReason, JobState, Operation } from "../core/constants.ts"
import { RefusalSubject, refuse, refuseUnknown, unavailableError, type Allowed } from "../core/refusal.ts"
import type { CallContext } from "../core/contracts.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { appError } from "../errors/adapters.ts"
import { classifyError, type AppError, type Errors } from "../errors/define-errors.ts"
import { packageText } from "../i18n/app-locale.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { pinTenant } from "../tenant/tenant.ts"
import type { PreferencesStore } from "../preferences/stores.ts"

export type JobProgress = { done: number; total?: number | undefined }

export type JobStatus<R = unknown> =
  | {
      state: typeof JobState.queued | typeof JobState.running
      progress?: JobProgress | undefined
      message?: string | undefined
    }
  | { state: typeof JobState.done; result?: R | undefined; download?: string | undefined }
  | { state: typeof JobState.failed; error?: unknown; message?: string | undefined }
  | { state: typeof JobState.cancelled }

export type JobStreamSink<R> = {
  /** A run's status: progress while it's queued or running, and how it ended. */
  status(status: JobStatus<R>): void
  /** The stream is open. */
  ready(): void
  /** The run is polled for the rest of its life. */
  fail(error: unknown): void
}

export type JobStream<R> = {
  /** Returns how to close the stream. Runs once for every run it follows. */
  subscribe(id: string, sink: JobStreamSink<R>, context: CallContext): (() => void) | void
  /** How long the stream may take to open before the run is polled instead, in ms. Default 10 000. */
  timeout?: number | undefined
}

export type JobOptions<I, R> = {
  /** Keys the stored running ids, and the `jobs.<id>` message the label defaults to. */
  id: string
  label?: Text | undefined
  start(input: I, context: CallContext): Promise<string | { id: string }>
  status(id: string, context: CallContext): Promise<JobStatus<R>>
  /** A job without it can't be cancelled. */
  cancel?: ((id: string, context: CallContext) => Promise<void>) | undefined
  /** Read once it's done, when `status` doesn't carry the result. */
  result?: ((id: string, context: CallContext) => Promise<R>) | undefined
  /**
   * Pushes the run's progress and end (`eventSourceHub().job`, `eventSourceJob`). `status` is read once when it opens,
   * for what happened before; a stream that fails or doesn't open in time leaves the run to polling.
   */
  stream?: JobStream<R> | undefined
  /** Default every second, growing by 1.5 up to 10 s. */
  poll?: Omit<PollOptions, "signal"> | undefined
  /** Where running ids outlive a reload. Default this tab's `sessionStorage`. */
  store?: PreferencesStore | undefined
  /** Refreshed once a run is done. */
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[]) | undefined
}

export type JobRun<R = unknown> = {
  /** The job's id and the server's. */
  key: string
  job: string
  id: string
  status: JobState
  /** @deprecated Use `status`. */
  state: JobState
  progress: JobProgress | undefined
  message: string | undefined
  result: R | undefined
  download: string | undefined
  error: AppError | undefined
  startedAt: number
  /** The tenant it was started in: only that tenant's session sees, resumes and cancels it. */
  tenant: string | undefined
}

export type JobRunOptions = {
  session?: Session | undefined
  errors?: Errors | undefined
  /** Aborts the `start` call only; the run goes on. */
  signal?: AbortSignal | undefined
}

export type Job<I = void, R = unknown> = {
  readonly id: string
  readonly options: JobOptions<I, R>
  /** In the app's language unless given a `locale`. */
  label(locale?: Locale): string
  /** Resolves once the server gave its id; the run is followed until it ends. */
  start(input: I, options?: JobRunOptions): Promise<JobRun<R>>
  /** Follows the runs a reload left in `store` for the session's tenant. Later calls for that tenant do nothing. */
  resume(options?: JobRunOptions): void
  /** Refuses a run that isn't followed, has ended, or a job without `cancel`; `notAllowed` words it. */
  checkCancel(key: string, context?: { notAllowed?: string | undefined }): Allowed
  /** @deprecated Use `checkCancel`. */
  canCancel(key: string): boolean
  /** Rejects when `checkCancel` refuses. */
  cancel(key: string, options?: JobRunOptions): Promise<void>
  dismiss(key: string): void
  /** The same object until a run changes. */
  getSnapshot(): JobSnapshot<R>
  /** The same as `getSnapshot().runs`. */
  runs(): readonly JobRun<R>[]
  subscribe(listener: () => void): () => void
}

export type JobSnapshot<R = unknown> = {
  /** Oldest first. */
  runs: readonly JobRun<R>[]
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of jobs mixes input and result types; each runs with its own
export type AnyJob = Job<any, any>

const finished = new Set<JobState>([JobState.done, JobState.failed, JobState.cancelled])

export const isFinished = (run: { status: JobState } | { state: JobState }) =>
  finished.has("status" in run ? run.status : run.state)

const at = (status: JobState) => ({ status, state: status })

type Stored = { id: string; startedAt: number; tenant?: string }

function isStored(value: unknown): value is Stored {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isNumber(value.startedAt) &&
    (value.tenant === undefined || isString(value.tenant))
  )
}

// Security: a run keeps following, cancelling and reading its result in the tenant it started in, after a switch too.
function inItsTenant(run: JobRunOptions): JobRunOptions {
  return run.session === undefined ? run : { ...run, session: pinTenant(run.session) }
}

let defaultStore: PreferencesStore | undefined

function call<Value>(run: JobRunOptions, signal: AbortSignal, read: (context: CallContext) => Promise<Value>) {
  return run.errors
    ? run.errors.run(read, { operation: Operation.query, signal, session: run.session })
    : read({ signal, session: run.session })
}

function failureOf(status: { error?: unknown; message?: string | undefined }, errors: Errors | undefined): AppError {
  return classifyError(status.error ?? appError(ErrorReason.server, status.message ?? "The job failed."), errors)
}

export function defineJob<I = void, R = unknown>(options: JobOptions<I, R>): Job<I, R> {
  const listeners = new Set<() => void>()
  const followed = new Map<string, AbortController>()
  let runs: readonly JobRun<R>[] = []
  let snapshot: JobSnapshot<R> = { runs }
  const resumed = new Set<string>()
  const store = () => {
    if (options.store) return options.store
    defaultStore ??= sessionPreferences("app-sdk-jobs")
    return defaultStore
  }

  const notify = () => {
    snapshot = { runs }
    for (const listener of listeners) listener()
  }
  const keyOf = (id: string) => `${options.id}:${id}`
  const find = (key: string) => runs.find((run) => run.key === key)
  const update = (key: string, patch: Partial<JobRun<R>>) => {
    runs = runs.map((run) => (run.key === key ? { ...run, ...patch } : run))
    notify()
  }

  const cancellable = (key: string) => {
    const run = find(key)
    return options.cancel !== undefined && run !== undefined && !isFinished(run)
  }

  async function stored(): Promise<Stored[]> {
    const value: unknown = await store().get(options.id)
    return Array.isArray(value) ? value.filter(isStored) : []
  }

  async function remember(entry: Stored) {
    await store().set(options.id, [...(await stored()).filter((known) => known.id !== entry.id), entry])
  }

  async function forget(id: string) {
    const left = (await stored()).filter((known) => known.id !== id)
    await store().set(options.id, left.length === 0 ? null : left)
  }

  function settle(key: string, id: string, patch: Partial<JobRun<R>>) {
    followed.delete(key)
    update(key, patch)
    void forget(id)
  }

  function progressed(key: string, status: JobStatus<R>) {
    if (status.state === JobState.queued || status.state === JobState.running)
      update(key, { ...at(status.state), progress: status.progress, message: status.message })
  }

  function streamed(
    stream: JobStream<R>,
    key: string,
    id: string,
    run: JobRunOptions,
    signal: AbortSignal,
  ): Promise<JobStatus<R> | undefined> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(abortedFailure(signal))
        return
      }
      const own = new AbortController()
      let ended = false
      let subscribed = false
      let caughtUp = false
      let heard = 0
      let close: (() => void) | void
      const shut = () => {
        try {
          close?.()
        } catch (error) {
          queueMicrotask(() => {
            throw error
          })
        }
      }
      const end = (outcome: () => void) => {
        if (ended) return
        ended = true
        clearTimeout(timer)
        signal.removeEventListener("abort", aborted)
        own.abort()
        if (subscribed) shut()
        outcome()
      }
      const polled = () => end(() => resolve(undefined))
      const aborted = () => end(() => reject(abortedFailure(signal)))
      const take = (status: JobStatus<R>) => {
        if (ended) return
        heard += 1
        if (finished.has(status.state)) end(() => resolve(status))
        else progressed(key, status)
      }
      const timer = setTimeout(polled, stream.timeout ?? 10_000)
      signal.addEventListener("abort", aborted, { once: true })
      const sink: JobStreamSink<R> = {
        status: take,
        ready() {
          if (ended || caughtUp) return
          caughtUp = true
          clearTimeout(timer)
          const before = heard
          call(run, own.signal, (context) => options.status(id, context)).then((status) => {
            if (finished.has(status.state) || heard === before) take(status)
          }, polled)
        },
        fail: polled,
      }
      try {
        close = stream.subscribe(id, sink, { signal: own.signal, session: run.session })
        subscribed = true
        if (ended) shut()
      } catch {
        polled()
      }
    })
  }

  async function follow(key: string, id: string, run: JobRunOptions) {
    const controller = new AbortController()
    followed.set(key, controller)
    const { signal } = controller
    try {
      const pushed = options.stream ? await streamed(options.stream, key, id, run, signal) : undefined
      const status =
        pushed ??
        (await pollUntil(
          () => call(run, signal, (context) => options.status(id, context)),
          (read) => finished.has(read.state),
          { interval: 1000, maxInterval: 10_000, ...options.poll, signal },
          { read: (read) => progressed(key, read) },
        ))
      if (status.state === JobState.failed) {
        settle(key, id, { ...at(JobState.failed), error: failureOf(status, run.errors) })
        return
      }
      if (status.state !== JobState.done) {
        settle(key, id, at(JobState.cancelled))
        return
      }
      const readResult = options.result
      const result =
        status.result ?? (readResult ? await call(run, signal, (context) => readResult(id, context)) : undefined)
      settle(key, id, { ...at(JobState.done), result, download: status.download })
    } catch (raw) {
      if (isAbortFailure(raw) && signal.aborted) return
      settle(key, id, { ...at(JobState.failed), error: classifyError(raw, run.errors) })
    }
  }

  function track(id: string, startedAt: number, given: JobRunOptions): JobRun<R> {
    const run = inItsTenant(given)
    const key = keyOf(id)
    const known = find(key)
    if (known) return known
    const entry: JobRun<R> = {
      key,
      job: options.id,
      id,
      ...at(JobState.queued),
      progress: undefined,
      message: undefined,
      result: undefined,
      download: undefined,
      error: undefined,
      startedAt,
      tenant: tenantOf(run.session),
    }
    runs = [...runs, entry]
    notify()
    void follow(key, id, run)
    return entry
  }

  return {
    id: options.id,
    options,
    label: (locale) => resolveText(options.label, locale) ?? lookup(locale, `jobs.${options.id}`) ?? options.id,
    async start(input, run = {}) {
      const signal = run.signal ?? new AbortController().signal
      const started = await call(run, signal, (context) => options.start(input, context))
      const id = isString(started) ? started : started.id
      const startedAt = Date.now()
      const tenant = tenantOf(run.session)
      await remember({ id, startedAt, ...(tenant === undefined ? {} : { tenant }) })
      return track(id, startedAt, run)
    },
    resume(run = {}) {
      const tenant = tenantOf(run.session)
      const scope = tenant ?? ""
      if (resumed.has(scope)) return
      resumed.add(scope)
      void stored().then((entries) => {
        for (const entry of entries) if (entry.tenant === tenant) track(entry.id, entry.startedAt, run)
      })
    },
    checkCancel(key, context = {}) {
      return cancellable(key) ? true : refuse(context.notAllowed ?? packageText("work.cantCancel"))
    },
    canCancel: (key) => cancellable(key),
    async cancel(key, run = {}) {
      const target = find(key)
      const cancel = options.cancel
      if (!target) throw unavailableError("cancel", refuseUnknown(RefusalSubject.jobRun, key).reason)
      if (!cancel) throw unavailableError("cancel", packageText("refusals.jobFixed"))
      if (isFinished(target)) throw unavailableError("cancel", packageText("refusals.jobEnded"))
      if (target.tenant !== tenantOf(run.session))
        throw unavailableError("cancel", packageText("refusals.jobElsewhere"))
      const controller = new AbortController()
      await call(run, controller.signal, (context) => cancel(target.id, context))
      followed.get(key)?.abort()
      settle(key, target.id, at(JobState.cancelled))
    },
    dismiss(key) {
      const target = find(key)
      if (!target || !isFinished(target)) return
      runs = runs.filter((entry) => entry.key !== key)
      notify()
    },
    getSnapshot: () => snapshot,
    runs: () => runs,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function refreshesOf(job: { options: { invalidates?: JobOptions<never, unknown>["invalidates"] } }) {
  const declared = job.options.invalidates
  return isFunction(declared) ? declared() : (declared ?? [])
}
