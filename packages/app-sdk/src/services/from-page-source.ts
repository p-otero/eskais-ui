import type { CallContext, CountContext, PageSourceLike, ResourceService, Target, Version } from "../core/contracts.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { searchKey } from "../resource/query-keys.ts"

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
          count: (filter: F, { signal, search }: CountContext) =>
            source.fetchTotal!({ ...filter, [searchKey]: search }, { signal }),
        }
      : {}),
    get: (id, context) => crud.get(id, context),
    ...(crud.create
      ? { create: (input: Partial<T>, context: CallContext) => crud.create?.(input, context) ?? unsupported("create") }
      : {}),
    ...(crud.update
      ? {
          update: (id: Id, patch: Partial<T>, context: CallContext & { version?: Version | undefined }) =>
            crud.update?.(id, patch, context) ?? unsupported("update"),
        }
      : {}),
    ...(crud.remove
      ? {
          remove: (target: Target<Id, F>, context: CallContext) =>
            crud.remove?.(target, context) ?? unsupported("remove"),
        }
      : {}),
    ...(crud.restore ? { restore: crud.restore } : {}),
    ...(crud.getMany ? { getMany: crud.getMany } : {}),
    ...(crud.versionOf ? { versionOf: crud.versionOf } : {}),
  }
}
