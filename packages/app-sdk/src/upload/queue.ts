import { ownText } from "../i18n/current-locale.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import { ErrorReason, JobState, Operation } from "../core/constants.ts"
import type { UploadLabels } from "../core/data-labels.ts"
import { RefusalSubject, refuseUnknown } from "../core/refusal.ts"
import { allowedDecision, type Decision, deniedDecision } from "../core/decision.ts"
import { appError } from "../errors/adapters.ts"
import { defineErrors, type AppError, type Errors } from "../errors/define-errors.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { memoryResume, resumeKeyOf, storedResume } from "./resume.ts"
import type { UploadResume } from "./transport.ts"
import type { Upload, UploadCheck, UploadIssue } from "./upload.ts"

const english = { refusals: refusalsEn }

export type UploadItem<Ref> = {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly type: string
  readonly status: JobState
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
  readonly isPending: boolean
  /** In the order the files were added. */
  readonly refs: readonly Ref[]
}

export type UploadQueueOptions<Ref> = {
  /**
   * Classifies and words failures, and re-authenticates a `401` or an expired session as every other call does; the
   * upload's `retry` still decides the tries.
   */
  errors?: Errors
  session?: Session
  locale?: Locale
  /** From `locale`, or English, by default. */
  labels?: UploadLabels
  /** Counts toward `maxFiles`. */
  existing?: () => number
  /** Passed to the transport with each file added from now on: the record the files belong to. */
  target?: unknown
  /** Each file the transport accepted. */
  onSuccess?: (item: UploadItem<Ref>) => void
}

export type UploadQueue<Ref> = {
  getSnapshot(): UploadSnapshot<Ref>
  subscribe(listener: () => void): () => void
  /** Sending starts at once. */
  add(files: readonly File[]): UploadCheck
  cancel(id: string): Decision
  /** With the same idempotency key. */
  retry(id: string): Decision
  /** Cancels it first when it's being sent. */
  remove(id: string): Decision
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
  let snapshot: UploadSnapshot<Ref> = { items: [], rejected, isPending: false, refs: [] }
  const listeners = new Set<() => void>()
  const waiting = new Set<(value: UploadSnapshot<Ref>) => void>()
  const ownPolicy = defineErrors()
  const policy = () => options.errors ?? ownPolicy

  const checking = () => ({
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.labels ? { labels: options.labels } : {}),
  })

  function publish() {
    const items = entries.map((entry) => entry.item)
    const busy = items.some((item) => active.has(item.status))
    snapshot = {
      items,
      rejected,
      isPending: busy,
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
      progress: total > 0 ? Math.min(1, next.loaded / total) : next.status === JobState.done ? 1 : 0,
    }
    publish()
  }

  const find = (id: string) => entries.find((entry) => entry.item.id === id)
  const running = () => entries.filter((entry) => entry.item.status === JobState.running).length

  function wording(error: AppError) {
    return policy().text(error, options.locale)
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
          error: policy().classify(appError(ErrorReason.validation, tooLarge.message)),
          message: tooLarge.message,
        })
        return
      }
      update(entry, { total: prepared.size, size: prepared.size })
      const ref = await policy().run(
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
          ...(upload.options.retry === undefined ? {} : { retry: upload.options.retry }),
        },
      )
      update(entry, { status: JobState.done, ref, loaded: entry.item.total })
      options.onSuccess?.(entry.item)
    } catch (raw) {
      const error = policy().classify(raw)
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
      if (!entry) return refuseUnknown(RefusalSubject.file, id)
      if (!active.has(entry.item.status))
        return deniedDecision(ownText(english, "refusals.uploadSettled", { name: entry.item.name }))
      if (entry.controller) entry.controller.abort()
      else update(entry, { status: JobState.cancelled })
      return allowedDecision()
    },
    retry(id) {
      const entry = find(id)
      if (!entry) return refuseUnknown(RefusalSubject.file, id)
      if (entry.item.status !== JobState.failed && entry.item.status !== JobState.cancelled)
        return deniedDecision(ownText(english, "refusals.uploadNotFailed", { name: entry.item.name }))
      const { error: _error, message: _message, ...rest } = entry.item
      entry.item = { ...rest, status: JobState.queued, loaded: 0, progress: 0 }
      publish()
      pump()
      return allowedDecision()
    },
    remove(id) {
      const entry = find(id)
      if (!entry) return refuseUnknown(RefusalSubject.file, id)
      entry.controller?.abort()
      if (entry.item.status !== JobState.done) entry.resume.clear()
      entries = entries.filter((candidate) => candidate !== entry)
      publish()
      pump()
      return allowedDecision()
    },
    clear,
    close: clear,
    idle() {
      if (!snapshot.isPending) return Promise.resolve(snapshot)
      return new Promise((resolve) => waiting.add(resolve))
    },
    configure(next) {
      options = next
    },
  }
}
