import { ServiceErrorKind } from "../core/constants.ts"
import type {
  CallContext,
  CountContext,
  Page,
  Query,
  ResourceCapabilities,
  ResourceService,
  Version,
} from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import type { RestWire } from "./rest-wire.ts"
import type { AggregateQuery, AggregateResult } from "../metric/aggregate.ts"

export type ReadService<T, Id = string, F = Record<string, unknown>> = {
  capabilities: ResourceCapabilities
  list(query: Query<F>, context: CallContext): Promise<Page<T>>
  get(id: Id, context: CallContext): Promise<T>
  count?(filter: F, context: CountContext): Promise<number>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  export?: ResourceService<T, Id, F>["export"]
  aggregate?(query: AggregateQuery<F>, context: CallContext): Promise<AggregateResult>
  /** An action's `request` still goes: the records change by their actions only. */
  request?: ResourceService<T, Id, F>["request"]
  versionOf?(row: T): Version | undefined
  readonly wire?: RestWire | undefined
}

function refused(operation: string): Promise<never> {
  return Promise.reject(
    new ServiceFailure(serviceError(ServiceErrorKind.forbidden, `This service is read-only: it has no ${operation}.`)),
  )
}

/**
 * Its resource refuses `create`, `update`, `remove`, `restore` and `import` with `capabilities.readOnly`'s reason; a
 * write that reaches the service anyway throws a `forbidden` `ServiceError`.
 */
export function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F>,
): ResourceService<T, Id, F> {
  const { count, getMany, export: exportRows, aggregate, request, versionOf, wire } = service
  return {
    capabilities: { ...service.capabilities, readOnly: true, restore: false },
    list: (query, context) => service.list(query, context),
    get: (id, context) => service.get(id, context),
    ...(count ? { count: count.bind(service) } : {}),
    ...(getMany ? { getMany: getMany.bind(service) } : {}),
    ...(exportRows ? { export: exportRows.bind(service) } : {}),
    ...(aggregate ? { aggregate: aggregate.bind(service) } : {}),
    ...(request ? { request: request.bind(service) } : {}),
    ...(versionOf ? { versionOf: versionOf.bind(service) } : {}),
    ...(wire ? { wire } : {}),
    create: () => refused("create"),
    update: () => refused("update"),
    remove: () => refused("remove"),
  }
}
