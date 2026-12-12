"use client"

import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { toServiceError, type ServiceError } from "../../core/errors.ts"
import type { Search, SearchResults } from "../../palette/search.ts"
import { queryRoot } from "../../resource/resource.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { keptData } from "../kept-data.ts"

export type UseSearchOptions = {
  /** Default true. */
  enabled?: boolean | undefined
}

export type SearchState = {
  /** The last answer, kept while the next one loads. */
  results: SearchResults | undefined
  /** Typing hasn't paused yet, or the search is reading; `results.text` is the text it answered. */
  isFetching: boolean
  error: ServiceError | undefined
}

function useDebounced(text: string, delay: number) {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    if (settled === text) return undefined
    const timer = setTimeout(() => {
      setSettled(text)
    }, delay)
    return () => {
      clearTimeout(timer)
    }
  }, [text, delay, settled])
  return settled
}

/**
 * Searches as the `DataLayer`'s session once typing pauses for the search's `debounce`. A newer text cancels the
 * request before it; the answer is cached per session and tenant.
 */
export function useSearch(search: Search, text: string, options: UseSearchOptions = {}): SearchState {
  const { session, i18n } = useDataLayer()
  const settled = useDebounced(text.trim(), search.debounce)
  const enabled = options.enabled !== false && settled.length >= search.minLength
  const searchKey = [queryRoot, "search", search.id, sessionScope(session), i18n.code]
  const query = useQuery({
    queryKey: [...searchKey, settled],
    queryFn: ({ signal }) => search.query(settled, { signal, session, locale: i18n }),
    enabled,
    placeholderData: keptData(searchKey),
    staleTime: 30_000,
    retry: false,
  })
  const long = text.trim().length >= search.minLength
  const typing = long && settled !== text.trim()
  return {
    results: enabled && long ? query.data : undefined,
    isFetching: typing || (enabled && query.isFetching),
    error: query.error === null ? undefined : toServiceError(query.error),
  }
}
