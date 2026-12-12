import type { Audit } from "../audit/audit.ts"
import { audited } from "../audit/audited.ts"
import { Idempotency, Operation, type ResourceAction } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { firstRefusal, refusedError, type Allowed } from "../core/refusal.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Resource } from "./resource-types.ts"
import type { Session } from "../session/session.ts"

export type WriteOptions = {
  signal?: AbortSignal | undefined
  idempotencyKey?: string | undefined
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`, which the audit log then names. */
  session?: Session | undefined
}

export type ResourceWriterLayer = {
  session: Session | undefined
  errors: Errors
  audit: Audit | undefined
  labels: Pick<DataLabels, "notAllowed" | "refusal">
}

/**
 * Whether the session may run `action` on every one of `rows`, the records as the app holds them; without any, it asks
 * `resource.check` in general, as a bulk button does.
 */
export function checkWrite<T, Id, F>(
  resource: Resource<T, Id, F>,
  action: ResourceAction,
  rows: readonly T[],
  context: { session: Session | undefined; notAllowed: string },
): Allowed {
  if (rows.length === 0) return resource.check(action, undefined, context)
  return firstRefusal(...rows.map((row) => resource.check(action, row, context)))
}

/**
 * A resource's writes through the layer's error policy, each recorded in its audit log without waiting for it. One the
 * session may not make fails with why, before it reaches the service.
 */
export function resourceWriter<T, Id, F>(resource: Resource<T, Id, F>, layer: ResourceWriterLayer) {
  const { errors, audit, labels } = layer
  return <Value>(
    action: ResourceAction,
    options: WriteOptions,
    call: (context: CallContext) => Promise<Value>,
    recorded: { ids: readonly Id[]; input?: unknown; rows?: readonly T[] } = { ids: [] },
  ): Promise<Value> => {
    const session = options.session ?? layer.session
    return audited(
      audit,
      {
        session,
        resource: resource.key,
        operation: action,
        ids: recorded.ids.map((id) => resource.idKey(id)),
        input: recorded.input,
      },
      async () => {
        const allowed = checkWrite(resource, action, recorded.rows ?? [], { session, notAllowed: labels.notAllowed })
        if (allowed !== true) throw refusedError(action, allowed.reason || undefined, labels.refusal)
        return errors.run(call, {
          operation: Operation.mutation,
          session,
          signal: options.signal,
          idempotency: resource.options.idempotency?.[action] ?? Idempotency.none,
          idempotencyKey: options.idempotencyKey,
        })
      },
      { wait: false },
    )
  }
}
