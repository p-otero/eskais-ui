import { ErrorReason, JobState, Operation } from "../core/constants.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { appError } from "../errors/adapters.ts"
import { defineErrors, type AppError, type Errors } from "../errors/define-errors.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { memoryResume, resumeKeyOf, storedResume } from "./resume.ts"
import type { UploadResume } from "./transport.ts"
import type { Upload, UploadCheck, UploadIssue } from "./upload.ts"

export type UploadItem<Ref> = {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly type: string
  readonly status: JobState
  /** @deprecated Use `status`. */
  readonly state: JobState
  readonly loaded: number
  readonly total: number
  /** From 0 to 1. */
  readonly progress: number
  readonly attempts: number
  readonly ref?: Ref
  readonly error?: AppError
  /** In the queue's language. */
  readonly message?: string
}

export type UploadSnapshot<Ref> = {
  readonly items: readonly UploadItem<Ref>[]
  /** From the last `add`. */
  readonly rejected: readonly UploadIssue[]
  readonly busy: boolean
  /** In the order the files were added. */
  readonly refs: readonly Ref[]
}

export type UploadQueueOptions<Ref> = {
  /** Classifies and words failures; the upload's `retry` still decides the tries. */
  errors?: Errors
  session?: Session
  locale?: Locale
  /** From `locale`, or English, by default. */
  labels?: DataLabels
  /** The BCP 47 code sizes format with. */
  code?: string
  /** Counts toward `maxFiles`. */
  existing?: () => number
  /** Passed to the transport with each file added from now on: the record the files belong to. */
  target?: unknown
  /** Each file the transport accepted. */
  onSuccess?: (item: UploadItem<Ref>) => void
  /** @deprecated Use `onSuccess`. */
  onDone?: (item: UploadItem<Ref>) => void
}

export type UploadQueue<Ref> = {
  getSnapshot(): UploadSnapshot<Ref>
  subscribe(listener: () => void): () => void
  /** Sending starts at once. */
  add(files: readonly File[]): UploadCheck
  cancel(id: string): Allowed
  /** With the same idempotency key. */
  retry(id: string): Allowed
  /** Cancels it first when it's being sent. */
  remove(id: string): Allowed
  clear(): void
  /** Ends the queue: cancels what's being sent and empties it, as an unmounted field does. */
  close(): void
  /** Resolves once nothing is waiting or being sent. */
  idle(): Promise<UploadSnapshot<Ref>>
  configure(options: UploadQueueOptions<Ref>): void
}

type Entry<Ref> = {
  item: UploadItem<Ref>
  file: File
  prepared?: File
  key: string
  target: unknown
  resume: UploadResume
  controller?: AbortController | undefined
}

const active = new Set<JobState>([JobState.queued, JobState.running])

let sequence = 0

/** Sends `concurrency` files at a time, each retried with backoff. */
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
    const busy = items.some((item) => active.has(item.status))
    snapshot = {
      items,
      rejected,
      busy,
      refs: items.flatMap((item) => (item.status === JobState.done && item.ref !== undefined ? [item.ref] : [])),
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
      state: next.status,
      progress: total > 0 ? Math.min(1, next.loaded / total) : next.status === JobState.done ? 1 : 0,
    }
    publish()
  }

  const find = (id: string) => entries.find((entry) => entry.item.id === id)
  const running = () => entries.filter((entry) => entry.item.status === JobState.running).length

  function wording(error: AppError) {
    return (options.errors ?? policy).text(error, options.locale, options.labels?.errors)
  }

  async function send(entry: Entry<Ref>) {
    const controller = new AbortController()
    entry.controller = controller
    update(entry, { status: JobState.running, loaded: 0, attempts: entry.item.attempts + 1 })
    try {
      entry.prepared ??= await upload.prepare(entry.file, { signal: controller.signal })
      const prepared = entry.prepared
      const tooLarge = upload.issueOf(prepared, checking())
      if (tooLarge) {
        update(entry, {
          status: JobState.failed,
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
            target: entry.target,
            resume: entry.resume,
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
      update(entry, { status: JobState.done, ref, loaded: entry.item.total })
      options.onSuccess?.(entry.item)
      options.onDone?.(entry.item)
    } catch (raw) {
      const error = policy.classify(raw)
      if (error.reason === ErrorReason.aborted || controller.signal.aborted)
        update(entry, { status: JobState.cancelled })
      else update(entry, { status: JobState.failed, error, message: wording(error) })
    } finally {
      if (entry.controller === controller) entry.controller = undefined
      pump()
    }
  }

  function pump() {
    for (const entry of entries) {
      if (running() >= upload.concurrency) return
      if (entry.item.status === JobState.queued) void send(entry)
    }
  }

  function clear() {
    for (const entry of entries) entry.controller?.abort()
    entries = []
    rejected = []
    publish()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    add(files) {
      const held = entries.filter(
        (entry) => entry.item.status !== JobState.failed && entry.item.status !== JobState.cancelled,
      )
      const result = upload.partition(files, { ...checking(), existing: held.length + (options.existing?.() ?? 0) })
      rejected = result.rejected
      const added = result.accepted.map((file): Entry<Ref> => {
        sequence += 1
        const store = upload.options.resume
        return {
          file,
          key: idempotencyKey(),
          target: options.target,
          resume: store ? storedResume(store, resumeKeyOf(file, options.target)) : memoryResume(),
          item: {
            id: `upload-${String(sequence)}`,
            name: file.name,
            size: file.size,
            type: file.type,
            status: JobState.queued,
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
      if (!active.has(entry.item.status)) return refuse(`${entry.item.name} isn't waiting or uploading`)
      if (entry.controller) entry.controller.abort()
      else update(entry, { status: JobState.cancelled })
      return true
    },
    retry(id) {
      const entry = find(id)
      if (!entry) return refuse(`there's no file ${id}`)
      if (entry.item.status !== JobState.failed && entry.item.status !== JobState.cancelled)
        return refuse(`${entry.item.name} hasn't failed or been cancelled`)
      const { error: _error, message: _message, ...rest } = entry.item
      entry.item = { ...rest, status: JobState.queued, state: JobState.queued, loaded: 0, progress: 0 }
      publish()
      pump()
      return true
    },
    remove(id) {
      const entry = find(id)
      if (!entry) return refuse(`there's no file ${id}`)
      entry.controller?.abort()
      if (entry.item.state !== JobState.done) entry.resume.clear()
      entries = entries.filter((candidate) => candidate !== entry)
      publish()
      pump()
      return true
    },
    clear,
    close: clear,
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
