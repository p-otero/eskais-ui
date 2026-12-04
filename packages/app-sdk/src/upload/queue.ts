import { ErrorReason, JobState, Operation } from "../core/constants.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { appError } from "../errors/adapters.ts"
import { defineErrors, type AppError, type Errors } from "../errors/define-errors.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import type { Upload, UploadCheck, UploadIssue } from "./upload.ts"

/** One file of a queue: where it is (`JobState`), how much of it has gone, and what it became or why it failed. */
export type UploadItem<Ref> = {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly type: string
  readonly state: JobState
  readonly loaded: number
  readonly total: number
  /** From 0 to 1. */
  readonly progress: number
  readonly attempts: number
  readonly ref?: Ref
  readonly error?: AppError
  /** What a person reads about the failure, in the queue's language. */
  readonly message?: string
}

export type UploadSnapshot<Ref> = {
  readonly items: readonly UploadItem<Ref>[]
  /** The files the last `add` left out, and why. */
  readonly rejected: readonly UploadIssue[]
  /** Whether a file is waiting or being sent. */
  readonly busy: boolean
  /** The references of the files sent, in the order they were added. */
  readonly refs: readonly Ref[]
}

export type UploadQueueOptions<Ref> = {
  /** The app's `defineErrors`: classifies failures and words them; the upload's `retry` still decides the tries. */
  errors?: Errors
  session?: Session
  locale?: Locale
  /** The `DataLayer`'s labels, for the issues and errors; from `locale`, or English, by default. */
  labels?: DataLabels
  /** The BCP 47 code sizes format with. */
  code?: string
  /** How many files the field already holds, toward `maxFiles`. */
  existing?: () => number
  /** Runs when a file is stored, with its reference. */
  onDone?: (item: UploadItem<Ref>) => void
}

export type UploadQueue<Ref> = {
  getSnapshot(): UploadSnapshot<Ref>
  subscribe(listener: () => void): () => void
  /** Checks the files and queues the ones that pass; sending starts at once. */
  add(files: readonly File[]): UploadCheck
  /** Stops a file that's waiting or being sent. */
  cancel(id: string): Allowed
  /** Sends a failed or cancelled file again, with the same idempotency key. */
  retry(id: string): Allowed
  /** Takes a file out of the queue, cancelling it first when it's being sent. */
  remove(id: string): Allowed
  /** Cancels everything and empties the queue. */
  clear(): void
  /** Resolves once nothing is waiting or being sent. */
  idle(): Promise<UploadSnapshot<Ref>>
  /** Updates the session, locale and labels a provider gives later. */
  configure(options: UploadQueueOptions<Ref>): void
}

type Entry<Ref> = {
  item: UploadItem<Ref>
  file: File
  prepared?: File
  key: string
  controller?: AbortController | undefined
}

const active = new Set<JobState>([JobState.queued, JobState.running])

let sequence = 0

/** A queue for an upload's files: `concurrency` at a time, each with progress, cancel and retry with backoff. */
export function createUploadQueue<Ref>(upload: Upload<Ref>, given: UploadQueueOptions<Ref> = {}): UploadQueue<Ref> {
  let options = given
  let entries: Entry<Ref>[] = []
  let rejected: readonly UploadIssue[] = []
  let snapshot: UploadSnapshot<Ref> = { items: [], rejected, busy: false, refs: [] }
  const listeners = new Set<() => void>()
  const waiting = new Set<(value: UploadSnapshot<Ref>) => void>()
  const policyFor = (errors: Errors | undefined) =>
    defineErrors({
      ...(upload.options.retry === false
        ? { retry: { attempts: 0 } }
        : upload.options.retry
          ? { retry: upload.options.retry }
          : {}),
      adapters: errors ? [(raw) => errors.classify(raw)] : [],
    })
  let policy = policyFor(options.errors)

  const checking = () => ({
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.labels ? { labels: options.labels.upload } : {}),
    ...(options.code === undefined ? {} : { code: options.code }),
  })

  function publish() {
    const items = entries.map((entry) => entry.item)
    const busy = items.some((item) => active.has(item.state))
    snapshot = {
      items,
      rejected,
      busy,
      refs: items.flatMap((item) => (item.state === JobState.done && item.ref !== undefined ? [item.ref] : [])),
    }
    for (const listener of listeners) listener()
    if (!busy) {
      for (const resolve of waiting) resolve(snapshot)
      waiting.clear()
    }
  }

  function update(entry: Entry<Ref>, change: Partial<UploadItem<Ref>>) {
    const next = { ...entry.item, ...change }
    const total = next.total
    entry.item = {
      ...next,
      progress: total > 0 ? Math.min(1, next.loaded / total) : next.state === JobState.done ? 1 : 0,
    }
    publish()
  }

  const find = (id: string) => entries.find((entry) => entry.item.id === id)
  const running = () => entries.filter((entry) => entry.item.state === JobState.running).length

  function wording(error: AppError) {
    return (options.errors ?? policy).text(error, options.locale, options.labels?.errors)
  }

  async function send(entry: Entry<Ref>) {
    const controller = new AbortController()
    entry.controller = controller
    update(entry, { state: JobState.running, loaded: 0, attempts: entry.item.attempts + 1 })
    try {
      entry.prepared ??= await upload.prepare(entry.file, controller.signal)
      const prepared = entry.prepared
      const tooLarge = upload.checkSize(prepared, checking())
      if (tooLarge) {
        update(entry, {
          state: JobState.failed,
          error: policy.classify(appError(ErrorReason.validation, tooLarge.message)),
          message: tooLarge.message,
        })
        return
      }
      update(entry, { total: prepared.size, size: prepared.size })
      const ref = await policy.run(
        (context) =>
          upload.send(prepared, {
            ...context,
            onProgress: (loaded, total) => {
              if (entry.controller === controller) update(entry, { loaded, total: total ?? entry.item.total })
            },
          }),
        {
          operation: Operation.mutation,
          signal: controller.signal,
          session: options.session,
          idempotencyKey: entry.key,
        },
      )
      update(entry, { state: JobState.done, ref, loaded: entry.item.total })
      options.onDone?.(entry.item)
    } catch (raw) {
      const error = policy.classify(raw)
      if (error.reason === ErrorReason.aborted || controller.signal.aborted)
        update(entry, { state: JobState.cancelled })
      else update(entry, { state: JobState.failed, error, message: wording(error) })
    } finally {
      if (entry.controller === controller) entry.controller = undefined
      pump()
    }
  }

  function pump() {
    for (const entry of entries) {
      if (running() >= upload.concurrency) return
      if (entry.item.state === JobState.queued) void send(entry)
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    add(files) {
      const held = entries.filter(
        (entry) => entry.item.state !== JobState.failed && entry.item.state !== JobState.cancelled,
      )
      const result = upload.check(files, { ...checking(), existing: held.length + (options.existing?.() ?? 0) })
      rejected = result.rejected
      const added = result.accepted.map((file): Entry<Ref> => {
        sequence += 1
        return {
          file,
          key: idempotencyKey(),
          item: {
            id: `upload-${String(sequence)}`,
            name: file.name,
            size: file.size,
            type: file.type,
            state: JobState.queued,
            loaded: 0,
            total: file.size,
            progress: 0,
            attempts: 0,
          },
        }
      })
      entries = [...entries, ...added]
      publish()
      pump()
      return result
    },
    cancel(id) {
      const entry = find(id)
      if (!entry) return refuse(`there's no file ${id}`)
      if (!active.has(entry.item.state)) return refuse(`${entry.item.name} isn't waiting or uploading`)
      if (entry.controller) entry.controller.abort()
      else update(entry, { state: JobState.cancelled })
      return true
    },
    retry(id) {
      const entry = find(id)
      if (!entry) return refuse(`there's no file ${id}`)
      if (entry.item.state !== JobState.failed && entry.item.state !== JobState.cancelled)
        return refuse(`${entry.item.name} hasn't failed or been cancelled`)
      const { error: _error, message: _message, ...rest } = entry.item
      entry.item = { ...rest, state: JobState.queued, loaded: 0, progress: 0 }
      publish()
      pump()
      return true
    },
    remove(id) {
      const entry = find(id)
      if (!entry) return refuse(`there's no file ${id}`)
      entry.controller?.abort()
      entries = entries.filter((candidate) => candidate !== entry)
      publish()
      pump()
      return true
    },
    clear() {
      for (const entry of entries) entry.controller?.abort()
      entries = []
      rejected = []
      publish()
    },
    idle() {
      if (!snapshot.busy) return Promise.resolve(snapshot)
      return new Promise((resolve) => waiting.add(resolve))
    },
    configure(next) {
      if (next.errors !== options.errors) policy = policyFor(next.errors)
      options = next
    },
  }
}
