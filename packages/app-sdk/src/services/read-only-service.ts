import { PagePositionKind, ServiceErrorKind } from "../core/constants.ts"
import type {
  CallContext,
  CountContext,
  Page,
  Query,
  ResourceCapabilities,
  ResourceService,
  ServiceReads,
  Version,
} from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import type { RestWire } from "./rest-wire.ts"
import type { AggregateQuery, AggregateResult } from "../metric/aggregate.ts"

type ListOf<T, F> = (query: Query<F>, context: CallContext) => Promise<Page<T>>
type GetOf<T, Id> = (id: Id, context: CallContext) => Promise<T>

/** A service's reads: `list`, `get` or both. `capabilities` says how `list` pages: by page number by default. */
export type ReadService<T, Id = string, F = Record<string, unknown>> = {
  capabilities?: ResourceCapabilities | undefined
  list?: ListOf<T, F> | undefined
  get?: GetOf<T, Id> | undefined
  count?(filter: F, context: CountContext): Promise<number>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  export?: ResourceService<T, Id, F>["export"]
  aggregate?(query: AggregateQuery<F>, context: CallContext): Promise<AggregateResult>
  /** An action's `request` still goes: the records change by their actions only. */
  request?: ResourceService<T, Id, F>["request"]
  versionOf?(row: T): Version | undefined
  readonly wire?: RestWire | undefined
}

/** A service with no writes: its resource refuses `create`, `update`, `remove`, `restore` and `import`. */
export type ReadOnlyService<T, Id = string, F = Record<string, unknown>> = ServiceReads<T, Id, F>

/** A service that only gets: its resource is a record, and a block that lists doesn't take it. */
export type UnlistedService<T, Id = string, F = Record<string, unknown>> = ReadOnlyService<T, Id, F> & {
  readonly unlisted: true
}

/** Whether a service only gets: its resource is one record, at its own path. */
export const isUnlisted = (service: object): boolean => "unlisted" in service && service.unlisted === true

function refused(operation: string): Promise<never> {
  return Promise.reject(
    new ServiceFailure(serviceError(ServiceErrorKind.forbidden, `This service is read-only: it has no ${operation}.`)),
  )
}

/**
 * A service that reads, with `list`, `get` or both. Its resource refuses `create`, `update`, `remove`, `restore` and
 * `import` with `capabilities.readOnly`'s reason; without `list` it's a record that `ResourceTable` doesn't take, and
 * a read it lacks throws a `forbidden` `ServiceError`.
 */
export function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F> & { list: ListOf<T, F> },
): ReadOnlyService<T, Id, F>
export function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F> & { list?: undefined; get: GetOf<T, Id> },
): UnlistedService<T, Id, F>
export function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F>,
): ReadOnlyService<T, Id, F> | UnlistedService<T, Id, F> {
  const { count, getMany, export: exportRows, aggregate, request, versionOf, wire } = service
  const lists = service.list !== undefined
  return {
    capabilities: { position: PagePositionKind.page, ...service.capabilities, readOnly: true, restore: false },
    list: (query, context) => service.list?.(query, context) ?? refused("list"),
    get: (id, context) => service.get?.(id, context) ?? refused("get"),
    ...(lists ? {} : { unlisted: true }),
    ...(count ? { count: count.bind(service) } : {}),
    ...(getMany ? { getMany: getMany.bind(service) } : {}),
    ...(exportRows ? { export: exportRows.bind(service) } : {}),
    ...(aggregate ? { aggregate: aggregate.bind(service) } : {}),
    ...(request ? { request: request.bind(service) } : {}),
    ...(versionOf ? { versionOf: versionOf.bind(service) } : {}),
    ...(wire ? { wire } : {}),
  }
}
