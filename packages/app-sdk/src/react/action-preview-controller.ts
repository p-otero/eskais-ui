import {
  hashKey,
  notifyManager,
  QueryObserver,
  type DefaultedQueryObserverOptions,
  type QueryClient,
  type QueryKey,
  type QueryObserverResult,
} from "@tanstack/react-query"

import type { ActionTarget, AnyAction } from "../action/action.ts"
import type { ActionPreview } from "../action/action-preview.ts"
import { idsOf, rowsOf, stable } from "../approval/approval-call.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import type { Session } from "../session/session.ts"
import { previewKey } from "./keys.ts"

export type ActionPreviewSnapshot = {
  preview: ActionPreview | undefined
  isLoading: boolean
  /** Why there's no preview: the action declares none, the session can't run it, or its `preview` failed. */
  error: ServiceError | undefined
}

export type ActionPreviewControllerActions = {
  refetch: () => void
}

export type ActionPreviewControllerOptions = {
  client: QueryClient
  input?: unknown
  /** Default true. */
  enabled?: boolean | undefined
  session?: Session | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionPreviewController = Controller<ActionPreviewSnapshot, ActionPreviewControllerActions> &
  ActionPreviewControllerActions & {
    readonly actionId: string
  }

export type ActionPreviewBindingInputs = {
  action: AnyAction
  target: ActionTarget<unknown>
  input: unknown
  enabled: boolean
  session: Session | undefined
}

export type ActionPreviewBinding = {
  controller: ActionPreviewController
  snapshotFor: (inputs: ActionPreviewBindingInputs) => ActionPreviewSnapshot
  sync: (inputs: ActionPreviewBindingInputs) => void
}

type BuiltPreview = {
  queryHash: string
  queryEnabled: boolean
  options: DefaultedQueryObserverOptions<ActionPreview, Error, ActionPreview, ActionPreview, QueryKey>
}

function callOf(action: AnyAction, target: ActionTarget<unknown>, input: unknown): string {
  const resource = action.options.resource
  const rows = resource ? idsOf(target, resource) : rowsOf(target)
  return stable([target.kind, rows, input ?? null])
}

function makePreviewConfig(
  client: QueryClient,
  action: AnyAction,
  target: ActionTarget<unknown>,
  input: unknown,
  enabled: boolean,
  session: Session | undefined,
): BuiltPreview {
  const queryEnabled = action.previews && enabled
  const queryKey: QueryKey = previewKey(action.id, callOf(action, target, input), session)
  const defaulted = client.defaultQueryOptions<ActionPreview, Error, ActionPreview, ActionPreview, QueryKey>({
    queryKey,
    enabled: queryEnabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => action.preview(target, input, { signal, session }),
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(queryKey), queryEnabled, options: defaulted }
}

function sameSnapshot(a: ActionPreviewSnapshot, b: ActionPreviewSnapshot): boolean {
  return Object.is(a.preview, b.preview) && a.isLoading === b.isLoading && Object.is(a.error, b.error)
}

export function createActionPreviewBinding(
  initialAction: AnyAction,
  initialTarget: ActionTarget<unknown>,
  options: ActionPreviewControllerOptions,
): ActionPreviewBinding {
  const { client } = options
  let action = initialAction
  let target = initialTarget
  let input: unknown = options.input
  let enabled = options.enabled !== false
  let session = options.session

  let current = makePreviewConfig(client, action, target, input, enabled, session)
  const observer = new QueryObserver<ActionPreview, Error, ActionPreview, ActionPreview, QueryKey>(
    client,
    current.options,
  )

  let ctrlCtx: ControllerContext | undefined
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
    queryEnabled: boolean,
    result: QueryObserverResult<ActionPreview, Error>,
  ): ActionPreviewSnapshot {
    return {
      preview: queryEnabled ? result.data : undefined,
      isLoading: queryEnabled && result.isLoading,
      error: queryEnabled ? mapError(result.error) : undefined,
    }
  }

  const base = defineController<ActionPreviewSnapshot, ActionPreviewControllerActions>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(ctx.notify)

      ctx.isBusy(() => current.queryEnabled && observer.getCurrentResult().isFetching)

      ctx.effect(() => {
        const stop = observer.subscribe(batched)
        observer.updateResult()
        return stop
      })

      ctx.onReset(() => {
        observer.setOptions(current.options)
      })

      const refetch = (): void => {
        if (!ctx.isDisposed() && current.queryEnabled) void ctx.track(observer.refetch())
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(current.queryEnabled, result)
        },
        readServer: () => buildSnapshot(current.queryEnabled, observer.getOptimisticResult(current.options)),
        actions: { refetch },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope },
  )

  function sync(inputs: ActionPreviewBindingInputs): void {
    const next = makePreviewConfig(client, inputs.action, inputs.target, inputs.input, inputs.enabled, inputs.session)
    const unchanged =
      inputs.action === action &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      next.queryEnabled === current.queryEnabled &&
      next.queryHash === current.queryHash
    if (unchanged) return

    action = inputs.action
    target = inputs.target
    input = inputs.input
    enabled = inputs.enabled
    session = inputs.session
    current = next
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionPreviewBindingInputs): ActionPreviewSnapshot {
    const next = makePreviewConfig(client, inputs.action, inputs.target, inputs.input, inputs.enabled, inputs.session)
    const matchesCommitted =
      inputs.action === action &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      next.queryEnabled === current.queryEnabled &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(next.queryEnabled, observer.getOptimisticResult(next.options))
  }

  const controller: ActionPreviewController = {
    ...base,
    refetch: base.actions.refetch,
    get actionId() {
      return action.id
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for an action's dry-run `preview` built on `defineController`: checks permissions and previews
 * changes without committing, tracks `settled()` and `reset()`, with no React dependency. `useActionPreview` is a
 * thin React binding over the same controller.
 */
export function createActionPreview(
  action: AnyAction,
  target: ActionTarget<unknown>,
  options: ActionPreviewControllerOptions,
): ActionPreviewController {
  return createActionPreviewBinding(action, target, options).controller
}
