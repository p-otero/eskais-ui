import { pollUntil, type PollOptions } from "../async/poll.ts"
import { sessionPreferences } from "../async/session-preferences.ts"
import { isAbortFailure } from "../async/wait.ts"
import { ErrorReason, JobState, Operation } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { reasonOf, toServiceError } from "../core/errors.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { appError } from "../errors/adapters.ts"
import type { AppError, Errors } from "../errors/define-errors.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import type { PreferencesStore } from "../view/preferences.ts"

export type JobProgress = { done: number; total?: number | undefined }

/** What a job's `status` answers: where the server's job is. */
export type JobStatus<R = unknown> =
  | {
      state: typeof JobState.queued | typeof JobState.running
      progress?: JobProgress | undefined
      message?: string | undefined
    }
  | { state: typeof JobState.done; result?: R | undefined; download?: string | undefined }
  | { state: typeof JobState.failed; error?: unknown; message?: string | undefined }
  | { state: typeof JobState.cancelled }

export type JobOptions<I, R> = {
  /** `orders.export`: where its running ids are kept, and the `jobs.<id>` message its label defaults to. */
  id: string
  label?: Text | undefined
  /** Starts it on the server and gives its id. */
  start(input: I, context: CallContext): Promise<string | { id: string }>
  status(id: string, context: CallContext): Promise<JobStatus<R>>
  /** Stops it on the server; a job without it can't be cancelled. */
  cancel?: ((id: string, context: CallContext) => Promise<void>) | undefined
  /** Reads the result once it's done, when `status` doesn't carry it. */
  result?: ((id: string, context: CallContext) => Promise<R>) | undefined
  /** How `status` is polled; every second, growing by 1.5 up to 10 s, by default. */
  poll?: Omit<PollOptions, "signal"> | undefined
  /** Where running ids outlive a reload; this tab's `sessionStorage` by default. */
  store?: PreferencesStore | undefined
  /** Resources a finished run refreshes: an export changes nothing, a bulk recompute does. */
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[]) | undefined
}

/** One run of a job, as this browser follows it. */
export type JobRun<R = unknown> = {
  /** Its id in this browser: the job's id and the server's. */
  key: string
  job: string
  /** The server's id. */
  id: string
  state: JobState
  progress: JobProgress | undefined
  message: string | undefined
  result: R | undefined
  download: string | undefined
  error: AppError | undefined
  startedAt: number
}

export type JobRunOptions = {
  session?: Session | undefined
  /** The `DataLayer`'s policy: polls retry what's transient, and an expired session signs in again. */
  errors?: Errors | undefined
  /** Aborts the `start` call only; the run goes on until it ends or `cancel`. */
  signal?: AbortSignal | undefined
}

export type Job<I = void, R = unknown> = {
  readonly id: string
  readonly options: JobOptions<I, R>
  label(locale: Locale | undefined): string
  /** Starts a run and resolves once the server gave its id; the run is followed until it ends. */
  start(input: I, options?: JobRunOptions): Promise<JobRun<R>>
  /** Follows the runs a reload left behind (kept in `store`). Runs once; later calls do nothing. */
  resume(options?: JobRunOptions): void
  /** Whether a run can be cancelled: it's still going and the job has `cancel`. */
  canCancel(key: string): boolean
  /** Stops a run on the server. Rejects when it can't (`canCancel`). */
  cancel(key: string, options?: JobRunOptions): Promise<void>
  /** Forgets a finished run. */
  dismiss(key: string): void
  runs(): readonly JobRun<R>[]
  subscribe(listener: () => void): () => void
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of jobs mixes input and result types; each runs with its own
export type AnyJob = Job<any, any>

const finished = new Set<JobState>([JobState.done, JobState.failed, JobState.cancelled])

export const isFinished = (run: { state: JobState }) => finished.has(run.state)

type Stored = { id: string; startedAt: number }

function isStored(value: unknown): value is Stored {
  return isRecord(value) && isString(value.id) && isNumber(value.startedAt)
}

let defaultStore: PreferencesStore | undefined

function call<Value>(run: JobRunOptions, signal: AbortSignal, read: (context: CallContext) => Promise<Value>) {
  return run.errors
    ? run.errors.run(read, { operation: Operation.query, signal, session: run.session })
    : read({ signal, session: run.session })
}

function classify(raw: unknown, errors: Errors | undefined): AppError {
  if (errors) return errors.classify(raw)
  const error = toServiceError(raw)
  return { ...error, reason: reasonOf(error) }
}

function failureOf(status: { error?: unknown; message?: string | undefined }, errors: Errors | undefined): AppError {
  return classify(status.error ?? appError(ErrorReason.server, status.message ?? "The job failed."), errors)
}

/**
 * A long job on the server (an export, a bulk recompute, a report): `start` gives its id, `status` is polled with
 * `pollUntil` and reports progress, `cancel` stops it and `result` reads what it made. Running ids are kept in this
 * tab's `sessionStorage` (or `store`), so the run is followed again after a reload. An action starts one from its
 * `run`: `run: (_target, input, context) => exportOrders.start(input, context)`.
 */
export function defineJob<I = void, R = unknown>(options: JobOptions<I, R>): Job<I, R> {
  const listeners = new Set<() => void>()
  const followed = new Map<string, AbortController>()
  let runs: readonly JobRun<R>[] = []
  let resumed = false
  const store = () => {
    if (options.store) return options.store
    defaultStore ??= sessionPreferences("app-sdk-jobs")
    return defaultStore
  }

  const notify = () => {
    for (const listener of listeners) listener()
  }
  const keyOf = (id: string) => `${options.id}:${id}`
  const find = (key: string) => runs.find((run) => run.key === key)
  const update = (key: string, patch: Partial<JobRun<R>>) => {
    runs = runs.map((run) => (run.key === key ? { ...run, ...patch } : run))
    notify()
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

  async function follow(key: string, id: string, run: JobRunOptions) {
    const controller = new AbortController()
    followed.set(key, controller)
    const { signal } = controller
    try {
      const status = await pollUntil(
        () => call(run, signal, (context) => options.status(id, context)),
        (read) => finished.has(read.state),
        { interval: 1000, maxInterval: 10_000, ...options.poll, signal },
        {
          read(read) {
            if (read.state === JobState.queued || read.state === JobState.running)
              update(key, { state: read.state, progress: read.progress, message: read.message })
          },
        },
      )
      if (status.state === JobState.failed) {
        settle(key, id, { state: JobState.failed, error: failureOf(status, run.errors) })
        return
      }
      if (status.state !== JobState.done) {
        settle(key, id, { state: JobState.cancelled })
        return
      }
      const readResult = options.result
      const result =
        status.result ?? (readResult ? await call(run, signal, (context) => readResult(id, context)) : undefined)
      settle(key, id, { state: JobState.done, result, download: status.download })
    } catch (raw) {
      if (isAbortFailure(raw) && signal.aborted) return
      settle(key, id, { state: JobState.failed, error: classify(raw, run.errors) })
    }
  }

  function track(id: string, startedAt: number, run: JobRunOptions): JobRun<R> {
    const key = keyOf(id)
    const known = find(key)
    if (known) return known
    const entry: JobRun<R> = {
      key,
      job: options.id,
      id,
      state: JobState.queued,
      progress: undefined,
      message: undefined,
      result: undefined,
      download: undefined,
      error: undefined,
      startedAt,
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
      await remember({ id, startedAt })
      return track(id, startedAt, run)
    },
    resume(run = {}) {
      if (resumed) return
      resumed = true
      void stored().then((entries) => {
        for (const entry of entries) track(entry.id, entry.startedAt, run)
      })
    },
    canCancel(key) {
      const run = find(key)
      return options.cancel !== undefined && run !== undefined && !isFinished(run)
    },
    async cancel(key, run = {}) {
      const target = find(key)
      const cancel = options.cancel
      if (!target || !cancel || isFinished(target)) throw new TypeError(`${key} can't be cancelled.`)
      const controller = new AbortController()
      await call(run, controller.signal, (context) => cancel(target.id, context))
      followed.get(key)?.abort()
      settle(key, target.id, { state: JobState.cancelled })
    },
    dismiss(key) {
      const target = find(key)
      if (!target || !isFinished(target)) return
      runs = runs.filter((entry) => entry.key !== key)
      notify()
    },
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
