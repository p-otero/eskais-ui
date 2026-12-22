import { Operation } from "../core/constants.ts"
import { callWith, type CallContext, type RunOptions } from "../core/contracts.ts"
import { isValidationFailure, validate, type StandardSchema } from "../resource/schema.ts"
import { sessionScope } from "../session/scope.ts"

const unchanged: unique symbol = Symbol("unchanged")
const keptReads = 256

/** What a query's `read` answers besides its data: `unchanged` on a 304 keeps what was read before. */
export const QueryAnswer = { unchanged } as const

/** How a query reads again by itself: every `interval` milliseconds, and when the window gets focus. */
export type QueryRefresh = { interval?: number | undefined; onFocus?: boolean | undefined }

export type NamedQueryOptions<D> = {
  /** Where its data is kept: the app's own key, so a read moves here without changing it. */
  key: readonly unknown[]
  /** The read, with the call's signal and session: `QueryAnswer.unchanged` on a 304 keeps the last data. */
  read: (context: CallContext) => Promise<D | typeof QueryAnswer.unchanged>
  /** What the data must be: a read the schema refuses fails. */
  schema?: StandardSchema<unknown, D> | undefined
  refresh?: QueryRefresh | undefined
}

/** A named read with no identity: one payload, a computed value, a status to poll. */
export type NamedQuery<D> = {
  readonly key: readonly unknown[]
  readonly refresh: QueryRefresh | undefined
  /** Reads it: an `unchanged` answer gives what the same session read last. */
  load(run?: RunOptions): Promise<D>
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of queries mixes data types; each reads its own
export type AnyNamedQuery = NamedQuery<any>

/**
 * A read that isn't a list: an overview, a computed value, a status to poll. Its data is what `read` returns, under
 * `key`; `queryOptionsOf(query, { me })` from `@eskais/app-sdk/query` gives it to the app's TanStack Query.
 */
export function defineQuery<D>(options: NamedQueryOptions<D>): NamedQuery<D> {
  const name = JSON.stringify(options.key)
  const kept = new Map<string, { data: D }>()
  async function checked(answer: D): Promise<D> {
    if (!options.schema) return answer
    const result = await validate(options.schema, answer)
    if (isValidationFailure(result))
      throw new TypeError(`The query ${name} read data its schema refuses: ${result.issues[0]?.message ?? ""}`)
    return result.value
  }
  return {
    key: options.key,
    refresh: options.refresh,
    async load(run = {}) {
      const owner = JSON.stringify(sessionScope(run.session))
      const answer = await callWith(run, Operation.query, options.read)
      if (answer === QueryAnswer.unchanged) {
        const last = kept.get(owner)
        if (!last) throw new TypeError(`The query ${name} answered unchanged with nothing read before.`)
        return last.data
      }
      const data = await checked(answer)
      kept.delete(owner)
      kept.set(owner, { data })
      // Perf: a server reading for many people keeps the last few, enough for a 304 from each person's next read.
      if (kept.size > keptReads) kept.delete(kept.keys().next().value ?? owner)
      return data
    },
  }
}
