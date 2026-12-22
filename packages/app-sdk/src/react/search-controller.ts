import {
  hashKey,
  notifyManager,
  QueryObserver,
  type DefaultedQueryObserverOptions,
  type QueryClient,
  type QueryKey,
  type QueryObserverResult,
} from "@tanstack/query-core"

import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Search, SearchResults } from "../palette/search.ts"
import { queryRoot } from "../resource/query-keys.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { whenKnown } from "../session/until-known.ts"
import { keptData } from "./kept-data.ts"

export type SearchSnapshot = {
  /** The last answer, kept while the next one loads. */
  results: SearchResults | undefined
  /** Typing hasn't paused yet, or the search is reading; `results.text` is the text it answered. */
  isFetching: boolean
  error: ServiceError | undefined
}

export type SearchControllerActions = {
  /** Updates the search query text, debouncing by `search.debounce` before firing a new read. */
  setText: (text: string) => void
}

export type SearchControllerOptions = {
  client: QueryClient
  /** Initial search text. Default `""`. */
  text?: string | undefined
  /** Default `true`. */
  enabled?: boolean | undefined
  session?: Session | undefined
  locale?: Locale | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type SearchController = Controller<SearchSnapshot, SearchControllerActions> &
  SearchControllerActions & {
    readonly searchId: string
  }

export type SearchBindingInputs = {
  search: Search
  text: string
  enabled: boolean
  session: Session | undefined
  locale: Locale
}

export type SearchBinding = {
  controller: SearchController
  snapshotFor: (inputs: SearchBindingInputs) => SearchSnapshot
  sync: (inputs: SearchBindingInputs) => void
}

type BuiltSearch = {
  queryHash: string
  queryEnabled: boolean
  options: DefaultedQueryObserverOptions<SearchResults, Error, SearchResults, SearchResults, QueryKey>
}

function makeSearchConfig(
  client: QueryClient,
  search: Search,
  settled: string,
  enabled: boolean,
  session: Session | undefined,
  locale: Locale,
): BuiltSearch {
  const queryEnabled = enabled && settled.length >= search.minLength
  const searchKey: QueryKey = [queryRoot, "search", search.id, sessionScope(session), locale.code]
  const queryKey: QueryKey = [...searchKey, settled]
  const defaulted = client.defaultQueryOptions<SearchResults, Error, SearchResults, SearchResults, QueryKey>({
    queryKey,
    queryFn: ({ signal }) => whenKnown(session, signal, () => search.query(settled, { signal, session, locale })),
    enabled: queryEnabled,
    placeholderData: keptData(searchKey),
    staleTime: 30_000,
    retry: false,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(queryKey), queryEnabled, options: defaulted }
}

function sameSnapshot(a: SearchSnapshot, b: SearchSnapshot): boolean {
  return Object.is(a.results, b.results) && a.isFetching === b.isFetching && Object.is(a.error, b.error)
}

export function createSearchBinding(initialSearch: Search, options: SearchControllerOptions): SearchBinding {
  const { client } = options
  const initialText = options.text ?? ""
  let search = initialSearch
  let rawText = initialText
  let settledText = initialText.trim()
  let enabled = options.enabled !== false
  let session = options.session
  let locale = options.locale ?? appLocale.get()

  let current = makeSearchConfig(client, search, settledText, enabled, session, locale)
  const observer = new QueryObserver<SearchResults, Error, SearchResults, SearchResults, QueryKey>(
    client,
    current.options,
  )

  let timer: ReturnType<typeof setTimeout> | undefined
  let ctrlCtx: ControllerContext | undefined

  let lastRawError: unknown = null
  let lastMappedError: ServiceError | undefined
  function mapError(raw: unknown): ServiceError | undefined {
    if (raw === null || raw === undefined) {
      lastRawError = null
      lastMappedError = undefined
      return undefined
    }
    if (raw === lastRawError) return lastMappedError
    lastRawError = raw
    lastMappedError = toServiceError(raw)
    return lastMappedError
  }

  function clearTimer(): void {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  function refreshQueryOptions(): void {
    current = makeSearchConfig(client, search, settledText, enabled, session, locale)
    observer.setOptions(current.options)
  }

  function scheduleDebounce(): void {
    clearTimer()
    const trimmed = rawText.trim()
    if (trimmed === settledText) return
    if (ctrlCtx === undefined || !ctrlCtx.isActive()) return
    timer = setTimeout(() => {
      timer = undefined
      settledText = rawText.trim()
      refreshQueryOptions()
      ctrlCtx?.notify()
    }, search.debounce)
  }

  function buildSnapshot(
    targetSearch: Search,
    targetRaw: string,
    targetSettled: string,
    targetEnabled: boolean,
    result: QueryObserverResult<SearchResults, Error>,
  ): SearchSnapshot {
    const trimmed = targetRaw.trim()
    const long = trimmed.length >= targetSearch.minLength
    const queryEnabled = targetEnabled && targetSettled.length >= targetSearch.minLength
    const typing = targetEnabled && long && targetSettled !== trimmed
    return {
      results: queryEnabled && long ? result.data : undefined,
      isFetching: typing || (queryEnabled && result.isFetching),
      error: mapError(result.error),
    }
  }

  const base = defineController<SearchSnapshot, SearchControllerActions>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(ctx.notify)

      ctx.isBusy(
        () => {
          const trimmed = rawText.trim()
          const long = trimmed.length >= search.minLength
          const typing = enabled && long && settledText !== trimmed
          return typing || (current.queryEnabled && observer.getCurrentResult().isFetching)
        },
        () => observer.getCurrentQuery().queryHash,
      )

      ctx.effect(() => {
        const stop = observer.subscribe(batched)
        observer.updateResult()
        scheduleDebounce()
        return () => {
          stop()
          clearTimer()
        }
      })

      ctx.onReset(() => {
        clearTimer()
        rawText = initialText
        settledText = initialText.trim()
        refreshQueryOptions()
      })

      const setText = (next: string): void => {
        if (ctx.isDisposed() || next === rawText) return
        rawText = next
        if (next.trim() === settledText) {
          clearTimer()
        } else {
          scheduleDebounce()
        }
        ctx.notify()
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(search, rawText, settledText, enabled, result)
        },
        readServer: () =>
          buildSnapshot(search, rawText, settledText, enabled, observer.getOptimisticResult(current.options)),
        actions: { setText },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope, name: "search" },
  )

  function sync(inputs: SearchBindingInputs): void {
    const trimmed = inputs.text.trim()
    const queryInputsChanged =
      inputs.search !== search || inputs.enabled !== enabled || inputs.session !== session || inputs.locale !== locale
    const textChanged = inputs.text !== rawText
    if (!queryInputsChanged && !textChanged) return

    const debounceChanged = inputs.search.debounce !== search.debounce
    search = inputs.search
    enabled = inputs.enabled
    session = inputs.session
    locale = inputs.locale
    rawText = inputs.text

    if (queryInputsChanged) refreshQueryOptions()
    if (textChanged || debounceChanged) {
      if (trimmed === settledText) clearTimer()
      else scheduleDebounce()
    }
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: SearchBindingInputs): SearchSnapshot {
    const matchesQuery =
      inputs.search === search && inputs.enabled === enabled && inputs.session === session && inputs.locale === locale
    if (matchesQuery && inputs.text === rawText) return base.getState()
    if (matchesQuery) {
      const result =
        ctrlCtx?.isActive() === true ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
      return buildSnapshot(inputs.search, inputs.text, settledText, inputs.enabled, result)
    }
    const next = makeSearchConfig(client, inputs.search, settledText, inputs.enabled, inputs.session, inputs.locale)
    return buildSnapshot(
      inputs.search,
      inputs.text,
      settledText,
      inputs.enabled,
      observer.getOptimisticResult(next.options),
    )
  }

  const controller: SearchController = {
    ...base,
    setText: base.actions.setText,
    get searchId() {
      return search.id
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a debounced `Search` built on `defineController`: debounces `setText()`, caches answers
 * per session and locale, keeps previous results while typing, reports `settled()` only after both debounce and read
 * complete, and cleans up timers on `reset()` / `dispose()`, with no React dependency. `useSearch` is a thin React
 * binding over the same controller.
 */
export function createSearch(search: Search, options: SearchControllerOptions): SearchController {
  return createSearchBinding(search, options).controller
}
