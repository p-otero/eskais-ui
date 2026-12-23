import type { QueryClient } from "@tanstack/query-core"
import { isAllowed } from "../core/decision.ts"

import type { Audit } from "../audit/audit.ts"
import { EditConflict, isEditConflictError } from "../concurrency/concurrency.ts"
import { Operation, ResourceAction } from "../core/constants.ts"
import type { Version } from "../core/contracts.ts"
import type { ActionLabels } from "../core/data-labels.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Resource } from "../resource/resource-types.ts"
import { checkWrite, resourceWriter, type WriteOptions } from "../resource/resource-writer.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { inSessionScope, resourceDetailKey } from "./keys.ts"
import { cachedRows, changeCachedRows, restoreCache } from "./optimistic.ts"
import { invalidateResource, writeRow } from "./resource-cache.ts"
import { writesOf } from "../core/service-writes.ts"

export type UpdateOptions<T> = WriteOptions & {
  /** A newer version on the server is an `EditConflict`. */
  version?: Version | undefined
  /** The conflict's `base`; default the cached record. */
  base?: T | undefined
  /** Shows the change in every cached copy at once and puts it back on failure: `true` merges the patch. */
  optimistic?: boolean | ((row: T) => T)
}

export type ResourceUpdateLayer = {
  client: QueryClient
  session: Session | undefined
  errors: Errors
  audit: Audit | undefined
  labels: ActionLabels
}

function isServerRow<T>(value: unknown): value is T {
  return value !== undefined
}

export async function conflictOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  layer: Pick<ResourceUpdateLayer, "session" | "errors">,
  raw: unknown,
  id: Id,
  options: WriteOptions & { version?: Version | undefined },
  base: T | undefined,
  mine: Partial<T>,
): Promise<unknown> {
  const error = layer.errors.classify(raw)
  if (!isEditConflictError(error, options.version !== undefined)) return raw
  const current = isServerRow<T>(error.current)
    ? error.current
    : await layer.errors.run((context) => resource.service.get(id, context), {
        operation: Operation.query,
        session: options.session ?? layer.session,
      })
  return new EditConflict<T>(error, { current, base, mine })
}

export async function updateResourceRow<T, Id, F, Update = Partial<T>>(
  resource: Resource<T, Id, F>,
  layer: ResourceUpdateLayer,
  id: Id,
  given: Update,
  options: UpdateOptions<T> = {},
): Promise<T> {
  const { client, session, errors, audit, labels } = layer
  const scope = sessionScope(session)
  const write = resourceWriter(resource, {
    session,
    errors,
    audit,
    labels,
    stale: () => invalidateResource(client, resource),
  })
  const patch = resource.inputOf(given)
  const key = resource.idKey(id)
  const base = options.base ?? client.getQueryData<T>(resourceDetailKey(resource, key, scope))
  const rows =
    base === undefined ? cachedRows(client, resource, [key], (queryKey) => inSessionScope(queryKey, scope)) : [base]
  const { optimistic = false } = options
  const as = { session: options.session ?? session, notAllowed: labels.notAllowed }
  const allowed = isAllowed(checkWrite(resource, ResourceAction.update, rows, as))
  const show = optimistic === true ? (row: T): T => Object.assign({}, row, patch) : optimistic
  const snapshot = show === false || !allowed ? undefined : await changeCachedRows(client, resource, [key], show)
  try {
    const row = await write(
      ResourceAction.update,
      options,
      (context) => writesOf(resource.service).update(id, patch, { ...context, version: options.version }),
      { ids: [id], input: patch, rows },
    )
    writeRow(client, resource, row, { scope })
    void invalidateResource(client, resource)
    return row
  } catch (error) {
    restoreCache(client, snapshot)
    throw await conflictOf(resource, { session, errors }, error, id, options, base, patch)
  }
}
