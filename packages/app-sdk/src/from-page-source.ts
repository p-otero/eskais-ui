import type { CallContext, PageSourceLike, ResourceService, Target, Version } from "./contracts.ts"
import { ServiceErrorKind } from "./constants.ts"
import { ServiceFailure, serviceError } from "./errors.ts"
import { searchKey } from "./resource.ts"

export type PageSourceCrud<T, Id, F> = {
  get(id: Id, context: CallContext): Promise<T>
  create?(input: Partial<T>, context: CallContext): Promise<T>
  update?(id: Id, patch: Partial<T>, context: CallContext & { version?: Version | undefined }): Promise<T>
  remove?(target: Target<Id, F>, context: CallContext): Promise<void>
  restore?(target: Target<Id, F>, context: CallContext): Promise<void>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  versionOf?(row: T): Version | undefined
}

function unsupported(operation: string): never {
  throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, `This service has no ${operation}.`))
}

/**
 * A `ResourceService` from an Eskais UI `PageSource` you already have, plus the calls it lacks. The search text goes
 * to the source as its filter's `q`. Operations you leave out reject as `forbidden`.
 */
export function fromPageSource<T, Id = string, F = Record<string, unknown>>(
  source: PageSourceLike<T, F & { q?: string | undefined }>,
  crud: PageSourceCrud<T, Id, F>,
): ResourceService<T, Id, F> {
  return {
    capabilities: { ...source.capabilities, ...(crud.restore ? { restore: true } : {}) },
    list(query, { signal }) {
      const filter = { ...query.filter, [searchKey]: query.search }
      return source.fetchPage({ filter, sort: query.sort, size: query.size, position: query.position }, { signal })
    },
    ...(source.fetchTotal
      ? {
          count: (filter: F, { signal }: CallContext) =>
            source.fetchTotal!({ ...filter, [searchKey]: undefined }, { signal }),
        }
      : {}),
    get: (id, context) => crud.get(id, context),
    create: (input, context) => (crud.create ? crud.create(input, context) : unsupported("create")),
    update: (id, patch, context) => (crud.update ? crud.update(id, patch, context) : unsupported("update")),
    remove: (target, context) => (crud.remove ? crud.remove(target, context) : unsupported("remove")),
    ...(crud.restore ? { restore: crud.restore } : {}),
    ...(crud.getMany ? { getMany: crud.getMany } : {}),
    ...(crud.versionOf ? { versionOf: crud.versionOf } : {}),
  }
}
