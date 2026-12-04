import { ServiceErrorKind, type FileFormat } from "../core/constants.ts"
import type {
  CallContext,
  ExportResult,
  Page,
  Query,
  ResourceCapabilities,
  ResourceService,
  Version,
} from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"

/** The reading half of a service: what a third-party API, a report or a log usually offers. */
export type ReadService<T, Id = string, F = Record<string, unknown>> = {
  capabilities: ResourceCapabilities
  list(query: Query<F>, context: CallContext): Promise<Page<T>>
  get(id: Id, context: CallContext): Promise<T>
  count?(filter: F, context: CallContext): Promise<number>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  export?(query: Query<F>, format: FileFormat, context: CallContext): Promise<ExportResult>
  versionOf?(row: T): Version | undefined
}

function refused(operation: string): Promise<never> {
  return Promise.reject(
    new ServiceFailure(serviceError(ServiceErrorKind.forbidden, `This service is read-only: it has no ${operation}.`)),
  )
}

/**
 * A service that only reads. Its resource refuses `create`, `update`, `remove`, `restore` and `import` with the reason
 * (`capabilities.readOnly`): their buttons don't show and an agent's step fails saying so. A write that reaches the
 * service anyway (app code) throws a `forbidden` `ServiceError`.
 */
export function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F>,
): ResourceService<T, Id, F> {
  const { count, getMany, export: exportRows, versionOf } = service
  return {
    capabilities: { ...service.capabilities, readOnly: true, restore: false },
    list: (query, context) => service.list(query, context),
    get: (id, context) => service.get(id, context),
    ...(count ? { count: count.bind(service) } : {}),
    ...(getMany ? { getMany: getMany.bind(service) } : {}),
    ...(exportRows ? { export: exportRows.bind(service) } : {}),
    ...(versionOf ? { versionOf: versionOf.bind(service) } : {}),
    create: () => refused("create"),
    update: () => refused("update"),
    remove: () => refused("remove"),
  }
}
