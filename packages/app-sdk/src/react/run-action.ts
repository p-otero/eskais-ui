import type { QueryClient } from "@tanstack/query-core"

import type { Action } from "../action/action.ts"
import { actionTargetOf, type ActionOn } from "../action/action-on.ts"
import type { ActionResult } from "../action/action-result.ts"
import { failedRun } from "../action/failed-run.ts"
import { ActionRefusedError } from "../core/decision.ts"
import { ServiceFailure } from "../core/errors.ts"
import { attemptAction, type ActionLayer } from "./action-controller.ts"

/** What `runAction` acts on and with: the input required unless the action takes none. */
export type RunActionOptions<T, I> = { on?: ActionOn<T> } & (undefined extends I ? { input?: I } : { input: I })

/**
 * Runs an action outside `useAction`, through the one path (its input, checks, concurrency, audit), its
 * `optimistic` change shown and put back on failure. Never rejects: `{ ok: true, value }`, or `{ ok: false, reason,
 * message }` worded by the `DataLayer`'s error policy. `throwIfFailed` turns a failure into an agent step's error.
 */
export function runAction<T, I, R, E extends string | number = never>(
  client: QueryClient,
  action: Action<T, I, R, E>,
  { on, input }: RunActionOptions<NoInfer<T>, NoInfer<I>>,
  layer: ActionLayer,
): Promise<ActionResult<R, E>> {
  return attemptAction(client, action, actionTargetOf(on), input, layer).then(
    (value) => ({ ok: true, value }),
    (failure: unknown) => {
      const classified = action.failureOf(layer.errors.classify(failure))
      const error =
        failure instanceof ActionRefusedError ? { ...classified, message: failure.decision.reason } : classified
      return failedRun<E>(failure, error, layer.errors.text(error, layer.locale, layer.labels?.errors), (failed) =>
        layer.errors.fieldTexts(failed, layer.locale),
      )
    },
  )
}

/** A run's value, or what failed it thrown (a refusal, the service's error), else a `ServiceFailure` with its sentence. */
export function throwIfFailed<R>(result: ActionResult<R, string>): R {
  if (result.ok) return result.value
  if (result.error.cause instanceof Error) throw result.error.cause
  throw new ServiceFailure({ ...result.error, message: result.message })
}
