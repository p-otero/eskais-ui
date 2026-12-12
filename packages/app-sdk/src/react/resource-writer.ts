import type { Audit } from "../audit/audit.ts"
import { audited } from "../audit/audited.ts"
import { Idempotency, Operation, type ResourceAction } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Resource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"

export type WriteOptions = {
  signal?: AbortSignal | undefined
  idempotencyKey?: string | undefined
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`, which the audit log then names. */
  session?: Session | undefined
}

/** A resource's writes through the layer's error policy, each recorded in its audit log without waiting for it. */
export function resourceWriter<T, Id, F>(
  resource: Resource<T, Id, F>,
  layer: { session: Session | undefined; errors: Errors; audit: Audit | undefined },
) {
  const { errors, audit } = layer
  return <Value>(
    action: ResourceAction,
    options: WriteOptions,
    call: (context: CallContext) => Promise<Value>,
    recorded: { ids: readonly Id[]; input?: unknown } = { ids: [] },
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
      () =>
        errors.run(call, {
          operation: Operation.mutation,
          session,
          signal: options.signal,
          idempotency: resource.options.idempotency?.[action] ?? Idempotency.none,
          idempotencyKey: options.idempotencyKey,
        }),
      { wait: false },
    )
  }
}
