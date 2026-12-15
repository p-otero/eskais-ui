"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { ServiceError } from "../../core/errors.ts"
import type { Search, SearchResults } from "../../palette/search.ts"
import { useDataLayer } from "../data-layer.tsx"
import { createSearchBinding, type SearchBindingInputs } from "../search-controller.ts"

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

/**
 * Searches as the `DataLayer`'s session once typing pauses for the search's `debounce`. A newer text cancels the
 * request before it; the answer is cached per session and tenant.
 */
export function useSearch(search: Search, text: string, options: UseSearchOptions = {}): SearchState {
  const layer = useDataLayer()
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createSearchBinding(search, {
      client,
      text,
      enabled,
      session: layer.session,
      locale: layer.locale,
      autoStart: false,
    }),
  )
  const inputs: SearchBindingInputs = {
    search,
    text,
    enabled,
    session: layer.session,
    locale: layer.locale,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      search,
      text,
      enabled,
      session: layer.session,
      locale: layer.locale,
    })
  }, [binding, search, text, enabled, layer.session, layer.locale])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  return binding.snapshotFor(inputs)
}
