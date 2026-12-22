import type { QueryClient } from "@tanstack/query-core"

import type { Audit } from "../audit/audit.ts"
import { defineController, type Controller, type ControllerScope } from "../controller/controller.ts"
import { ResourceAction, ServiceErrorKind, TargetKind } from "../core/constants.ts"
import type { Target, Version } from "../core/contracts.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../core/errors.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import { resourceWriter, type WriteOptions } from "../resource/resource-writer.ts"
import type { Resource } from "../resource/resource.ts"
import type { ResourceInputs } from "../resource/resource-types.ts"
import { parentFilter } from "../resource/scope.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { inSessionScope, resourceDetailKey } from "./keys.ts"
import { cachedRows } from "./optimistic.ts"
import { invalidateResource } from "./resource-cache.ts"
import { conflictOf, updateResourceRow, type ResourceUpdateLayer, type UpdateOptions } from "./resource-update.ts"
import { writesOf } from "../core/service-writes.ts"

/**
 * An expired session signs in again and the write runs once more; a network error retries only for a write the
 * resource declares `idempotency` for. A versioned write that finds a newer record rejects with an `EditConflict`.
 */
export type ResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>> = {
  /** `Create` is the resource's create body (its service's): an order with its lines. */
  create(input: Create, options?: WriteOptions): Promise<T>
  update(id: Id, patch: Update, options?: UpdateOptions<T>): Promise<T>
  remove(target: Target<Id, F>, options?: WriteOptions & { version?: Version | undefined }): Promise<void>
  restore(target: Target<Id, F>, options?: WriteOptions): Promise<void>
}

/** The writes of `useResourceMutations`, over a `QueryClient` and the layer's session, errors, audit and labels. */
export function resourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>>(
  resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
  layer: ResourceUpdateLayer & { labels: DataLabels },
): ResourceMutations<T, Id, F, Create, Update> {
  const { client, labels } = layer
  const scope = sessionScope(layer.session)
  const write = resourceWriter(resource, { ...layer, stale: () => invalidateResource(client, resource) })
  const rowsOf = (ids: readonly Id[]) =>
    cachedRows(
      client,
      resource,
      ids.map((id) => resource.idKey(id)),
      (key) => inSessionScope(key, scope),
    )
  const idsOf = (target: Target<Id, F>): readonly Id[] => (target.kind === TargetKind.ids ? target.ids : [])
  return {
    async create(input, options = {}) {
      const body = resource.inputOf(resource.parent ? { ...parentFilter(resource), ...input } : input)
      const row = await write(
        ResourceAction.create,
        options,
        (context) => writesOf(resource.service).create(body, context),
        {
          ids: [],
          input: body,
        },
      )
      void invalidateResource(client, resource)
      return row
    },
    update(id, given, options = {}) {
      return updateResourceRow(resource, layer, id, given, options)
    },
    async remove(target, options = {}) {
      try {
        await write(
          ResourceAction.remove,
          options,
          (context) => writesOf(resource.service).remove(target, { ...context, version: options.version }),
          { ids: idsOf(target), rows: rowsOf(idsOf(target)) },
        )
      } catch (error) {
        const [only] = target.kind === TargetKind.ids ? target.ids : []
        if (only === undefined) throw error
        const base = client.getQueryData<T>(resourceDetailKey(resource, resource.idKey(only), scope))
        throw await conflictOf(resource, layer, error, only, options, base, {})
      } finally {
        // Spec: a delete of several ids that fails may still have removed some of them.
        void invalidateResource(client, resource)
      }
    },
    async restore(target, options = {}) {
      const restore = resource.service.restore
      if (!restore) throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, labels.refusals.noSoftDelete))
      await write(ResourceAction.restore, options, (context) => restore.call(resource.service, target, context), {
        ids: idsOf(target),
        rows: rowsOf(idsOf(target)),
      })
      void invalidateResource(client, resource)
    },
  }
}

export type ResourceMutationsSnapshot = {
  /** Writes still running. */
  pending: number
  /** Why the last write that failed failed; cleared by the next one that succeeds. */
  error: ServiceError | undefined
}

export type ResourceMutationsControllerOptions = {
  client: QueryClient
  session?: Session | undefined
  errors?: Errors | undefined
  audit?: Audit | undefined
  labels?: DataLabels | undefined
  locale?: Locale | undefined
  scope?: ControllerScope | undefined
  autoStart?: boolean | undefined
}

export type ResourceMutationsController<T, Id, F, Create = Partial<T>, Update = Partial<T>> = Controller<
  ResourceMutationsSnapshot,
  ResourceMutations<T, Id, F, Create, Update>
>

const idleMutations: ResourceMutationsSnapshot = { pending: 0, error: undefined }

/**
 * Headless form of `useResourceMutations`: the same writes as actions, each tracked so `settled()` waits for it, with
 * the writes in flight and the last failure as state.
 */
export function createResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>>(
  resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
  options: ResourceMutationsControllerOptions,
): ResourceMutationsController<T, Id, F, Create, Update> {
  const labels = options.labels ?? dataLabelsOf(options.locale ?? appLocale.get())
  const writes = resourceMutations(resource, {
    client: options.client,
    session: options.session,
    errors: options.errors ?? defineErrors(),
    audit: options.audit,
    labels,
  })
  return defineController(
    (ctx) => {
      const state = ctx.state(idleMutations)
      const run = <R>(work: () => Promise<R>): Promise<R> => {
        state.update((now) => ({ ...now, pending: now.pending + 1 }))
        return ctx.track(
          work().then(
            (value) => {
              state.update((now) => ({ pending: now.pending - 1, error: undefined }))
              return value
            },
            (error: unknown) => {
              state.update((now) => ({ pending: now.pending - 1, error: toServiceError(error) }))
              throw error
            },
          ),
        )
      }
      return {
        read: () => state.get(),
        actions: {
          create: (input, writeOptions) => run(() => writes.create(input, writeOptions)),
          update: (id, patch, writeOptions) => run(() => writes.update(id, patch, writeOptions)),
          remove: (target, writeOptions) => run(() => writes.remove(target, writeOptions)),
          restore: (target, writeOptions) => run(() => writes.restore(target, writeOptions)),
        } satisfies ResourceMutations<T, Id, F, Create, Update>,
      }
    },
    { autoStart: options.autoStart, scope: options.scope, name: "mutations", resource: resource.key },
  )
}
