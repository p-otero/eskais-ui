import type { Audit } from "../audit/audit.ts"
import { audited } from "../audit/audited.ts"
import { Idempotency, Operation, ServiceErrorKind, type ResourceAction } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { combine, type Decision, isAllowed, refusedError } from "../core/decision.ts"
import type { Errors } from "../errors/define-errors.ts"
import { fingerprint, keptKey } from "../action/kept-keys.ts"
import { callerKey } from "../session/caller-key.ts"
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
  /** Refreshes the rows the screen holds, after the server refused a write (403) or found them out of date (409). */
  stale?: (() => unknown) | undefined
}

// Spec: `can` decides on the rows the app holds and reads the others by id, as a run by id does; a resource with no
// `can` reads none.
async function rowsToCheck<T, Id, F>(
  resource: Resource<T, Id, F>,
  recorded: { ids: readonly Id[]; rows?: readonly T[] | undefined },
  read: (id: Id) => Promise<T>,
): Promise<readonly T[]> {
  const held = recorded.rows ?? []
  if (resource.options.can === undefined) return held
  const found = new Set(held.map((row) => resource.idKey(resource.idOf(row))))
  const missing = recorded.ids.filter((id) => !found.has(resource.idKey(id)))
  return [...held, ...(await Promise.all(missing.map(read)))]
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
): Decision {
  if (rows.length === 0) return resource.check(action, undefined, context)
  return combine(...rows.map((row) => resource.check(action, row, context)))
}

/**
 * A resource's writes through the layer's error policy, each recorded in its audit log without waiting for it. One the
 * session may not make fails with why, before it reaches the service; one the server refuses or finds out of date
 * refreshes the rows (`stale`).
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
    const idempotency = resource.options.idempotency?.[action] ?? Idempotency.none
    const ids = recorded.ids.map((id) => resource.idKey(id))
    const kept =
      idempotency === Idempotency.key && options.idempotencyKey === undefined
        ? keptKey(resource, callerKey(session), fingerprint([action, ids], recorded.input))
        : undefined
    return audited(
      audit,
      {
        session,
        resource: resource.key,
        operation: action,
        ids,
        input: recorded.input,
      },
      async () => {
        const rows = await rowsToCheck(resource, recorded, (id) =>
          errors.run((context) => resource.service.get(id, context), {
            operation: Operation.query,
            session,
            signal: options.signal,
          }),
        )
        const allowed = checkWrite(resource, action, rows, { session, notAllowed: labels.notAllowed })
        if (!isAllowed(allowed)) throw refusedError(action, allowed.reason || undefined, labels.refusal)
        return errors
          .run(call, {
            operation: Operation.mutation,
            session,
            signal: options.signal,
            idempotency,
            idempotencyKey: kept?.key ?? options.idempotencyKey,
          })
          .then((value) => {
            kept?.answered()
            return value
          })
          .catch((failure: unknown) => {
            const { kind } = errors.classify(failure)
            if (kind === ServiceErrorKind.forbidden || kind === ServiceErrorKind.conflict) void layer.stale?.()
            throw failure
          })
      },
      { wait: false },
    )
  }
}
