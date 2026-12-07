"use client"

import {
  QueryClient,
  QueryClientContext,
  QueryClientProvider,
  type NetworkMode,
  type QueryClientConfig,
  type Register,
} from "@tanstack/react-query"
import { use, useState, type ReactNode } from "react"

function statusOf(error: unknown) {
  const status = typeof error === "object" && error !== null ? (error as { status?: unknown }).status : undefined
  return typeof status === "number" ? status : undefined
}

/** Whether an error is a client error (4xx), read from its `status`: retrying would fail the same way. */
function isClientError(error: unknown) {
  const status = statusOf(error)
  return status !== undefined && status >= 400 && status < 500
}

/**
 * Whether a retry may succeed: an error's own `retryable` when it has one (App SDK's `ServiceError`), else a `status`
 * of 408, 425, 429 or 5xx, or a `TypeError` without one, which is how `fetch` reports a network failure. Any other
 * error (a 4xx, a parse error, an IPC or domain error) fails the same way again.
 */
function isTransientError(error: unknown) {
  const retryable = typeof error === "object" && error !== null && "retryable" in error ? error.retryable : undefined
  if (typeof retryable === "boolean") return retryable
  const status = statusOf(error)
  if (status === undefined) return error instanceof TypeError
  return status === 408 || status === 425 || status === 429 || status >= 500
}

/**
 * The `error` type of the data hooks when none is given: the `defaultError` an app registers with TanStack Query
 * (`declare module "@tanstack/react-query" { interface Register { defaultError: ApiError } }`), else `unknown`. Not
 * TanStack's `Error`: a fetch can reject with anything, and the hooks typed `error` as `unknown` before.
 */
type DefaultServerError = Register extends { defaultError: infer TError } ? TError : unknown

type RetryRule = (failureCount: number, error: unknown) => boolean

type DataClientOptions = {
  /**
   * When a failed read runs again. A number is the retries after a failure that isn't a 4xx (default 2); a function
   * decides alone, from the failures so far and the error: `(failures, error) => failures < 3 && isTransientError(error)`.
   * `false` never retries, as `0` does.
   */
  retry?: number | false | RetryRule
  /** @deprecated Use `retry`. */
  retries?: number
  /** How long a result counts as fresh, in ms. Default 30 s. */
  staleTime?: number
  /**
   * Reloads a stale query when the window gets focus (`"always"`: even a fresh one). Default false: a table doesn't
   * reload because the window got focus. A hook's own `refetchOnWindowFocus` wins.
   */
  refetchOnWindowFocus?: boolean | "always"
  /**
   * Reloads a stale query when the browser fires `online` (`"always"`: even a fresh one). Default as TanStack's: true,
   * but false with `networkMode: "always"`, whose reads never waited for the network.
   */
  refetchOnReconnect?: boolean | "always"
  /** Reloads a stale query when a hook that reads it mounts (`"always"`: even a fresh one). Default true, TanStack's. */
  refetchOnMount?: boolean | "always"
  /** Retry delay in ms, or a function of the failures so far and the error; TanStack's exponential backoff when unset. */
  retryDelay?: number | ((failureCount: number, error: unknown) => number)
  /**
   * When reads and writes may run, for every hook that doesn't set its own. TanStack's default, `"online"`, pauses them
   * after the browser fires `offline` until it fires `online`: a read stays pending without reaching its error state.
   * `"always"` runs them regardless, for a backend the browser's online state says nothing about (Electron IPC,
   * localhost) or an app that shows its own offline UI. `"offlineFirst"` runs the first attempt and pauses retries.
   */
  networkMode?: NetworkMode
}

function retryRule(retry: number | false | RetryRule): RetryRule {
  if (typeof retry === "function") return retry
  if (retry === false) return () => false
  return (failures, error) => !isClientError(error) && failures < retry
}

/**
 * A query client with the registry's defaults: two retries except on a 4xx, 30 s fresh, no refetch on focus.
 * Mutations never retry: a write that failed may still have reached the server.
 * Pass it to your own `QueryClientProvider`, or let `DataProvider` make one.
 */
function createDataClient(clientOptions: DataClientOptions = {}): QueryClient {
  // Workaround: `typescript/no-deprecated` flags reading `retries`, which is deprecated and still honoured; this
  // type reads it without the tag.
  const options: Omit<DataClientOptions, "retries"> & { retries?: number } = clientOptions
  const { retries = 2, staleTime = 30_000, refetchOnWindowFocus = false, retryDelay, networkMode } = options
  const { refetchOnReconnect, refetchOnMount } = options
  const mode = networkMode === undefined ? {} : { networkMode }
  const config: QueryClientConfig = {
    defaultOptions: {
      queries: {
        retry: retryRule(options.retry ?? retries),
        staleTime,
        refetchOnWindowFocus,
        ...(refetchOnReconnect === undefined ? {} : { refetchOnReconnect }),
        ...(refetchOnMount === undefined ? {} : { refetchOnMount }),
        ...(retryDelay === undefined ? {} : { retryDelay }),
        ...mode,
      },
      mutations: { retry: false, ...mode },
    },
  }
  return new QueryClient(config)
}

let fallback: QueryClient | undefined

// Security: a server renderer mounts `DataProvider` per request, so no cache outlives it; this shared client is for
// a single-page app.
function fallbackClient() {
  if (!fallback) {
    fallback = createDataClient()
    fallback.mount()
  }
  return fallback
}

/** The app's `QueryClient` when one is provided, else the shared default. */
function useDataClient(): QueryClient {
  return use(QueryClientContext) ?? fallbackClient()
}

type DataProviderProps = {
  /** A client of your own; otherwise the app's, or a new one with `createDataClient` defaults. */
  client?: QueryClient
  options?: DataClientOptions
  children: ReactNode
}

/** Uses the app's `QueryClient` when it has one; otherwise provides one with the registry's defaults. */
function DataProvider({ client, options, children }: DataProviderProps) {
  const existing = use(QueryClientContext)
  const [own] = useState(() => client ?? createDataClient(options))
  if (existing && !client) return children
  return <QueryClientProvider client={client ?? own}>{children}</QueryClientProvider>
}

export { createDataClient, DataProvider, isClientError, isTransientError, useDataClient }
export type { DataClientOptions, DataProviderProps, DefaultServerError, RetryRule }
