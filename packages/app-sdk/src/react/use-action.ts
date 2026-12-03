"use client"

import { useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query"
import { useCallback, useState } from "react"

import type { Action, ActionTarget } from "../action.ts"
import { assumeType } from "../assume.ts"
import { ActionTargetKind, ServiceErrorKind } from "../constants.ts"
import type { Page } from "../contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../errors.ts"
import type { Allowed } from "../refusal.ts"
import type { AnyResource } from "../resource.ts"
import type { Session } from "../session.ts"
import { useDataLayer } from "./data-layer.tsx"
import { invalidateResource } from "./use-resource.ts"

const noTarget = { kind: ActionTargetKind.none } as const

type Snapshot = [QueryKey, unknown][]

function applyOptimistic<T, I>(
  client: QueryClient,
  resource: AnyResource,
  rows: readonly T[],
  update: (row: T, input: I) => T,
  input: I,
): Snapshot {
  const ids = new Set(rows.map((row) => resource.idKey(resource.idOf(row))))
  const snapshot: Snapshot = client.getQueriesData({ queryKey: resource.queryKey })
  client.setQueriesData<Page<T>>({ queryKey: [...resource.queryKey, "page"] }, (page) =>
    page
      ? {
          ...page,
          items: page.items.map((row) => (ids.has(resource.idKey(resource.idOf(row))) ? update(row, input) : row)),
        }
      : page,
  )
  return snapshot
}

type Outcome<R> = { ok: true; result: R } | { ok: false; error: ServiceError; failure: ServiceFailure }

async function perform<T, I, R>(
  client: QueryClient,
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: unknown,
  session: Session | undefined,
): Promise<Outcome<R>> {
  const resource = action.options.resource
  let snapshot: Snapshot = []
  try {
    const parsed = await action.parseInput(input)
    const optimistic = action.options.optimistic
    if (optimistic && resource) snapshot = applyOptimistic(client, resource, action.rowsOf(target), optimistic, parsed)
    const result = await action.execute(target, parsed, { session })
    const refreshed = [resource, ...(action.options.invalidates ?? [])].flatMap((entry) =>
      entry ? [invalidateResource(client, entry)] : [],
    )
    await Promise.all(refreshed)
    return { ok: true, result }
  } catch (failure) {
    for (const [key, data] of snapshot) client.setQueryData(key, data)
    const error = toServiceError(failure)
    return { ok: false, error, failure: failure instanceof ServiceFailure ? failure : new ServiceFailure(error) }
  }
}

export type ActionState<R> = {
  /** Runs it on the hook's target (or `options.target`): checks permission, validates input, updates optimistically. */
  run(input?: unknown, options?: { target?: ActionTarget<unknown> }): Promise<R | undefined>
  pending: boolean
  allowed: Allowed
  error: ServiceError | undefined
}

/**
 * Runs an action from anywhere: pending while it goes, its permission for the target, and the error. The rows change
 * at once with `optimistic` and roll back on failure; its resource and `invalidates` refresh afterwards.
 */
export function useAction<T, I, R>(action: Action<T, I, R>, target?: ActionTarget<T>): ActionState<R> {
  const { session, labels } = useDataLayer()
  const client = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ServiceError | undefined>()
  const fixed: ActionTarget<T> = target ?? noTarget
  const allowed = action.check(fixed, session, labels.notAllowed)

  const run = useCallback(
    async (input?: unknown, options: { target?: ActionTarget<unknown> } = {}) => {
      // Workaround: a target passed to `run` is for this action's rows; React hooks can't carry `T` through options.
      const chosen = options.target ? assumeType<ActionTarget<T>>(options.target) : fixed
      const permitted = action.check(chosen, session, labels.notAllowed)
      if (permitted !== true) {
        const refusal = serviceError(ServiceErrorKind.forbidden, permitted.reason)
        setError(refusal)
        throw new ServiceFailure(refusal)
      }
      setPending(true)
      setError(undefined)
      const outcome = await perform(client, action, chosen, input, session)
      setPending(false)
      if (outcome.ok) return outcome.result
      setError(outcome.error)
      throw outcome.failure
    },
    [action, client, fixed, labels.notAllowed, session],
  )

  return { run, pending: pending || action.running(), allowed, error }
}
