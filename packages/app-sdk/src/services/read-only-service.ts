import { ServiceErrorKind, type FileFormat } from "../core/constants.ts"
import type {
  CallContext,
  CountContext,
  ExportResult,
  Page,
  Query,
  ResourceCapabilities,
  ResourceService,
  Version,
} from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import type { AggregateQuery, AggregateResult } from "../metric/aggregate.ts"

export type ReadService<T, Id = string, F = Record<string, unknown>> = {
  capabilities: ResourceCapabilities
  list(query: Query<F>, context: CallContext): Promise<Page<T>>
  get(id: Id, context: CallContext): Promise<T>
  count?(filter: F, context: CountContext): Promise<number>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  export?(query: Query<F>, format: FileFormat, context: CallContext): Promise<ExportResult>
  aggregate?(query: AggregateQuery<F>, context: CallContext): Promise<AggregateResult>
  versionOf?(row: T): Version | undefined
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
  const { count, getMany, export: exportRows, aggregate, versionOf } = service
  return {
    capabilities: { ...service.capabilities, readOnly: true, restore: false },
    list: (query, context) => service.list(query, context),
    get: (id, context) => service.get(id, context),
    ...(count ? { count: count.bind(service) } : {}),
    ...(getMany ? { getMany: getMany.bind(service) } : {}),
    ...(exportRows ? { export: exportRows.bind(service) } : {}),
    ...(aggregate ? { aggregate: aggregate.bind(service) } : {}),
    ...(versionOf ? { versionOf: versionOf.bind(service) } : {}),
    create: () => refused("create"),
    update: () => refused("update"),
    remove: () => refused("remove"),
  }
}
