import {
  hashKey,
  notifyManager,
  QueryObserver,
  type DefaultedQueryObserverOptions,
  type QueryClient,
  type QueryKey,
  type QueryObserverResult,
} from "@tanstack/query-core"

import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { Operation } from "../core/constants.ts"
import type { CallContext, Version } from "../core/contracts.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { relationsRead, resolveRelations } from "../resource/relation-support.ts"
import { refreshPolicy, type RefreshPolicy, type Resource } from "../resource/resource.ts"
import type { ResolvedRefresh } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import { resourceDetailKey, resourceDetailWithKey } from "./keys.ts"
import { politeRead, refreshOptions } from "./polling.ts"
import { relationContext } from "./relation-context.ts"

const resourceMeta = { serverData: "resource" }
const emptyPaths: readonly string[] = []

export type ResourceRefreshPolicy = Pick<RefreshPolicy, "onFocus" | "onReconnect" | "interval" | "staleTime">

export type ResourceSnapshot<T> = {
  row: T | undefined
  version: Version | undefined
  isLoading: boolean
  error: ServiceError | undefined
}

export type ResourceControllerActions<Id> = {
  refetch: () => void
  /** Switches the record id observed by this controller (`undefined` pauses reading). */
  setId: (id: Id | undefined) => void
}

export type ResourceControllerOptions = {
  client: QueryClient
  session?: CallContext["session"] | undefined
  errors?: Errors | undefined
  paths?: readonly string[] | undefined
  /**
   * When the record reloads: on focus and on reconnect as the resource's `refresh` by default, and every `interval` ms
   * while the page is visible only when it's given here.
   */
  refresh?: ResourceRefreshPolicy | undefined
  /**
   * `true` (default) subscribes and starts reading immediately, for headless code and tests.
   * `false` waits for the first `subscribe()` listener and stops when the last unsubscribes, for React SSR and
   * StrictMode.
   */
  autoStart?: boolean | undefined
  /** Optional controller scope for atomic test resets and leak checks. */
  scope?: ControllerScope | undefined
}

export type ResourceController<T, Id> = Controller<ResourceSnapshot<T>, ResourceControllerActions<Id>> &
  ResourceControllerActions<Id> & {
    readonly resourceKey: string
  }

export type ResourceBindingInputs<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id | undefined
  session: CallContext["session"]
  errors: Errors
  paths: readonly string[] | undefined
  refresh: ResourceRefreshPolicy | undefined
}

export type ResourceBinding<T, Id, F> = {
  controller: ResourceController<T, Id>
  snapshotFor: (inputs: ResourceBindingInputs<T, Id, F>) => ResourceSnapshot<T>
  sync: (inputs: ResourceBindingInputs<T, Id, F>) => void
}

type BuiltDetail<T> = {
  queryHash: string
  options: DefaultedQueryObserverOptions<T, Error, T, T, QueryKey>
}

function resolveDetailPolicy<T, Id, F>(
  resource: Resource<T, Id, F>,
  refresh: ResourceRefreshPolicy | undefined,
): ResolvedRefresh {
  return { ...refreshPolicy(resource, refresh), interval: refresh?.interval ?? false }
}

function sameDetailPolicy(a: ResolvedRefresh, b: ResolvedRefresh): boolean {
  return (
    a.onFocus === b.onFocus &&
    a.onReconnect === b.onReconnect &&
    a.interval === b.interval &&
    a.staleTime === b.staleTime
  )
}

function samePaths(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index])
}

function makeDetailConfig<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  session: CallContext["session"],
  errors: Errors,
  paths: readonly string[],
  policy: ResolvedRefresh,
): BuiltDetail<T> {
  const key = id === undefined ? "" : resource.idKey(id)
  const scope = sessionScope(session)
  const include = relationsRead(resource.relations, paths)
  const queryKey = resourceDetailWithKey(resource, key, include, scope)
  // Spec: the plain record's read is shared by every caller of this id, so it runs on its own query's signal.
  const readPlain = (staleTime: number) =>
    client.fetchQuery<T>({
      queryKey: resourceDetailKey(resource, key, scope),
      queryFn: ({ signal }) => {
        if (id === undefined) return Promise.reject(new TypeError("No id."))
        return errors.run((call) => resource.service.get(id, call), { operation: Operation.query, signal, session })
      },
      retry: false,
      staleTime,
    })
  const defaulted = client.defaultQueryOptions<T, Error, T, T, QueryKey>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, async () => {
        const { signal } = context
        if (id === undefined) return Promise.reject(new TypeError("No id."))
        if (include.length === 0) {
          return errors.run((call) => resource.service.get(id, call), { operation: Operation.query, signal, session })
        }
        const reloads = client.getQueryData(queryKey) !== undefined
        const plain = await readPlain(reloads ? 0 : policy.staleTime)
        const [row] = await resolveRelations(resource, [plain], paths, {
          ...relationContext(client, session),
          signal,
          session,
        })
        if (row === undefined) throw new TypeError("No record.")
        return row
      }),
    enabled: id !== undefined,
    ...refreshOptions(policy),
    retry: false,
    meta: resourceMeta,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(queryKey), options: defaulted }
}

export function createResourceBinding<T, Id, F>(
  initialResource: Resource<T, Id, F>,
  initialId: Id | undefined,
  options: ResourceControllerOptions,
): ResourceBinding<T, Id, F> {
  const { client } = options
  let resource = initialResource
  let id = initialId
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let paths = options.paths ?? emptyPaths
  let policy = resolveDetailPolicy(resource, options.refresh)

  let current = makeDetailConfig(client, resource, id, session, errors, paths, policy)
  const observer = new QueryObserver<T, Error, T, T, QueryKey>(client, current.options)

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

  function buildSnapshot(
    targetResource: Resource<T, Id, F>,
    targetId: Id | undefined,
    result: QueryObserverResult<T, Error>,
  ): ResourceSnapshot<T> {
    const row = result.data
    return {
      row,
      version: row === undefined ? undefined : targetResource.versionOf(row),
      isLoading: targetId !== undefined && result.isPending,
      error: mapError(result.error),
    }
  }

  let ctrlCtx: ControllerContext | undefined

  function refreshOptionsOnObserver() {
    current = makeDetailConfig(client, resource, id, session, errors, paths, policy)
    observer.setOptions(current.options)
  }

  const base = defineController<ResourceSnapshot<T>, ResourceControllerActions<Id>>(
    (ctx) => {
      ctrlCtx = ctx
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
        id = initialId
        refreshOptionsOnObserver()
      })

      const refetch = (): void => {
        if (!ctx.isDisposed()) void observer.refetch()
      }

      const setId = (nextId: Id | undefined): void => {
        if (ctx.isDisposed() || Object.is(id, nextId)) return
        id = nextId
        refreshOptionsOnObserver()
        ctx.notify()
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(resource, id, result)
        },
        readServer: () => buildSnapshot(resource, id, observer.getOptimisticResult(current.options)),
        actions: { refetch, setId },
      }
    },
    { autoStart: options.autoStart, scope: options.scope, name: "record", resource: initialResource.key },
  )

  function sync(inputs: ResourceBindingInputs<T, Id, F>): void {
    const nextPaths = inputs.paths ?? emptyPaths
    const nextPolicy = resolveDetailPolicy(inputs.resource, inputs.refresh)
    const next = makeDetailConfig(
      client,
      inputs.resource,
      inputs.id,
      inputs.session,
      inputs.errors,
      nextPaths,
      nextPolicy,
    )
    const unchanged =
      inputs.resource === resource &&
      Object.is(inputs.id, id) &&
      inputs.session === session &&
      inputs.errors === errors &&
      samePaths(paths, nextPaths) &&
      sameDetailPolicy(policy, nextPolicy) &&
      next.queryHash === current.queryHash
    if (unchanged) return

    resource = inputs.resource
    id = inputs.id
    session = inputs.session
    errors = inputs.errors
    paths = nextPaths
    policy = nextPolicy
    current = next
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ResourceBindingInputs<T, Id, F>): ResourceSnapshot<T> {
    const nextPaths = inputs.paths ?? emptyPaths
    const nextPolicy = resolveDetailPolicy(inputs.resource, inputs.refresh)
    const next = makeDetailConfig(
      client,
      inputs.resource,
      inputs.id,
      inputs.session,
      inputs.errors,
      nextPaths,
      nextPolicy,
    )
    const matchesCommitted =
      inputs.resource === resource &&
      Object.is(inputs.id, id) &&
      inputs.session === session &&
      inputs.errors === errors &&
      samePaths(paths, nextPaths) &&
      sameDetailPolicy(policy, nextPolicy) &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(inputs.resource, inputs.id, observer.getOptimisticResult(next.options))
  }

  const controller: ResourceController<T, Id> = {
    ...base,
    refetch: base.actions.refetch,
    setId: base.actions.setId,
    get resourceKey() {
      return resource.key
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a single resource record (with optional related `paths` resolved through the shared cache,
 * rate-limited polling, `settled()`, `reset()` and `dispose()`), built on `defineController`. `useResource` is a thin
 * React binding over the same controller.
 */
export function createResource<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: ResourceControllerOptions,
): ResourceController<T, Id> {
  return createResourceBinding(resource, id, options).controller
}
