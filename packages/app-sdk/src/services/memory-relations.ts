import { RelationKind, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import { relatedIdOf } from "../resource/related.ts"
import type { BelongsTo, ManyToMany, Relations } from "../resource/relations.ts"

type Carried = (BelongsTo | ManyToMany) & { readonly from: string }

const carriedOf = (relations: Relations): Carried[] =>
  Object.values(relations).flatMap((relation) =>
    "carried" in relation && relation.carried === true && relation.from !== undefined
      ? [{ ...relation, from: relation.from }]
      : [],
  )

async function copyOf({ target, key, show }: Carried, id: unknown, whole: boolean, { signal, session }: CallContext) {
  const resource = target()
  const relatedId: unknown = resource.parseId(String(id))
  const call = { signal, session }
  const record: unknown = await resource.service.get(relatedId, call).catch((error: unknown) => {
    if (!(error instanceof ServiceFailure) || error.error.kind !== ServiceErrorKind.notFound) throw error
    const message = `There is no ${resource.key} ${String(id)}.`
    throw new ServiceFailure(
      serviceError(ServiceErrorKind.validation, message, { status: 422, fields: [{ path: key, message }] }),
    )
  })
  if (whole || show === undefined || !isRecord(record)) return record
  const ownId: unknown = resource.idOf(record)
  return { id: ownId, [show]: record[show] }
}

const sameIds = (one: unknown, other: unknown) => String(one) === String(other)

type Saving = {
  readonly context: CallContext
  /** The record a change is made to: an id it has already leaves its copy as it is. */
  readonly current?: unknown
  /** The service's own schema says how much of the related record a row carries. */
  readonly whole: boolean
}

/** What a body saves, with each related record it names by id as the copy a backend answers with. */
export async function withCopies(
  relations: Relations,
  body: Readonly<Record<string, unknown>>,
  { context, current, whole }: Saving,
): Promise<Record<string, unknown>> {
  const saved: Record<string, unknown> = { ...body }
  await Promise.all(
    carriedOf(relations).map(async (relation) => {
      const { key, from, kind } = relation
      const named = body[key]
      if (named === undefined) return
      if (key !== from) Reflect.deleteProperty(saved, key)
      if (isRecord(current) && sameIds(relatedIdOf(relation, current), named)) {
        saved[from] = current[from]
        return
      }
      const copy = async (id: unknown): Promise<unknown> =>
        id === null || isRecord(id) ? id : copyOf(relation, id, whole, context)
      saved[from] =
        kind === RelationKind.manyToMany && Array.isArray(named)
          ? await Promise.all(named.map(copy))
          : await copy(named)
    }),
  )
  return saved
}

/** The row with each related record's id under the key a body and a filter name it by. */
export function withSentIds(relations: Relations, row: unknown): unknown {
  if (!isRecord(row)) return row
  const ids = carriedOf(relations).flatMap((relation) =>
    row[relation.key] === undefined ? [[relation.key, relatedIdOf(relation, row)] as const] : [],
  )
  return ids.length === 0 ? row : { ...row, ...Object.fromEntries(ids) }
}
