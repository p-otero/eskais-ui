import { ServiceErrorKind } from "./constants.ts"
import type { ResourceService, ServiceWrite } from "./contracts.ts"
import { ServiceFailure, serviceError } from "./errors.ts"

function missing(write: ServiceWrite): Promise<never> {
  return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.forbidden, `This service has no ${write}.`)))
}

/** A service's writes, each refusing as `forbidden` where the service has none. */
export function writesOf<T, Id, F, Create, Update>(
  service: ResourceService<T, Id, F, Create, Update>,
): Required<Pick<ResourceService<T, Id, F, Create, Update>, ServiceWrite>> {
  return {
    create: (input, context) => service.create?.(input, context) ?? missing("create"),
    update: (id, patch, context) => service.update?.(id, patch, context) ?? missing("update"),
    remove: (target, context) => service.remove?.(target, context) ?? missing("remove"),
  }
}
