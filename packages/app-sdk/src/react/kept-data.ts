import { hashKey, keepPreviousData, type QueryKey } from "@tanstack/react-query"

/**
 * A query's `placeholderData`: what it showed stays while the next page, filter or text loads, but only if the query
 * before has the same start and end of its key, which hold what is read and the session that reads it. Another
 * tenant's, user's or resource's answer never stays.
 */
export const keptData =
  (start: QueryKey, end: QueryKey = []) =>
  <T>(previous: T | undefined, query: { queryKey: QueryKey } | undefined): T | undefined =>
    query !== undefined &&
    hashKey(query.queryKey.slice(0, start.length)) === hashKey(start) &&
    hashKey(query.queryKey.slice(query.queryKey.length - end.length)) === hashKey(end)
      ? keepPreviousData(previous)
      : undefined
