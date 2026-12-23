import {
  hashKey,
  InfiniteQueryObserver,
  notifyManager,
  type DefaultedInfiniteQueryObserverOptions,
  type InfiniteData,
  type InfiniteQueryObserverOptions,
  type InfiniteQueryObserverResult,
  type QueryClient,
  type QueryKey,
} from "@tanstack/query-core"

import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import type { Page, PagePosition } from "../core/contracts.ts"
import type { ThreadLabels } from "../core/thread-labels.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { firstPosition, nextPosition } from "../core/feed-position.ts"
import { type Decision, isAllowed } from "../core/decision.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { threadLabelsOf } from "../i18n/thread-messages.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import type { Thread, ThreadMessage, ThreadMessageKind, ThreadPost, ThreadPosted } from "../thread/thread.ts"
import { threadKey } from "./keys.ts"
import { invalidateResource, writeRow } from "./resource-cache.ts"

type Pages = InfiniteData<Page<ThreadMessage>, PagePosition>

export type ThreadSnapshot = {
  /** Oldest first, as a conversation reads. */
  messages: ThreadMessage[]
  /** `thread.checkRead(row)`, its reason in the controller's locale; nothing is read while refused. */
  decision: Decision
  hasMore: boolean
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  isPending: boolean
}

export type ThreadControllerActions<P> = {
  /** `thread.check(kind, row)` for each of the thread's kinds. */
  can: (kind: ThreadMessageKind) => Decision
  /** Reads older messages; does nothing while a page is loading or when there's none. */
  loadMore: () => void
  refetch: () => void
  /**
   * Posts through `thread.post`, then adds the message to the conversation and, when the answer holds the record,
   * updates it in every cached copy and refreshes the resource's lists. Rejects as `thread.post` does.
   */
  post: (input: ThreadPost) => Promise<ThreadPosted<P>>
}

export type ThreadControllerOptions<P> = {
  client: QueryClient
  /** The record, for permission rules that read it. */
  row?: P | undefined
  /** Messages per read. Default 30. */
  size?: number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  labels?: ThreadLabels | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ThreadController<P> = Controller<ThreadSnapshot, ThreadControllerActions<P>> &
  ThreadControllerActions<P> & {
    readonly threadId: string
  }

export type ThreadBindingInputs<P, Id, F> = {
  thread: Thread<P, Id, F>
  id: Id
  row: P | undefined
  size: number | undefined
  enabled: boolean
  session: Session | undefined
  errors: Errors
  labels: ThreadLabels
}

export type ThreadBinding<P, Id, F> = {
  controller: ThreadController<P>
  snapshotFor: (inputs: ThreadBindingInputs<P, Id, F>) => ThreadSnapshot
  sync: (inputs: ThreadBindingInputs<P, Id, F>) => void
}

type BuiltThread = {
  queryKey: QueryKey
  queryHash: string
  decision: Decision
  queryEnabled: boolean
  options: DefaultedInfiniteQueryObserverOptions<Page<ThreadMessage>, Error, Pages, QueryKey, PagePosition>
}

function inOrder(pages: readonly Page<ThreadMessage>[]): ThreadMessage[] {
  const seen = new Map<string, ThreadMessage>()
  for (const page of pages) for (const message of page.items) if (!seen.has(message.id)) seen.set(message.id, message)
  return [...seen.values()].toReversed().toSorted((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
}

function makeThreadConfig<P, Id, F>(
  client: QueryClient,
  thread: Thread<P, Id, F>,
  id: Id,
  row: P | undefined,
  size: number,
  enabled: boolean,
  session: Session | undefined,
  errors: Errors,
  labels: ThreadLabels,
): BuiltThread {
  const resource = thread.resource
  const cursor = thread.options.source.cursor === true
  const allowed = thread.checkRead(row, { session, notAllowed: labels.notAllowedRead })
  const queryEnabled = enabled && isAllowed(allowed)
  const queryKey: QueryKey = threadKey(resource, thread.id, resource.idKey(id), sessionScope(session), size)
  const infiniteOptions: InfiniteQueryObserverOptions<Page<ThreadMessage>, Error, Pages, QueryKey, PagePosition> = {
    queryKey,
    initialPageParam: firstPosition(cursor),
    queryFn: (context) =>
      thread.read(id, { size, position: context.pageParam }, { session, errors, signal: context.signal, row }),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled: queryEnabled,
    staleTime: resource.staleTime,
  }
  const baseDefaults = client.defaultQueryOptions<Page<ThreadMessage>, Error, Pages, Pages, QueryKey>({
    queryKey,
    retry: false,
    enabled: queryEnabled,
    staleTime: resource.staleTime,
  })
  const defaulted: DefaultedInfiniteQueryObserverOptions<Page<ThreadMessage>, Error, Pages, QueryKey, PagePosition> = {
    ...infiniteOptions,
    queryHash: baseDefaults.queryHash,
    refetchOnReconnect: baseDefaults.refetchOnReconnect,
    throwOnError: baseDefaults.throwOnError,
    _optimisticResults: "optimistic",
  }
  return { queryKey, queryHash: hashKey(queryKey), decision: allowed, queryEnabled, options: defaulted }
}

function sameSnapshot(a: ThreadSnapshot, b: ThreadSnapshot): boolean {
  const sameAllowed =
    isAllowed(a.decision) || isAllowed(b.decision) ? a.decision === b.decision : a.decision.reason === b.decision.reason
  return (
    Object.is(a.messages, b.messages) &&
    sameAllowed &&
    a.hasMore === b.hasMore &&
    a.isLoading === b.isLoading &&
    a.isLoadingMore === b.isLoadingMore &&
    Object.is(a.error, b.error) &&
    a.isPending === b.isPending
  )
}

export function createThreadBinding<P, Id, F>(
  initialThread: Thread<P, Id, F>,
  initialId: Id,
  options: ThreadControllerOptions<P>,
): ThreadBinding<P, Id, F> {
  const { client } = options
  let thread = initialThread
  let id = initialId
  let row = options.row
  let size = options.size ?? 30
  let enabled = options.enabled !== false
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let labels = options.labels ?? threadLabelsOf(appLocale.get())

  let current = makeThreadConfig(client, thread, id, row, size, enabled, session, errors, labels)
  const observer = new InfiniteQueryObserver<Page<ThreadMessage>, Error, Pages, QueryKey, PagePosition>(
    client,
    current.options,
  )

  let ctrlCtx: ControllerContext | undefined
  let postingCell: { get: () => number; set: (next: number) => void } | undefined

  let lastRawError: unknown = null
  let lastMappedError: ServiceError | undefined
  function mapError(raw: unknown): ServiceError | undefined {
    if (raw === null || raw === undefined) {
      lastRawError = null
      lastMappedError = undefined
      return undefined
    }
    if (raw === lastRawError) return lastMappedError
    lastRawError = raw
    lastMappedError = toServiceError(raw)
    return lastMappedError
  }

  let cachedPages: readonly Page<ThreadMessage>[] | undefined
  let cachedMessages: ThreadMessage[] = []
  function messagesOf(pages: readonly Page<ThreadMessage>[] | undefined): ThreadMessage[] {
    if (pages === cachedPages) return cachedMessages
    cachedPages = pages
    cachedMessages = inOrder(pages ?? [])
    return cachedMessages
  }

  function buildSnapshot(
    allowed: Decision,
    queryEnabled: boolean,
    result: InfiniteQueryObserverResult<Pages, Error>,
    posting: number,
  ): ThreadSnapshot {
    return {
      messages: messagesOf(result.data?.pages),
      decision: allowed,
      hasMore: result.hasNextPage,
      isLoading: queryEnabled && result.isPending,
      isLoadingMore: result.isFetchingNextPage,
      error: mapError(result.error),
      isPending: posting > 0,
    }
  }

  const can = (kind: ThreadMessageKind): Decision => thread.check(kind, row, { session, notAllowed: labels.notAllowed })

  const base = defineController<ThreadSnapshot, ThreadControllerActions<P>>(
    (ctx) => {
      ctrlCtx = ctx
      const posting = ctx.state(0)
      postingCell = posting
      const batched = notifyManager.batchCalls(ctx.notify)

      ctx.isBusy(
        () => observer.getCurrentResult().isFetching,
        () => observer.getCurrentQuery().queryHash,
      )

      ctx.effect(() => {
        const stop = observer.subscribe(batched)
        observer.updateResult()
        return stop
      })

      ctx.onReset(() => {
        observer.setOptions(current.options)
      })

      const loadMore = (): void => {
        if (ctx.isDisposed()) return
        const result = observer.getCurrentResult()
        if (result.hasNextPage && !result.isFetchingNextPage) void ctx.track(observer.fetchNextPage())
      }

      const refetch = (): void => {
        if (!ctx.isDisposed()) void ctx.track(observer.refetch())
      }

      const post = (input: ThreadPost): Promise<ThreadPosted<P>> => {
        const targetKey = current.queryKey
        const targetResource = thread.resource
        const targetSession = session
        const sent = thread.post(id, input, {
          session: targetSession,
          errors,
          row,
          notAllowed: labels.notAllowed,
        })
        posting.set(posting.get() + 1)
        const finish = () => {
          posting.set(Math.max(0, posting.get() - 1))
        }
        return ctx.track(
          sent.then(
            (posted) => {
              finish()
              client.setQueryData<Pages>(targetKey, (data) => {
                const [first, ...rest] = data?.pages ?? []
                if (!data || !first) return data
                return { ...data, pages: [{ ...first, items: [posted.message, ...first.items] }, ...rest] }
              })
              if (posted.record !== undefined) {
                writeRow(client, targetResource, posted.record, { scope: sessionScope(targetSession) })
                void invalidateResource(client, targetResource)
              }
              return posted
            },
            (error: unknown) => {
              finish()
              throw error
            },
          ),
        )
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(current.decision, current.queryEnabled, result, posting.get())
        },
        readServer: () =>
          buildSnapshot(current.decision, current.queryEnabled, observer.getOptimisticResult(current.options), 0),
        actions: { can, loadMore, refetch, post },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope, name: "thread" },
  )

  function sync(inputs: ThreadBindingInputs<P, Id, F>): void {
    const nextSize = inputs.size ?? 30
    const next = makeThreadConfig(
      client,
      inputs.thread,
      inputs.id,
      inputs.row,
      nextSize,
      inputs.enabled,
      inputs.session,
      inputs.errors,
      inputs.labels,
    )
    const unchanged =
      inputs.thread === thread &&
      Object.is(inputs.id, id) &&
      Object.is(inputs.row, row) &&
      nextSize === size &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.labels === labels &&
      next.queryEnabled === current.queryEnabled &&
      next.queryHash === current.queryHash
    if (unchanged) return

    thread = inputs.thread
    id = inputs.id
    row = inputs.row
    size = nextSize
    enabled = inputs.enabled
    session = inputs.session
    errors = inputs.errors
    labels = inputs.labels
    current = next
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ThreadBindingInputs<P, Id, F>): ThreadSnapshot {
    const nextSize = inputs.size ?? 30
    const next = makeThreadConfig(
      client,
      inputs.thread,
      inputs.id,
      inputs.row,
      nextSize,
      inputs.enabled,
      inputs.session,
      inputs.errors,
      inputs.labels,
    )
    const matchesCommitted =
      inputs.thread === thread &&
      Object.is(inputs.id, id) &&
      Object.is(inputs.row, row) &&
      nextSize === size &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.labels === labels &&
      next.queryEnabled === current.queryEnabled &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(
      next.decision,
      next.queryEnabled,
      observer.getOptimisticResult(next.options),
      postingCell?.get() ?? 0,
    )
  }

  const controller: ThreadController<P> = {
    ...base,
    can: base.actions.can,
    loadMore: base.actions.loadMore,
    refetch: base.actions.refetch,
    post: base.actions.post,
    get threadId() {
      return thread.id
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a record `Thread` built on `defineController`: checks read/write permissions, loads pages
 * ordered oldest-first via `InfiniteQueryObserver`, appends posted messages to the cache and updates/invalidates the
 * parent record, with `settled()` and `reset()` and no React dependency. `useThread` is a thin React binding over the
 * same controller.
 */
export function createThread<P, Id, F>(
  thread: Thread<P, Id, F>,
  id: Id,
  options: ThreadControllerOptions<P>,
): ThreadController<P> {
  return createThreadBinding(thread, id, options).controller
}
