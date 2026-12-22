import type { Page } from "../core/contracts.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import { serviceError, ServiceFailure } from "../core/errors.ts"
import { messageLists } from "../services/page-shapes.ts"
import { feedPageOf, restFeed, type RestFeedOptions } from "../services/rest-json.ts"
import { threadMessageOf, threadPostedOf, type ThreadMessage, type ThreadPost, type ThreadSource } from "./thread.ts"

export type RestThreadOptions<Id> = RestFeedOptions & {
  /** The record's messages, read with `GET` and posted with `POST`: `(id) => \`/api/tickets/${id}/messages\``. */
  url: (id: Id) => string
  /** One message of the backend's shape, or `undefined` to drop it. Default `threadMessageOf`. */
  map?: (raw: unknown) => ThreadMessage | undefined
  /**
   * The answer's messages and paging. Default: an array, or `{ items | content | data | messages, total |
   * totalElements | meta.total, hasMore, nextCursor }`.
   */
  read?: (raw: unknown) => Page<unknown>
  /** The body a post sends. Default `{ kind, body }`. */
  body?: (input: ThreadPost) => unknown
  /** Where a post's answer holds the changed record beside `message`: `ticket`. Default `record`. */
  recordKey?: string
}

/**
 * A conversation over HTTP: `GET url(id)?page=&size=` (or `?cursor=`), newest first, and `POST url(id)`, answered by
 * the message or by `{ message, record }`.
 */
export function restThread<P = unknown, Id = unknown>(options: RestThreadOptions<Id>): ThreadSource<P, Id> {
  const map = options.map ?? threadMessageOf
  const read = options.read ?? ((raw: unknown) => feedPageOf(raw, messageLists))
  const feed = restFeed(options)
  return {
    cursor: feed.cursor,
    wire: { url: options.url, options },
    async list(id, query, context) {
      const page = read(await feed.get(options.url(id), query, context))
      return { ...page, items: page.items.flatMap((raw) => map(raw) ?? []) }
    },
    async post(id, input, context) {
      const answer = await feed.post(options.url(id), options.body ? options.body(input) : input, context)
      const posted = threadPostedOf<P>(answer, {
        map,
        ...(options.recordKey === undefined ? {} : { recordKey: options.recordKey }),
      })
      if (!posted) throw new ServiceFailure(serviceError(ServiceErrorKind.server, "The answer holds no message."))
      return posted
    },
  }
}
