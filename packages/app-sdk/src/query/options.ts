import { actorAttempt } from "../action/action-call.ts"
import { isQueryKey } from "../action/action-options.ts"
import type { Action } from "../action/action.ts"
import type { ActionFailed, ActionFailure } from "../action/action-result.ts"
import type { ActionRunOptions, AppActor } from "../app/app-actor-types.ts"
import { tookTheCall } from "../core/decision.ts"
import { ServiceFailure, toServiceError } from "../core/errors.ts"
import { Idempotency } from "../core/constants.ts"
import type { NamedQuery } from "../query/query.ts"
import { scopedKey } from "../session/scope.ts"

/** Who reads or runs: `app.as(user)`. */
export type ActorOption = { me: AppActor }

type Invalidating = { invalidateQueries(filters: { queryKey: readonly unknown[] }): Promise<unknown> }

/** Who runs, and the app's `QueryClient` to refresh after a run on a TanStack Query older than 5.89. */
export type MutationActorOption = ActorOption & { client?: Invalidating | undefined }

/** What `queryOptionsOf` gives `useQuery`, `useSuspenseQuery`, `prefetchQuery` or a `QueryObserver`. */
export type AppQueryOptions<D> = {
  queryKey: readonly unknown[]
  queryFn: (context: { signal: AbortSignal }) => Promise<D>
  refetchInterval?: number
  refetchOnWindowFocus?: boolean
}

/** What a mutation of an action takes: its target (a row, its id, rows or ids) and its input, required when the action's is. */
export type ActionVariables<T, I> = Pick<ActionRunOptions<T, I>, "on" | "input">

/**
 * What a mutation rejects with: a `ServiceFailure` worded for the person, with the run's `failure` and its `reason`,
 * one of `ActionFailure` or the action's own `errors`' keys, for the same `switch` as `run`'s result.
 */
export class ActionMutationError<E extends string | number = never> extends ServiceFailure {
  override name = "ActionMutationError"
  readonly failure: ActionFailed<E>
  readonly reason: ActionFailure | E

  constructor(failure: ActionFailed<E>, cause: unknown) {
    super({ ...toServiceError(cause), message: failure.message, cause })
    this.failure = failure
    this.reason = failure.reason
  }
}

/** What `mutationOptionsOf` gives `useMutation` or a `MutationObserver`. */
export type AppMutationOptions<T, I, R, E extends string | number = never> = {
  mutationKey: readonly unknown[]
  /** Runs it as `me`, then refreshes its resource, the resources showing it and its `invalidates` in the client. */
  mutationFn: (variables: ActionVariables<T, I>, context?: { client?: Invalidating }) => Promise<R>
  /** A write is sent again only when it's safe. Its `error` types `useMutation`'s: an `ActionMutationError<E>`. */
  retry: (failureCount: number, error: ActionMutationError<E>) => boolean
}

const retries = 2

// Spec: a failed mutation rejects with the person's sentence and the run's reason, what it threw as its `cause` for `decisionOf`.
async function sentenced<T, I, R, E extends string | number>(
  action: Action<T, I, R, E>,
  failure: unknown,
): Promise<never> {
  // Perf: a failure loads its wording on demand, as `run`'s does.
  const { actorFailure } = await import("../app/actor-failure.ts")
  const failed = actorFailure<E>(failure, (error) => action.failureOf(error), action.locale)
  throw new ActionMutationError<E>(failed, failure)
}

/**
 * A query or metric as options for the app's own TanStack Query: its key followed by `me`'s tenant and user, so two
 * people never share a copy (the key alone still invalidates every copy), a `queryFn` that reads as `me` (the server's
 * failure as it is), and its `refresh` as `refetchInterval` and `refetchOnWindowFocus`. Spread your own beside them.
 */
export function queryOptionsOf<D>(query: NamedQuery<D>, { me }: ActorOption): AppQueryOptions<D> {
  const { interval, onFocus } = query.refresh ?? {}
  return {
    queryKey: scopedKey(query.key, me),
    queryFn: ({ signal }) => query.load({ session: me, signal }),
    ...(interval === undefined ? {} : { refetchInterval: interval }),
    ...(onFocus === undefined ? {} : { refetchOnWindowFocus: onFocus }),
  }
}

/**
 * An action as options for `useMutation`: `mutate({ on, input })` runs it as `me`, then refreshes its resource and its
 * `invalidates` (all an action with no resource refreshes). A write is sent again only when idempotent or keyed. It
 * rejects as TanStack's `onError` needs: a `ServiceFailure`; `decisionOf(error)` from `@eskais/app-sdk` reads a refusal.
 */
export function mutationOptionsOf<T, I, R, E extends string | number = never>(
  action: Action<T, I, R, E>,
  { me, client }: MutationActorOption,
): AppMutationOptions<T, I, R, E> {
  const idempotency = action.options.idempotency ?? Idempotency.none
  return {
    mutationKey: [action.id],
    mutationFn: async (variables, context) => {
      const target = context?.client ?? client
      const refresh = async () => {
        if (target !== undefined)
          await Promise.all(
            action
              .refreshes()
              .map((entry) => target.invalidateQueries({ queryKey: isQueryKey(entry) ? entry : entry.queryKey })),
          )
      }
      const done = await me[actorAttempt](action, variables).catch(async (failure: unknown) => {
        if (tookTheCall(failure)) await refresh()
        return sentenced(action, failure)
      })
      await refresh()
      return done
    },
    retry: (failureCount, error) => idempotency !== Idempotency.none && failureCount < retries && error.retryable,
  }
}
