import type { Page } from "../core/contracts.ts"
import { feedPageOf, restFeed, type RestFeedOptions } from "../services/rest-json.ts"
import { revisionOf, type HistorySource, type Revision } from "./history.ts"

export type RestHistoryOptions<T, Id> = RestFeedOptions & {
  /** The record's revisions: `(id) => \`/api/orders/${id}/revisions\``. */
  url: (id: Id) => string
  /**
   * One revision of the backend's shape as a `Revision`, or `undefined` to drop it. Default `revisionOf`, which reads
   * `{ id, at, actor, kind, reason, snapshot | changes }`.
   */
  map?: (raw: unknown) => Revision<T> | undefined
  /**
   * The answer's revisions and paging. Default: an array, or `{ items | content | data | revisions, total |
   * totalElements, hasMore, nextCursor }`.
   */
  read?: (raw: unknown) => Page<unknown>
  /** Paths never compared, besides `id`, `version` and the audit stamps. */
  ignore?: readonly string[]
}

/**
 * A history source over HTTP: `GET url(id)?page=&size=` (or `?cursor=`), newest first. `map` translates any
 * backend's revision (a revision log, a change-log table, a third-party service) into a `Revision`.
 */
export function restHistory<T = unknown, Id = unknown>(options: RestHistoryOptions<T, Id>): HistorySource<T, Id> {
  const map = options.map ?? revisionOf<T>
  const read = options.read ?? ((raw: unknown) => feedPageOf(raw, ["revisions"]))
  const feed = restFeed(options)
  return {
    cursor: feed.cursor,
    wire: { url: options.url, options },
    ...(options.ignore === undefined ? {} : { ignore: options.ignore }),
    async list(id, query, context) {
      const page = read(await feed.get(options.url(id), query, context))
      return { ...page, items: page.items.flatMap((raw) => map(raw) ?? []) }
    },
  }
}
